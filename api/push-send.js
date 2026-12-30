// 新しい試合の通知を送る。このリポジトリの GitHub Actions（main）からの呼び出しだけを受け付ける。
// GitHub が発行する一時的な証明書で確かめるので、鍵の受け渡しがいらない
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { failure, json, push } from './_lib/setup.js';

const ISSUER = 'https://token.actions.githubusercontent.com';
const jwks = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/jwks`));

export async function POST(req) {
  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
    const { payload } = await jwtVerify(token, jwks, { issuer: ISSUER, audience: 'soccer-highlights-push' });
    if (payload.repository_id !== '1497216039' || payload.ref !== 'refs/heads/main') throw new Error('対象外');
  } catch { return json({ error: '受け付けられません' }, 401); }
  try { return json(await push.sendAll()); } catch (e) { return failure(e); }
}
