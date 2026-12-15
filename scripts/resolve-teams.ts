/**
 * 動画に登場するチーム名を Wikidata のクラブに結び付け、ロゴ URL を取得する。
 * 結果は data/teams.json にキャッシュし、新しいチーム名だけを問い合わせる。
 *
 * 結び付けの順序:
 *  1. 日本人選手の所属クラブ（Wikipedia 由来で Q-ID が確実）と名前が一致
 *  2. Wikidata の日本語検索（サッカークラブに限定）
 * ロゴ: TheSportsDB（無料 API）を英語名で検索
 */
import { competitionById } from '../src/lib/config';
import { parseVideo } from '../src/lib/parse';
import { canonicalTeamName, countryName, teamKey } from '../src/lib/teams';
import type { FdTeamsFile, PlayersFile, StandingsFile, TeamEntry, TeamsFile, VideosFile } from '../src/lib/types';
import { titlesToQids } from './update-players';
import { fetchJson, fetchText, readJson, sleep, writeJson } from './util';

const RETRY_DAYS = 14;
const WOMEN_LEAGUE = /女子|ウィメン|Women|Frauen|フラウエン|リーガF|プルミエール|WSL|スーパーリーグ/;
const WOMEN_EN = /Women|W\.?F\.?C|L\.?F\.?C|Ladies|Féminin|Femenino|Frauen|Vrouwen|Femminile/i;

/** リザーブ・ユース（前方一致で誤って結び付けない） */
const RESERVE = /\s?(II|B|U\d{2}|ユース|Youth|フベニール)$/;

const norm = (s: string) =>
  s.replace(/[・=＝\s.\-]/g, '').replace(/^(FC|AFC|CF|SC)|(FC|AFC|CF|SC|ウィメン|WFC|LFC)$/g, '').toLowerCase();

interface Candidate { qid: string; label: string; en?: string }

async function sparql<T>(query: string): Promise<T[]> {
  const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`;
  const res = await fetchJson<{ results: { bindings: T[] } }>(url, { headers: { Accept: 'application/sparql-results+json' } });
  return res.results.bindings;
}

async function searchWikidata(name: string): Promise<Candidate[]> {
  const q = `SELECT ?item ?ja ?en WHERE {
    SERVICE wikibase:mwapi { bd:serviceParam wikibase:api "EntitySearch"; wikibase:endpoint "www.wikidata.org";
      mwapi:search ${JSON.stringify(name)}; mwapi:language "ja". ?item wikibase:apiOutputItem mwapi:item. ?num wikibase:apiOrdinal true. }
    ?item wdt:P31/wdt:P279* wd:Q476028 .
    OPTIONAL { ?item rdfs:label ?ja FILTER(lang(?ja)="ja") }
    OPTIONAL { ?item rdfs:label ?en FILTER(lang(?en)="en") }
  } ORDER BY ?num LIMIT 10`;
  type B = { item: { value: string }; ja?: { value: string }; en?: { value: string } };
  const rows = await sparql<B>(q);
  return rows.map((r) => ({ qid: r.item.value.split('/').pop()!, label: r.ja?.value ?? name, en: r.en?.value }));
}

export async function labels(qids: string[]): Promise<Map<string, { ja?: string; en?: string }>> {
  const out = new Map<string, { ja?: string; en?: string }>();
  for (let i = 0; i < qids.length; i += 50) {
    const ids = qids.slice(i, i + 50).join('|');
    const res = await fetchJson<{ entities: Record<string, { labels?: Record<string, { value: string }> }> }>(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels&languages=ja|en&ids=${ids}`,
    );
    for (const [id, e] of Object.entries(res.entities)) out.set(id, { ja: e.labels?.ja?.value, en: e.labels?.en?.value });
  }
  return out;
}

