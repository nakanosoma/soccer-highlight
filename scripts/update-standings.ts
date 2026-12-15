/**
 * 対象 8 リーグの順位表を取得し、data/standings.json に保存する。
 *  - 6 リーグ: football-data.org（API キーがある場合。失敗時は Wikipedia）
 *  - ベルギー・J1（football-data の無料対象外）: 英語版 Wikipedia のシーズン記事
 * 記事内（または転載されている「<シーズン> <リーグ> table」テンプレート）の Sports table を読む。
 *  - 勝・分・敗・得点・失点が書かれていればそれを使う
 *  - 自動集計形式（match_AAA_BBB=2–1）の場合は試合結果から集計する
 * 順位は記事の team_order があればそれに従い、なければ 勝ち点 → 得失点差 → 得点 で並べる。
 */
import { seasonFromDate } from '../src/lib/parse';
import type { StandingsFile, StandingRow, TeamsFile } from '../src/lib/types';
import { titlesToQids } from './update-players';
import { findLogo, findWikiLogo, labels } from './resolve-teams';
import { fetchJson, readJson, writeJson } from './util';
import { FD_COMPETITIONS, FD_KEY, fdFetch, mapTeams, parseFdStandings, type FdStandingsResponse } from './football-data';

export const STANDINGS_LEAGUES: { id: string; en: string }[] = [
  { id: 'premier', en: 'Premier League' },
  { id: 'laliga', en: 'La Liga' },
  { id: 'bundesliga', en: 'Bundesliga' },
  { id: 'seriea', en: 'Serie A' },
  { id: 'ligue1', en: 'Ligue 1' },
  { id: 'eredivisie', en: 'Eredivisie' },
  { id: 'belgium', en: 'Belgian Pro League' },
  { id: 'j1', en: 'J1 League' },
];

/** 1 回の実行で新しく探すロゴの上限（無料 API の回数制限のため。残りは次回） */
const MAX_NEW_LOGOS = Number(process.env.MAX_NEW_LOGOS ?? 25);

async function wikitext(title: string): Promise<string | null> {
  const url = `https://en.wikipedia.org/w/api.php?action=parse&format=json&formatversion=2&prop=wikitext&redirects=1&page=${encodeURIComponent(title)}`;
  const res = await fetchJson<{ parse?: { wikitext: string } }>(url);
  return res.parse?.wikitext ?? null;
}

/** {{ ... }} の対応を取りながら、開始位置からテンプレート全体を切り出す */
function extractTemplate(text: string, start: number): string {
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    if (text[i] === '{' && text[i + 1] === '{') { depth++; i++; continue; }
    if (text[i] === '}' && text[i + 1] === '}') { depth--; i++; if (depth === 0) return text.slice(start, i + 1); }
  }
  return text.slice(start);
}

/** テンプレート引数を | で分割（[[ ]] と {{ }} の内側は分割しない） */
function splitParams(tpl: string): Map<string, string> {
  const body = tpl.slice(2, -2);
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '[[' || two === '{{') { depth++; cur += two; i++; continue; }
    if (two === ']]' || two === '}}') { depth--; cur += two; i++; continue; }
    if (body[i] === '|' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += body[i];
  }
  parts.push(cur);
  const map = new Map<string, string>();
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq < 0) continue;
    map.set(p.slice(0, eq).trim(), p.slice(eq + 1).trim());
  }
  return map;
}

