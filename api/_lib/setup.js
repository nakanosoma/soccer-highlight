import { sendNotification, generateVAPIDKeys } from 'web-push';
import { createPush, InputError } from './core.js';
import { redis } from './redis.js';

export const SITE = 'https://www.soccer-highlights.com';

/** 送信。通知サービスの応答コードを返す（つながらないときは 599） */
async function send(sub, payload, keys) {
  try {
    const r = await sendNotification(sub, JSON.stringify(payload), {
      vapidDetails: { subject: SITE, publicKey: keys.publicKey, privateKey: keys.privateKey },
      TTL: 12 * 3600, urgency: 'normal', timeout: 10_000,
    });
    return r.statusCode;
  } catch (e) {
    return e?.statusCode ?? 599;
  }
}

export const push = createPush({
  redis, send, generateKeys: generateVAPIDKeys,
  // 公開中のサイトに載っている試合だけを知らせる
  fetchMatches: async () => {
    const res = await fetch(`${SITE}/notify.json`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`notify.json ${res.status}`);
    return (await res.json()).matches;
  },
});

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });

export const failure = (e) => {
  if (e instanceof InputError) return json({ error: e.message }, e.status);
  console.error(e?.message ?? e);
  return json({ error: 'うまくいきませんでした。時間をおいてもう一度お試しください' }, 500);
};
