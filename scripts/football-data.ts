/**
 * football-data.org（無料プラン）との連携。
 *  - 6 リーグ（プレミア・ラ・リーガ・ブンデス・セリエA・リーグ・アン・エールディヴィジ）の順位表
 *  - クラブのロゴ（crest）。上記 6 リーグと CL 出場クラブ
 * API キー（FOOTBALL_DATA_API_KEY）が必要。無料プランは 1 分 10 回までのため間隔を空けて呼ぶ。
 * football-data のチームは Wikidata の Q-ID に対応付けて data/fd-teams.json にキャッシュする。
 */
import type { FdTeamsFile } from '../src/lib/types';
import { titlesToQids } from './update-players';
import { fetchText, readJson, sleep, writeJson } from './util';

export const FD_KEY = process.env.FOOTBALL_DATA_API_KEY?.trim();
const API = 'https://api.football-data.org/v4';
const INTERVAL_MS = 6500;

/** サイトの大会 ID → football-data の大会コード */
export const FD_COMPETITIONS: Record<string, string> = {
  premier: 'PL',
  laliga: 'PD',
  bundesliga: 'BL1',
  seriea: 'SA',
  ligue1: 'FL1',
  eredivisie: 'DED',
};

let last = 0;
export async function fdFetch<T>(path: string): Promise<T> {
  if (!FD_KEY) throw new Error('FOOTBALL_DATA_API_KEY が未設定です');
  const wait = INTERVAL_MS - (Date.now() - last);
  if (wait > 0) await sleep(wait);
  last = Date.now();
  return JSON.parse(await fetchText(`${API}${path}`, { headers: { 'X-Auth-Token': FD_KEY } })) as T;
}

export interface FdTeam { id: number; name: string; shortName?: string; tla?: string; crest?: string }

interface FdTableRow {
  position: number;
  team: FdTeam;
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  points: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
}

export interface FdStandingsResponse {
  season?: { startDate?: string; currentMatchday?: number };
  standings: { stage?: string; type: string; table: FdTableRow[] }[];
}

/** 順位表 API の応答から総合順位（TOTAL）を取り出す */
export function parseFdStandings(res: FdStandingsResponse) {
  const total = res.standings.find((s) => s.type === 'TOTAL' && (!s.stage || s.stage === 'REGULAR_SEASON')) ?? res.standings.find((s) => s.type === 'TOTAL');
  if (!total) return null;
  return total.table.map((r) => ({
    pos: r.position,
    team: r.team,
    played: r.playedGames,
    won: r.won,
    drawn: r.draw,
    lost: r.lost,
    gf: r.goalsFor,
    ga: r.goalsAgainst,
    gd: r.goalDifference,
    pts: r.points,
  }));
}

/** 英語名から Wikipedia 記事名の候補を作る */
export function titleCandidates(t: FdTeam): string[] {
  const base = t.name.trim();
  const short = t.shortName?.trim();
  const noPrefix = base.replace(/^(AFC|FC|SC|SV|RC|AS|SS|SSC|US|ACF|OGC|AJ|LOSC|RCD|CA|CD|UD|SD|Real Club|Club)\s+/, '');
  return [...new Set([
    base,
    base.replace(/\bA?FC\b\.?$/, (m) => (m.startsWith('A') ? 'A.F.C.' : 'F.C.')),
    noPrefix,
    short ? `${short} F.C.` : '',
    short ?? '',
  ].filter(Boolean))];
}

async function footballClubs(qids: string[]): Promise<Set<string>> {
  if (!qids.length) return new Set();
  const q = `SELECT DISTINCT ?item WHERE { VALUES ?item { ${qids.map((x) => `wd:${x}`).join(' ')} } ?item wdt:P31/wdt:P279* wd:Q476028 . }`;
  const text = await fetchText(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { Accept: 'application/sparql-results+json' } });
  const rows = (JSON.parse(text) as { results: { bindings: { item: { value: string } }[] } }).results.bindings;
  return new Set(rows.map((r) => r.item.value.split('/').pop()!));
}

/** 記事名で見つからない場合: 英語版 Wikipedia の全文検索で探す */
async function searchEnWikipedia(t: FdTeam): Promise<string | null> {
  for (const q of [...new Set([t.name, t.shortName].filter(Boolean))]) {
    const res = JSON.parse(await fetchText(`https://en.wikipedia.org/w/api.php?action=query&format=json&list=search&srlimit=5&srsearch=${encodeURIComponent(`${q} football club`)}`)) as { query: { search: { title: string }[] } };
    const titles = res.query.search.map((x) => x.title);
    const qids = await titlesToQids(titles, 'en');
    const clubs = await footballClubs([...new Set(qids.values())]);
    const hit = titles.map((x) => qids.get(x)).find((x) => x && clubs.has(x));
    if (hit) return hit;
  }
  return null;
}

/**
 * football-data のチームを Wikidata の Q-ID に対応付ける（キャッシュ利用）。
 * hints: Wikipedia 順位表で同じ 3 文字コードのチームが分かっている場合の Q-ID
 */
export async function mapTeams(teams: FdTeam[], hints = new Map<string, string>()): Promise<Map<number, string | null>> {
  const file = readJson<FdTeamsFile>('fd-teams.json', { teams: {} });
  const out = new Map<number, string | null>();
  const todo: FdTeam[] = [];
  for (const t of teams) {
    const c = file.teams[t.id];
    if (c?.qid) { out.set(t.id, c.qid); if (t.crest) c.crest = t.crest; continue; }
    todo.push(t);
  }
  if (todo.length) {
    const cands = new Map(todo.map((t) => [t.id, titleCandidates(t)]));
    const qidByTitle = await titlesToQids([...cands.values()].flat(), 'en');
    const clubs = await footballClubs([...new Set(qidByTitle.values())]);
    const now = new Date().toISOString();
    for (const t of todo) {
      const hint = t.tla ? hints.get(t.tla) : undefined;
      const qid = (hint && clubs.has(hint) ? hint : undefined) ??
        cands.get(t.id)!.map((c) => qidByTitle.get(c)).find((q) => q && clubs.has(q)) ?? hint ?? null;
      const found = qid ?? (await searchEnWikipedia(t));
      file.teams[t.id] = { qid: found, name: t.name, crest: t.crest ?? null, checkedAt: now };
      out.set(t.id, found);
      if (!found) console.log(`[football-data] Wikidata に対応付けできないチーム: ${t.name}`);
    }
  }
  writeJson('fd-teams.json', file);
  return out;
}

/** CL 出場クラブのロゴを取り込む（週 1 回程度で十分） */
export async function updateClCrests(): Promise<void> {
  const res = await fdFetch<{ teams: FdTeam[] }>('/competitions/CL/teams');
  await mapTeams(res.teams);
  console.log(`[football-data] CL 出場 ${res.teams.length} クラブのロゴを更新`);
}
