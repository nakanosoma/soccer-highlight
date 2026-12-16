import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// 手元では .env（Git 管理外）から API キーを読む。GitHub Actions では Secrets が環境変数で渡される
if (existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
export const dataPath = (name: string) => join(ROOT, 'data', name);

export const UA = 'soccer-highlight-bot/1.0 (+https://github.com/nakanosoma/soccer-highlight)';

export function readJson<T>(name: string, fallback: T): T {
  const p = dataPath(name);
  if (!existsSync(p)) return fallback;
  return JSON.parse(readFileSync(p, 'utf8')) as T;
}

/** 内容が変わった場合のみ書き込む（不要なコミット・デプロイを防ぐ） */
export function writeJson(name: string, value: unknown): boolean {
  const p = dataPath(name);
  mkdirSync(dirname(p), { recursive: true });
  const next = JSON.stringify(value, null, 1) + '\n';
  if (existsSync(p) && readFileSync(p, 'utf8') === next) return false;
  writeFileSync(p, next);
  return true;
}

export async function fetchText(url: string, init: RequestInit = {}, retries = 5): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init.headers ?? {}) } });
      if (res.status === 429 || res.status >= 500) {
        // 混雑で断られたときは、相手が指定する秒数（なければ 5, 10, 20… 秒）待ってやり直す
        const wait = Number(res.headers.get('retry-after')) || 5 * 2 ** i;
        throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { wait: Math.min(wait, 60) * 1000 });
      }
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}: ${(await res.text()).slice(0, 300)}`), { fatal: true });
      return await res.text();
    } catch (e) {
      lastErr = e;
      if ((e as { fatal?: boolean }).fatal) throw e;
      if (i < retries - 1) await sleep((e as { wait?: number }).wait ?? 1000 * 2 ** i);
    }
  }
  throw lastErr;
}

export async function fetchJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  return JSON.parse(await fetchText(url, init)) as T;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const today = () => new Date().toISOString().slice(0, 10);