/** Wikidata 検索で見つからない場合: 日本語版 Wikipedia の記事名・リダイレクト・全文検索から探す */
async function searchWikipedia(name: string, women: boolean): Promise<Candidate | null> {
  const res = await fetchJson<{ query: { search: { title: string }[] } }>(
    `https://ja.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=5&srsearch=${encodeURIComponent(`${name} サッカー クラブ`)}`,
  ).catch(() => ({ query: { search: [] } }));
  const titles = [name, ...res.query.search.map((x) => x.title).filter((t) => norm(t).includes(norm(name)))];
  const qids = await titlesToQids(titles);
  for (const t of titles) {
    const qid = qids.get(t);
    if (!qid) continue;
    type B = { en?: { value: string } };
    const rows = await sparql<B>(`SELECT ?en WHERE { wd:${qid} wdt:P31/wdt:P279* wd:Q476028 . OPTIONAL { wd:${qid} rdfs:label ?en FILTER(lang(?en)="en") } }`);
    if (!rows.length) continue;
    const en = rows[0].en?.value;
    if (WOMEN_EN.test(en ?? '') !== women) continue;
    return { qid, label: t, en };
  }
  return null;
}

let lastLogoCall = 0;
const LOGO_INTERVAL_MS = 4000;
const MAX_TEAMS_PER_RUN = Number(process.env.MAX_TEAMS_PER_RUN ?? 120);
export async function findLogo(en: string, women: boolean): Promise<string | null> {
  const base = en
    .replace(/&/g, 'and')
    .replace(/\s+(Club de Fútbol|Football Club|A\.?F\.?C\.?|F\.?C\.?|C\.?F\.?|S\.?C\.?|B\.?C\.?|V\.?V\.?|C\.?F\.?C\.?)$/i, '')
    .replace(/^(A\.?F\.?C\.?|F\.?C\.?|S\.?C\.?|A\.?C\.?|R\.?C\.?|S\.?S\.?|S\.?L\.?|R\.?C\.?D\.?|C\.?A\.?)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const words = base.split(' ');
  const tries = [...new Set([women ? `${base} Women` : '', base, en, words.length > 2 ? words.slice(0, 2).join(' ') : '', words.length > 1 ? words[words.length - 1] : ''].filter((x) => x && x.length >= 4))];
  for (const t of tries) {
    type T = { strTeam: string; strSport: string; strGender?: string; strBadge?: string };
    let teams: T[] | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = LOGO_INTERVAL_MS - (Date.now() - lastLogoCall);
      if (wait > 0) await sleep(wait);
      lastLogoCall = Date.now();
      const body = await fetchText(`https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=${encodeURIComponent(t)}`).catch(() => '');
      if (body.startsWith('{')) { teams = (JSON.parse(body) as { teams: T[] | null }).teams; break; }
      // レート制限（Cloudflare 1015 等）: 1 分待って再試行
      console.log('[teams] ロゴ API の制限に達したため 65 秒待機します');
      await sleep(65_000);
    }
    const hit = (teams ?? []).find((x) => x.strSport === 'Soccer' && (women ? x.strGender === 'Female' || WOMEN_EN.test(x.strTeam) : x.strGender !== 'Female') && x.strBadge);
    if (hit?.strBadge) return hit.strBadge + '/small';
  }
  return null;
}

/**
 * Wikidata / Wikipedia からクラブのロゴを探す（TheSportsDB にないクラブ用）。
 * 1. Wikidata の「ロゴ画像」（P154、Commons の画像）
 * 2. 英語版 Wikipedia の記事の代表画像（クラブ記事ではほぼエンブレム。英語版だけにある画像も含む）
 * どちらも 120px の縮小画像の URL を返す。
 */
