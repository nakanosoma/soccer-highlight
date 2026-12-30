/**
 * 通知の中身（登録・解除・送信）。保存先・送信・時計は引数で受け取り、テストで差し替えられるようにする。
 * 保存するもの:
 *   push:subs  端末ごとの宛先と条件（キーは宛先のハッシュ）
 *   push:last  端末ごとの「ここまで知らせた」日時。二重に送らず、失敗した分・通知しない時間帯の分は次の回に送る
 *   push:vapid 送信元を証明する鍵（初回に自動で作る）
 */
import { createHash } from 'node:crypto';

export const TARGETS = ['all', 'jp', 'fav'];
export const LIMITS = { ip: 20, ipWindow: 600, device: 5, deviceWindow: 60, perDay: 5000, subs: 20000 };
/** これより前にサイトに載った試合は知らせない */
export const MAX_AGE_MS = 48 * 3600e3;
/** 自分で数える無料枠（30日あたり）: Vercel の受付の呼び出し 100 万回、保存先の命令 50 万回 */
export const FREE = { calls: 1_000_000, commands: 500_000 };

const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const hash = (s) => createHash('sha256').update(s).digest('base64url').slice(0, 32);
export const subId = (endpoint) => hash(endpoint);

export class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** ブラウザの通知サービス以外の宛先は受け付けない（他サイトへ送らせる悪用を防ぐ） */
export function parseEndpoint(v) {
  let u;
  try { u = new URL(v); } catch { throw new InputError('宛先が正しくありません'); }
  if (typeof v !== 'string' || v.length > 1000 || u.protocol !== 'https:' || u.port || u.username || !PUSH_HOSTS.test(u.hostname)) {
    throw new InputError('宛先が正しくありません');
  }
  return v;
}

export function parseSubscription(body) {
  const s = body?.subscription;
  const endpoint = parseEndpoint(s?.endpoint);
  const b64 = /^[A-Za-z0-9_-]{16,120}={0,2}$/;
  if (!b64.test(s.keys?.p256dh ?? '') || !b64.test(s.keys?.auth ?? '')) throw new InputError('宛先が正しくありません');
  if (!TARGETS.includes(body.target)) throw new InputError('対象が正しくありません');
  const favs = Array.isArray(body.favs) ? body.favs : [];
  if (favs.length > 200 || favs.some((f) => typeof f !== 'string' || !f || f.length > 80)) throw new InputError('お気に入りが正しくありません');
  let quiet = null;
  if (body.quiet) {
    const { from, to } = body.quiet;
    if (!HM.test(from) || !HM.test(to)) throw new InputError('時刻が正しくありません');
    if (from !== to) quiet = { from, to };
  }
  return { sub: { endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } }, target: body.target, favs: body.target === 'fav' ? favs : [], quiet };
}

/** 通知しない時間帯か（日本時間。23:00〜07:00 のように日をまたぐ指定もできる） */
export function inQuiet(quiet, now) {
  if (!quiet) return false;
  const hm = new Date(now + 9 * 3600e3).toISOString().slice(11, 16);
  return quiet.from < quiet.to ? hm >= quiet.from && hm < quiet.to : hm >= quiet.from || hm < quiet.to;
}

/** この端末に知らせる試合（新しい順） */
export function pickMatches(rec, matches, last, now) {
  const favs = new Set(rec.favs);
  return matches
    .filter((m) => m.at > last && now - Date.parse(m.at) < MAX_AGE_MS)
    .filter((m) => rec.target === 'all' || (rec.target === 'jp' ? m.jp : favs.has(m.hs) || favs.has(m.as)))
    .sort((a, b) => b.pub.localeCompare(a.pub));
}

/** 結果が分かることがある見出しは入れない */
export function buildMessage(rec, list) {
  const url = rec.target === 'fav' ? '/f/' : '/';
  const card = (m) => `${m.home} 対 ${m.away}`;
  if (list.length === 1) return { title: card(list[0]), body: `${list[0].comp} のハイライトが載りました`, url };
  const rest = list.length - 3;
  return { title: `新しいハイライト ${list.length}試合`, body: list.slice(0, 3).map(card).join('、') + (rest > 0 ? ` ほか${rest}試合` : ''), url };
}

