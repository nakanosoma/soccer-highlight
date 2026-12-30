/**
 * 自動更新の最後に、通知の送信を頼む（GitHub Actions 用）。
 * 通知を押したのに動画がまだない、とならないよう、更新したページが公開されるまで待ってから頼む。
 */
import { readFileSync } from 'node:fs';
import { sleep } from './util';

const SITE = 'https://www.soccer-highlights.com';
const FREE = { calls: 1_000_000, commands: 500_000 };

const local = readFileSync('dist/notify.json', 'utf8');
const until = Date.now() + 5 * 60_000;
let live = false;
while (!live && Date.now() < until) {
  live = await fetch(`${SITE}/notify.json`, { cache: 'no-store' }).then((r) => r.text()).then((t) => t === local).catch(() => false);
  if (!live) await sleep(10_000);
}
if (!live) console.log('[push] 公開を確認できませんでした。今載っている分だけ知らせます');

const { ACTIONS_ID_TOKEN_REQUEST_URL: url, ACTIONS_ID_TOKEN_REQUEST_TOKEN: auth } = process.env;
if (!url || !auth) throw new Error('GitHub Actions の中で実行してください');
const { value } = (await (await fetch(`${url}&audience=soccer-highlights-push`, { headers: { Authorization: `Bearer ${auth}` } })).json()) as { value: string };
const res = await fetch(`${SITE}/api/push-send`, { method: 'POST', headers: { Authorization: `Bearer ${value}` } });
const out = (await res.json()) as { error?: string; failed?: number; usage?: { calls: number; commands: number } };
console.log(`[push] ${res.status} ${JSON.stringify(out)}`);
if (!res.ok) throw new Error('通知を送れませんでした');

// 無料枠の残りが 1 割を切ったら、この実行を失敗扱いにする（GitHub から持ち主にだけメールが届く）
if (out.usage) {
  for (const [k, name] of [['calls', 'Vercel の受付の呼び出し'], ['commands', '通知の保存先（Upstash）']] as const) {
    if (out.usage[k] >= FREE[k] * 0.9) {
      console.log(`::error title=無料枠が残り1割です::${name}: 30日で ${out.usage[k]} / ${FREE[k]}`);
      process.exitCode = 1;
    }
  }
}
