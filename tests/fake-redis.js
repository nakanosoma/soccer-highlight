/** テスト用: 使っている命令だけを真似たメモリ上の保存先 */
export function fakeRedis() {
  const kv = new Map();
  const h = (k) => kv.get(k) ?? (kv.set(k, new Map()), kv.get(k));
  const ops = {
    GET: (k) => kv.get(k) ?? null,
    SET: (k, v, ...o) => (o.includes('NX') && kv.has(k) ? null : (kv.set(k, v), 'OK')),
    DEL: (k) => Number(kv.delete(k)),
    INCR: (k) => (kv.set(k, (kv.get(k) ?? 0) + 1), kv.get(k)),
    EXPIRE: () => 1,
    HSET: (k, ...a) => { for (let i = 0; i < a.length; i += 2) h(k).set(a[i], String(a[i + 1])); return 1; },
    HDEL: (k, ...f) => f.filter((x) => h(k).delete(x)).length,
    HEXISTS: (k, f) => Number(h(k).has(f)),
    HLEN: (k) => h(k).size,
    HMGET: (k, ...f) => f.map((x) => h(k).get(x) ?? null),
    HGETALL: (k) => [...h(k)].flat(),
    HSCAN: (k) => ['0', [...h(k)].flat()],
    HINCRBY: (k, f, n) => { h(k).set(f, String(Number(h(k).get(f) ?? 0) + Number(n))); return 1; },
  };
  const redis = async (cmds) => cmds.map(([c, ...a]) => { if (!ops[c]) throw new Error(`未対応 ${c}`); return ops[c](...a); });
  return { redis, kv };
}
