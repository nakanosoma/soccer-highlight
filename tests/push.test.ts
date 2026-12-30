import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore 型なしの JS
import { createPush, inQuiet, buildMessage, parseSubscription, LIMITS } from '../api/_lib/core.js';
// @ts-ignore
import { fakeRedis } from './fake-redis.js';

const JST = (s: string) => Date.parse(`${s}+09:00`);
const m = (home: string, away: string, at: number, extra = {}) =>
  ({ home, away, hs: home, as: away, jp: false, comp: 'プレミアリーグ', at: new Date(at).toISOString(), pub: new Date(at - 600e3).toISOString(), ...extra });
const body = (n: number, o = {}) => ({
  subscription: { endpoint: `https://fcm.googleapis.com/fcm/send/${n}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } }, target: 'all', favs: [], quiet: null, ...o,
});
function setup(start: number) {
  const s = { now: start, matches: [] as any[], out: [] as any[], status: 201 };
  const { redis, kv } = fakeRedis();
  const push = createPush({
    redis, now: () => s.now, generateKeys: () => ({ publicKey: 'p', privateKey: 'k' }), fetchMatches: async () => s.matches,
    send: async (sub: any, msg: any) => { s.out.push({ to: sub.endpoint.split('/').pop(), ...msg }); return s.status; },
  });
  return { s, push, kv };
}

test('通知しない時間帯（日本時間、日またぎも）', () => {
  const q = { from: '01:00', to: '08:00' };
  assert.deepEqual(['00:59', '01:00', '07:59', '08:00'].map((t) => inQuiet(q, JST(`2026-12-30T${t}:00`))), [false, true, true, false]);
  const n = { from: '23:00', to: '07:00' };
  assert.deepEqual(['22:59', '23:00', '03:00', '07:00'].map((t) => inQuiet(n, JST(`2026-12-30T${t}:00`))), [false, true, true, false]);
  assert.equal(inQuiet(null, 0), false);
});

test('同じ試合は1回だけ。止めている時間帯の分は終わってからまとめて届く', async () => {
  const { s, push } = setup(JST('2026-12-30T00:00:00'));
  await push.register(body(1, { quiet: { from: '01:00', to: '08:00' } }), 'ip');
  await push.register(body(2), 'ip');
  assert.equal(s.out.length, 2); // 登録確認
  s.out = [];
  s.now = JST('2026-12-30T06:18:00');
  s.matches = [m('A', 'B', JST('2026-12-30T06:17:00'))];
  await push.sendAll();
  assert.deepEqual(s.out.map((x) => x.to), ['2']);
  s.now = JST('2026-12-30T08:18:00');
  s.matches.push(m('C', 'D', JST('2026-12-30T08:17:00')));
  await push.sendAll();
  await push.sendAll();
  assert.deepEqual(s.out.slice(1).map((x) => [x.to, x.title]).sort(), [['1', '新しいハイライト 2試合'], ['2', 'C 対 D']]);
});

test('送れなかった分は次の回に送り、使われなくなった宛先は消す', async () => {
  const { s, push, kv } = setup(JST('2026-12-30T12:00:00'));
  await push.register(body(1), 'ip');
  s.now += 60_000; s.matches = [m('A', 'B', s.now)]; s.status = 500; s.out = [];
  assert.equal((await push.sendAll() as any).failed, 1);
  s.status = 201;
  assert.equal((await push.sendAll() as any).sent, 1);
  s.now += 60_000; s.matches = [m('C', 'D', s.now)]; s.status = 410;
  assert.equal((await push.sendAll() as any).removed, 1);
  assert.equal(kv.get('push:subs').size, 0);
});

test('対象: 日本人選手がいるチーム・お気に入り', async () => {
  const { s, push } = setup(JST('2026-12-30T12:00:00'));
  await push.register(body(1, { target: 'jp' }), 'ip');
  await push.register(body(2, { target: 'fav', favs: ['D'] }), 'ip');
  s.now += 60_000; s.out = [];
  s.matches = [m('A', 'B', s.now, { jp: true }), m('C', 'D', s.now), m('E', 'F', s.now)];
  await push.sendAll();
  assert.deepEqual(s.out.map((x) => [x.to, x.title, x.url]).sort(), [['1', 'A 対 B', '/'], ['2', 'C 対 D', '/f/']]);
});

test('4試合以上は3試合まで名前を出す', () => {
  const l = ['A', 'C', 'E', 'G', 'I'].map((h) => m(h, 'x', 0));
  assert.equal(buildMessage({ target: 'all' }, l).body, 'A 対 x、C 対 x、E 対 x ほか2試合');
});

test('連打の制限: 同じ端末は1分に5回、同じ回線は10分に20回まで。時間がたてば戻る', async () => {
  const { s, push } = setup(JST('2026-12-30T12:00:00'));
  for (let i = 0; i < LIMITS.device; i++) await push.register(body(1), 'ip1');
  await assert.rejects(push.register(body(1), 'ip1'), { status: 429 });
  s.now += 11 * 60_000;
  await push.register(body(1), 'ip1');
  for (let i = 0; i < LIMITS.ip; i++) await push.unregister({ endpoint: body(100 + i).subscription.endpoint }, 'ip2');
  await assert.rejects(push.unregister({ endpoint: body(999).subscription.endpoint }, 'ip2'), { status: 429 });
  await push.register(body(3), 'ip3');
});

test('通知サービス以外の宛先・壊れた内容・届かない宛先は受け付けない', async () => {
  for (const endpoint of ['https://example.com/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.com/x', 'https://evilpush.apple.com/x', 'https://169.254.169.254/', undefined]) {
    assert.throws(() => parseSubscription(body(1, { subscription: { ...body(1).subscription, endpoint } })), { status: 400 });
  }
  assert.throws(() => parseSubscription(body(1, { quiet: { from: '25:00', to: '08:00' } })));
  assert.throws(() => parseSubscription(body(1, { target: 'x' })));
  const { s, push, kv } = setup(0);
  s.status = 410;
  await assert.rejects(push.register(body(1), 'ip'));
  assert.equal(kv.get('push:subs').size, 0);
});
