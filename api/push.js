// 通知の登録（POST）・解除（DELETE）・公開鍵の取得（GET）
import { InputError } from './_lib/core.js';
import { failure, json, push } from './_lib/setup.js';

const ipOf = (req) => req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

async function body(req) {
  // このサイトの画面からの操作だけを受け付ける
  const origin = req.headers.get('origin');
  if (!origin || new URL(origin).host !== req.headers.get('host')) throw new InputError('受け付けられません', 403);
  const text = await req.text();
  if (text.length > 20_000) throw new InputError('データが大きすぎます', 413);
  try { return JSON.parse(text); } catch { throw new InputError('データが正しくありません'); }
}

const handle = (fn) => async (req) => {
  try {
    const b = await body(req);
    await push.countRequest();
    return json(await fn(b, ipOf(req)));
  } catch (e) { return failure(e); }
};

export async function GET() {
  try { return json({ key: (await push.vapid()).publicKey }, 200, { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' }); }
  catch (e) { return failure(e); }
}
export const POST = handle(push.register);
export const DELETE = handle(push.unregister);
