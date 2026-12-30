// Upstash Redis（REST）。接続先は Vercel の連携が環境変数で渡す
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

/** 複数の命令をまとめて送る。例: redis([['GET', 'a'], ['INCR', 'b']]) → 結果の配列 */
export async function redis(commands) {
  if (!url() || !token()) throw new Error('保存先が設定されていません');
  const res = await fetch(`${url()}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`保存先のエラー ${res.status}`);
  const out = await res.json();
  const bad = out.find((r) => r.error);
  if (bad) throw new Error(`保存先のエラー ${bad.error}`);
  return out.map((r) => r.result);
}