export async function findWikiLogo(qid: string): Promise<string | null> {
  // 計測用のパラメータ（?utm_...）は外す
  const clean = (u: string) => u.replace(/\?.*$/, '');
  type E = { entities: Record<string, { claims?: { P154?: { mainsnak: { datavalue?: { value: string } } }[] }; sitelinks?: { enwiki?: { title: string } } }> };
  const ent = await fetchJson<E>(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|sitelinks&sitefilter=enwiki&ids=${qid}`).catch(() => null);
  const e = ent?.entities?.[qid];
  if (!e) return null;
  const file = e.claims?.P154?.[0]?.mainsnak.datavalue?.value;
  if (file) {
    type I = { query: { pages: { imageinfo?: { thumburl?: string; url?: string }[] }[] } };
    const info = await fetchJson<I>(`https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=url&iiurlwidth=120&titles=${encodeURIComponent(`File:${file}`)}`).catch(() => null);
    const ii = info?.query.pages[0]?.imageinfo?.[0];
    if (ii?.thumburl || ii?.url) return clean(ii.thumburl ?? ii.url!);
  }
  const title = e.sitelinks?.enwiki?.title;
  if (title) {
    type P = { query: { pages: { thumbnail?: { source: string } }[] } };
    const pi = await fetchJson<P>(`https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=120&pilicense=any&titles=${encodeURIComponent(title)}`).catch(() => null);
    const src = pi?.query.pages[0]?.thumbnail?.source;
    if (src) return clean(src);
  }
  return null;
}

// ---- 代表チームの国旗 ----

const SPECIAL_FLAGS: Record<string, string> = {
  日本: 'jp', イングランド: 'gb-eng', スコットランド: 'gb-sct', ウェールズ: 'gb-wls', 北アイルランド: 'gb-nir',
  韓国: 'kr', 北朝鮮: 'kp', アメリカ: 'us', 中国: 'cn', 台湾: 'tw', 香港: 'hk', イラン: 'ir', コソボ: 'xk',
};


async function flagFor(country: string): Promise<string | null> {
  const code = SPECIAL_FLAGS[country] ?? (await (async () => {
    type B = { iso: { value: string } };
    const rows = await sparql<B>(`SELECT ?iso WHERE { ?c (rdfs:label|skos:altLabel) ${JSON.stringify(country)}@ja ; wdt:P297 ?iso . } LIMIT 1`).catch(() => []);
    return rows[0]?.iso.value.toLowerCase() ?? null;
  })());
  return code ? `https://flagcdn.com/${code}.svg` : null;
}

export async function resolveTeams(): Promise<{ changed: boolean; unresolved: string[] }> {
  const videos = readJson<VideosFile>('videos.json', { updatedAt: '', videos: [] }).videos;
  const players = readJson<PlayersFile>('players.json', { updatedAt: '', trackingStart: '', memberships: [] });
  const file = readJson<TeamsFile>('teams.json', { names: {} });
  // football-data.org のロゴがあるクラブは TheSportsDB に問い合わせない
  const fd = readJson<FdTeamsFile>('fd-teams.json', { teams: {} });
  const crests = new Map(Object.values(fd.teams).filter((t) => t.qid && t.crest).map((t) => [t.qid!, t.crest!]));
  // ロゴを付けるのは対象 8 リーグのクラブのみ（ロゴは順位表の取得時に集めたもの）。それ以外のクラブはどのクラブかの特定だけ行う
  const st = readJson<StandingsFile>('standings.json', { leagues: {} });
  const leagueLogo = new Map<string, string | null>();
  for (const l of Object.values(st.leagues)) for (const r of l.rows) if (r.qid) leagueLogo.set(r.qid, r.logo);

  // 動画に登場するチーム（代表は国旗のみ）
  const wanted = new Map<string, { name: string; women: boolean }>();
  const nations = new Set<string>();
  // 新しい動画のチームから優先して調べる
  for (const v of [...videos].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))) {
    const p = parseVideo(v);
    if (!p) continue;
    const comp = competitionById(p.competitionId);
    if (comp?.national) { nations.add(countryName(p.home)); nations.add(countryName(p.away)); continue; }
    const women = !!comp?.women;
    for (const t of [p.home, p.away]) wanted.set(teamKey(t, women), { name: canonicalTeamName(t), women });
  }

  const now = Date.now();
  const allTodo = [...wanted].filter(([k]) => {
    const e = file.names[k];
    if (!e) return true;
    if (e.qid && (e.logo || !leagueLogo.has(e.qid))) return false;
    return now - Date.parse(e.checkedAt) > RETRY_DAYS * 86400e3;
  });
  // 1 回の更新で調べる数を制限（過去分の取り込み直後は数百チームになり、更新が時間切れになるため）。残りは次回以降
  const todo = allTodo.slice(0, MAX_TEAMS_PER_RUN);
  if (allTodo.length > todo.length) console.log(`[teams] 未確認 ${allTodo.length} チームのうち ${todo.length} チームを確認（残りは次回以降）`);

  // 1. 所属クラブとの一致
  const clubs = players.memberships.filter((m) => m.clubQid);
  const pending: [string, { name: string; women: boolean }, Candidate | null][] = [];
  for (const [k, t] of todo) {
    const n = norm(t.name);
    const pool = clubs.filter((m) => WOMEN_LEAGUE.test(m.league) === t.women);
    const hit =
      pool.find((m) => norm(m.clubName) === n || norm(m.clubTitle) === n) ??
      (n.length >= 3 ? pool.find((m) => norm(m.clubTitle).startsWith(n) && !RESERVE.test(m.clubTitle)) : undefined);
    pending.push([k, t, hit ? { qid: hit.clubQid!, label: hit.clubTitle } : null]);
  }

  // 2. Wikidata 検索
  let searched = 0;
  for (const row of pending) {
    if (row[2]) continue;
    const [, t] = row;
    const found = await searchWikidata(t.name).catch(() => []);
    const pick = t.women
      ? found.find((c) => WOMEN_EN.test(c.en ?? '') || /ウィメン|女子|レディース/.test(c.label))
      : found.find((c) => !WOMEN_EN.test(c.en ?? ''));
    // 1 チームの検索失敗で全体を止めない
    row[2] = pick ?? (await searchWikipedia(t.name, t.women).catch(() => null)) ?? null;
    if (++searched % 20 === 0) console.log(`[teams] 検索 ${searched} / ${pending.length}`);
    await sleep(300);
  }

  const lab = await labels([...new Set(pending.map((r) => r[2]?.qid).filter((x): x is string => !!x))]);
  const unresolved: string[] = [];
  const checkedAt = new Date().toISOString();
  for (const [k, t, c] of pending) {
    if (!c) {
      file.names[k] = { qid: null, label: t.name, checkedAt };
      unresolved.push(k);
      continue;
    }
    const l = lab.get(c.qid);
    const en = l?.en ?? c.en;
    const prev = file.names[k];
    const logo = (prev?.qid === c.qid && prev.logo) || crests.get(c.qid) || leagueLogo.get(c.qid) || null;
    file.names[k] = { qid: c.qid, label: l?.ja ?? c.label, en, logo, checkedAt } satisfies TeamEntry;
    console.log(`[teams] ${k} → ${l?.ja ?? c.label} (${c.qid}) ${logo ? 'ロゴあり' : 'ロゴなし'}`);
  }
  for (const c of nations) {
    const k = `N:${c}`;
    if (file.names[k]?.logo) continue;
    const logo = await flagFor(c);
    file.names[k] = { qid: null, label: c, logo, checkedAt };
    console.log(`[teams] 国旗 ${c} → ${logo ?? 'なし'}`);
  }
  file.names = Object.fromEntries(Object.entries(file.names).sort(([a], [b]) => a.localeCompare(b)));
  const changed = writeJson('teams.json', file);
  return { changed, unresolved };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  resolveTeams()
    .then((r) => { if (r.unresolved.length) console.log(`[teams] 未解決: ${r.unresolved.join(', ')}`); })
    .catch((e) => { console.error(e); process.exit(1); });
}