export function createPush({ redis, send, generateKeys, fetchMatches, now = () => Date.now() }) {
  async function vapid() {
    const [cur] = await redis([['GET', 'push:vapid']]);
    if (cur) return JSON.parse(cur);
    // 同時に作られても、先に保存された方だけを使う
    const [, saved] = await redis([['SET', 'push:vapid', JSON.stringify(generateKeys()), 'NX'], ['GET', 'push:vapid']]);
    return JSON.parse(saved);
  }

  /** 登録・変更・解除の連打を止める */
  const blocked = new Map(); // 止めた相手を覚えておき、保存先への問い合わせも減らす
  const tooMany = () => new InputError('操作が続いたため、少し時間をおいてからもう一度お試しください', 429);
  async function limit(ip, endpoint) {
    const t = Math.floor(now() / 1000);
    if ((blocked.get(ip) ?? 0) > t) throw tooMany();
    const keys = [
      [`push:rl:ip:${hash(ip)}:${Math.floor(t / LIMITS.ipWindow)}`, LIMITS.ipWindow, LIMITS.ip],
      [`push:rl:dev:${subId(endpoint)}:${Math.floor(t / LIMITS.deviceWindow)}`, LIMITS.deviceWindow, LIMITS.device],
      [`push:rl:day:${Math.floor(t / 86400)}`, 86400, LIMITS.perDay],
    ];
    const out = await redis(keys.flatMap(([k, ttl]) => [['INCR', k], ['EXPIRE', k, ttl]]));
    const over = keys.find(([, , max], i) => out[i * 2] > max);
    if (over) {
      if (blocked.size > 5000) blocked.clear();
      blocked.set(ip, (Math.floor(t / over[1]) + 1) * over[1]);
      throw tooMany();
    }
  }

  async function register(body, ip) {
    const rec = parseSubscription(body);
    await limit(ip, rec.sub.endpoint);
    const id = subId(rec.sub.endpoint);
    const [exists, count] = await redis([['HEXISTS', 'push:subs', id], ['HLEN', 'push:subs']]);
    if (!exists) {
      if (count >= LIMITS.subs) throw new InputError('登録できる数の上限に達しています', 503);
      // 本当に届く宛先かどうかを、登録完了の通知を送って確かめる
      const status = await send(rec.sub, { title: '通知を登録しました', body: '新しいハイライトが載ったらお知らせします', url: '/' }, await vapid());
      if (status >= 400) throw new InputError('この端末には通知を送れませんでした', 400);
      await redis([['HSET', 'push:last', id, new Date(now()).toISOString()]]);
    }
    await redis([['HSET', 'push:subs', id, JSON.stringify(rec)]]);
    return { ok: true };
  }

  async function unregister(body, ip) {
    const endpoint = parseEndpoint(body?.endpoint);
    await limit(ip, endpoint);
    const id = subId(endpoint);
    await redis([['HDEL', 'push:subs', id], ['HDEL', 'push:last', id]]);
    return { ok: true };
  }

  /** 新しい試合を、条件に合う端末へ送る。何度呼ばれても同じ試合は 1 回しか送らない */
  async function sendAll({ deadline = now() + 240_000 } = {}) {
    const [lock] = await redis([['SET', 'push:lock', '1', 'NX', 'EX', '300']]);
    if (!lock) return { skipped: '送信中' };
    const r = { matches: 0, devices: 0, sent: 0, quiet: 0, removed: 0, failed: 0, left: 0 };
    let commands = 4;
    try {
      const matches = await fetchMatches();
      r.matches = matches.length;
      const latest = matches.reduce((a, m) => (m.at > a ? m.at : a), '');
      const keys = await vapid();
      let cursor = '0';
      do {
        const [[next, flat]] = await redis([['HSCAN', 'push:subs', cursor, 'COUNT', '500']]);
        cursor = String(next);
        commands += 1;
        const ids = flat.filter((_, i) => i % 2 === 0);
        if (!ids.length) continue;
        const [lasts] = await redis([['HMGET', 'push:last', ...ids]]);
        commands += 1;
        const done = [], gone = [];
        const jobs = ids.map((id, i) => async () => {
          r.devices++;
          const rec = JSON.parse(flat[i * 2 + 1]);
          const list = pickMatches(rec, matches, lasts[i] ?? '', now());
          if (!list.length) return;
          if (inQuiet(rec.quiet, now())) { r.quiet++; return; }
          if (now() > deadline) { r.left++; return; }
          const status = await send(rec.sub, buildMessage(rec, list), keys).catch(() => 599);
          if (status < 300) { r.sent++; done.push(id, latest); }
          else if (status === 404 || status === 410) { r.removed++; gone.push(id); }
          else r.failed++;
        });
        await Promise.all(Array.from({ length: 40 }, async () => { for (let j; (j = jobs.shift()); ) await j(); }));
        const writes = [];
        if (done.length) writes.push(['HSET', 'push:last', ...done]);
        if (gone.length) writes.push(['HDEL', 'push:subs', ...gone], ['HDEL', 'push:last', ...gone]);
        if (writes.length) { await redis(writes); commands += writes.length; }
      } while (cursor !== '0');
    } finally {
      await redis([['DEL', 'push:lock']]);
    }
    return { ...r, usage: await usage(commands + 20) };
  }

  /** 過去 30 日の使用量の目安。登録・解除 1 回につき命令は最大 13 */
  async function usage(sendCommands) {
    const day = Math.floor(now() / 86400e3);
    await redis([['HINCRBY', 'push:usage', `c${day}`, sendCommands], ['HINCRBY', 'push:usage', `s${day}`, 1]]);
    const [flat] = await redis([['HGETALL', 'push:usage']]);
    const u = {};
    for (let i = 0; i < flat.length; i += 2) u[flat[i]] = Number(flat[i + 1]);
    const days = Array.from({ length: 30 }, (_, i) => day - i);
    const old = Object.keys(u).filter((k) => Number(k.slice(1)) < day - 30);
    if (old.length) await redis([['HDEL', 'push:usage', ...old]]);
    const sum = (p) => days.reduce((n, d) => n + (u[p + d] ?? 0), 0);
    return { calls: sum('r') + sum('s'), commands: sum('c') + sum('r') * 13 };
  }
  const countRequest = () => redis([['HINCRBY', 'push:usage', `r${Math.floor(now() / 86400e3)}`, 1]]);

  return { vapid, register, unregister, sendAll, countRequest };
}