const stripComments = (s: string) => s.replace(/<!--[\s\S]*?-->/g, '');
const linkTarget = (s: string) => s.match(/\[\[([^\]|]+)/)?.[1]?.trim() ?? s.replace(/<[^>]+>/g, '').trim();
const linkDisplay = (s: string) => s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
const num = (s: string | undefined) => (s && /^-?\d+$/.test(s.trim()) ? Number(s.trim()) : 0);

function findBlocks(text: string, name: RegExp): string[] {
  const out: string[] = [];
  const re = new RegExp(`\\{\\{\\s*#invoke:\\s*${name.source}`, 'gi');
  for (const m of text.matchAll(re)) out.push(extractTemplate(text, m.index!));
  return out;
}

interface Parsed { rows: Omit<StandingRow, 'qid' | 'name' | 'logo'>[]; updated: string | null }

export function parseStandings(texts: string[]): Parsed | null {
  const clean = texts.map(stripComments);
  const tables = clean.flatMap((t) => findBlocks(t, /sports table/)).map(splitParams);
  const table = tables.find((p) => [...p.keys()].some((k) => k.startsWith('name_')));
  if (!table) return null;
  // 試合結果（自動集計形式・別ブロックの sports results も含む）
  const matches = new Map<string, string>();
  for (const p of [...tables, ...clean.flatMap((t) => findBlocks(t, /sports results/)).map(splitParams)]) {
    for (const [k, v] of p) if (k.startsWith('match_') && v) matches.set(k, v);
  }

  const codes = (table.get('team_order')?.split(',').map((s) => s.trim()).filter(Boolean)) ??
    [...table.keys()].filter((k) => /^team\d+$/.test(k)).sort((a, b) => num(a.slice(4)) - num(b.slice(4))).map((k) => table.get(k)!.trim());
  const allCodes = codes.length ? codes : [...table.keys()].filter((k) => k.startsWith('name_')).map((k) => k.slice(5));

  const hasExplicit = allCodes.some((c) => table.has(`win_${c}`));
  const stat = new Map(allCodes.map((c) => [c, { w: 0, d: 0, l: 0, gf: 0, ga: 0 }]));
  if (hasExplicit) {
    for (const c of allCodes) stat.set(c, { w: num(table.get(`win_${c}`)), d: num(table.get(`draw_${c}`)), l: num(table.get(`loss_${c}`)), gf: num(table.get(`gf_${c}`)), ga: num(table.get(`ga_${c}`)) });
  } else {
    for (const [k, v] of matches) {
      const m = k.match(/^match_([A-Za-z0-9]+)_([A-Za-z0-9]+)$/);
      const sc = linkDisplay(v).match(/(\d+)\s*[–-]\s*(\d+)/);
      if (!m || !sc || !stat.has(m[1]) || !stat.has(m[2])) continue;
      const [h, a] = [Number(sc[1]), Number(sc[2])];
      const H = stat.get(m[1])!, A = stat.get(m[2])!;
      H.gf += h; H.ga += a; A.gf += a; A.ga += h;
      if (h > a) { H.w++; A.l++; } else if (h < a) { A.w++; H.l++; } else { H.d++; A.d++; }
    }
  }
  const rows = allCodes.map((c) => {
    const s = stat.get(c)!;
    const pts = s.w * 3 + s.d + num(table.get(`adjust_points_${c}`)) + num(table.get(`startpoints_${c}`));
    return { code: c, title: linkTarget(table.get(`name_${c}`) ?? c), played: s.w + s.d + s.l, won: s.w, drawn: s.d, lost: s.l, gf: s.gf, ga: s.ga, gd: s.gf - s.ga, pts, pos: 0 };
  });
  if (!table.has('team_order')) rows.sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf);
  rows.forEach((r, i) => (r.pos = i + 1));
  return { rows, updated: table.get('update')?.replace(/<[^>]+>/g, '').trim() || null };
}

type BaseRow = Omit<StandingRow, 'qid' | 'name' | 'logo'>;

async function fromWikipedia(enSeason: string, leagueEn: string): Promise<{ rows: BaseRow[]; updated: string | null; source: string }> {
  const article = `${enSeason} ${leagueEn}`;
  const main = await wikitext(article);
  if (!main) throw new Error(`記事が見つかりません: ${article}`);
  let parsed = parseStandings([main]);
  if (!parsed) {
    const tpl = main.match(/\{\{\s*(?:Template:)?([^{}|]*\btable)\s*\}\}/i)?.[1];
    const t = tpl && (await wikitext(`Template:${tpl.trim()}`));
    if (t) parsed = parseStandings([t, main]);
  }
  if (!parsed || parsed.rows.length < 8) throw new Error(`順位表を読み取れません: ${article}`);
  return { ...parsed, source: `https://en.wikipedia.org/wiki/${encodeURIComponent(article.replace(/ /g, '_'))}` };
}

export async function updateStandings(): Promise<{ changed: boolean; errors: string[] }> {
  const file = readJson<StandingsFile>('standings.json', { leagues: {} });
  const teams = readJson<TeamsFile>('teams.json', { names: {} });
  const season = seasonFromDate(new Date().toISOString());
  const enSeason = season.replace('/', '–');
  const errors: string[] = [];
  let newLogos = 0;

  // 既知のロゴ・表示名（動画上の名前）を Q-ID で引けるようにする
  const byQid = new Map<string, { name: string; logo: string | null | undefined }>();
  for (const [k, e] of Object.entries(teams.names)) if (e.qid && !k.startsWith('W:') && !k.startsWith('N:')) byQid.set(e.qid, { name: k, logo: e.logo });
  const prevLogo = new Map<string, string | null>();
  for (const l of Object.values(file.leagues)) for (const r of l.rows) if (r.qid && r.logo) prevLogo.set(r.qid, r.logo);

  // 手動指定のロゴ（data/logo-overrides.json）を最優先
  const overrides = readJson<Record<string, { logo?: string }>>('logo-overrides.json', {});
  async function finish(rows: (BaseRow & { qid: string | null; crest?: string | null })[]): Promise<StandingRow[]> {
    const lab = await labels([...new Set(rows.map((r) => r.qid).filter((x): x is string => !!x))]);
    const out: StandingRow[] = [];
    for (const { crest, ...r } of rows) {
      const known = r.qid ? byQid.get(r.qid) : undefined;
      let logo = (r.qid ? overrides[r.qid]?.logo : undefined) ?? crest ?? known?.logo ?? (r.qid ? prevLogo.get(r.qid) : null) ?? null;
      if (!logo && r.qid && newLogos < MAX_NEW_LOGOS) {
        newLogos++;
        // 新しく昇格したクラブなどロゴがないとき: TheSportsDB → Wikidata / Wikipedia の順に探す
        logo = (await findLogo(lab.get(r.qid)?.en ?? r.title, false)) ?? (await findWikiLogo(r.qid));
        if (logo) console.log(`[standings] ロゴを追加: ${lab.get(r.qid)?.ja ?? r.title}`);
        else console.log(`[standings] ロゴが見つかりません: ${lab.get(r.qid)?.ja ?? r.title}（data/logo-overrides.json で手動指定できます）`);
      }
      out.push({ ...r, name: known?.name ?? lab.get(r.qid ?? '')?.ja ?? r.title, logo });
    }
    return out;
  }

  for (const lg of STANDINGS_LEAGUES) {
    const fdCode = FD_COMPETITIONS[lg.id];
    // 1. football-data.org（キーがあり、対応リーグの場合）
    if (FD_KEY && fdCode) {
      try {
        const res = await fdFetch<FdStandingsResponse>(`/competitions/${fdCode}/standings`);
        const table = parseFdStandings(res);
        if (!table || table.length < 8) throw new Error('順位表が空です');
        const hints = new Map((file.leagues[lg.id]?.rows ?? []).filter((r) => r.qid).map((r) => [r.code, r.qid!]));
        const qids = await mapTeams(table.map((r) => r.team), hints);
        const rows = await finish(table.map(({ team, ...r }) => ({ ...r, code: team.tla ?? String(team.id), title: team.name, qid: qids.get(team.id) ?? null, crest: team.crest ?? null })));
        const fdSeason = res.season?.startDate ? seasonFromDate(res.season.startDate.slice(0, 10) + 'T00:00:00Z') : season;
        file.leagues[lg.id] = { season: fdSeason, source: 'https://www.football-data.org/', updated: new Date().toISOString().slice(0, 10), rows };
        console.log(`[standings] ${lg.en}: ${rows.length} チーム（football-data.org）`);
        continue;
      } catch (e) {
        // Wikipedia で表示は続けるが、キーの誤りなどに気づけるようエラーとして通知する
        console.warn(`[standings] ${lg.en}: football-data.org から取得できないため Wikipedia を使います`);
        errors.push(`${lg.en}（football-data.org）: ${(e as Error).message}`);
      }
    }
    // 2. Wikipedia
    try {
      const w = await fromWikipedia(enSeason, lg.en);
      const qids = await titlesToQids(w.rows.map((r) => r.title), 'en');
      const rows = await finish(w.rows.map((r) => ({ ...r, qid: qids.get(r.title) ?? null })));
      file.leagues[lg.id] = { season, source: w.source, updated: w.updated, rows };
      console.log(`[standings] ${lg.en}: ${rows.length} チーム（Wikipedia, ${w.updated ?? '更新日不明'}）`);
    } catch (e) {
      errors.push(`${lg.en}: ${(e as Error).message}`);
    }
  }
  const changed = writeJson('standings.json', file);
  return { changed, errors };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  updateStandings()
    .then((r) => { if (r.errors.length) { console.error(r.errors.join('\n')); process.exit(1); } })
    .catch((e) => { console.error(e); process.exit(1); });
}
