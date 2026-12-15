/**
 * 欧州でプレーする日本人選手の現所属を Wikipedia から取得し、
 * 所属履歴（data/players.json）を更新する。移籍を検知したら
 * 旧所属を終了日つきで閉じ、新所属を開始日つきで追加する。
 */
import { TRACKING_START } from '../src/lib/config';
import type { Membership, PlayersFile } from '../src/lib/types';
import { fetchJson, readJson, today, writeJson } from './util';

const WIKI = 'https://ja.wikipedia.org/w/api.php';
const PAGES = ['ヨーロッパのサッカーリーグに所属する日本人選手一覧'];

interface Current {
  player: string;
  playerTitle: string;
  clubTitle: string;
  clubName: string;
  clubForeign?: { lang: string; title: string };
  country: string;
  league: string;
}

const linkText = (s: string) =>
  s.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/\[\[([^\]]+)\]\]/g, '$1');

interface Link { title: string; name: string; foreign?: { lang: string; title: string } }

/** 最初の [[記事|表示]] または {{仮リンク|記事|言語|外国語記事|label=表示}} を読む */
function parseLink(s: string): Link | null {
  const wl = s.match(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/);
  const kl = s.match(/\{\{仮リンク\|([^|}]+)\|([a-z-]+)\|([^|}]+)(?:\|label=([^|}]+))?[^}]*\}\}/);
  const wlAt = wl?.index ?? Infinity;
  const klAt = kl?.index ?? Infinity;
  const strip = (x: string) => x.replace(/\s*\(.*?\)$/, '').replace(/^:[a-z-]+:/, '').trim();
  if (wl && wlAt < klAt) return { title: wl[1].trim(), name: strip(wl[2] ?? wl[1]) };
  if (kl) return { title: kl[1].trim(), name: strip(kl[4] ?? kl[1]), foreign: { lang: kl[2], title: kl[3].trim() } };
  return null;
}

export function parseCurrentPlayers(wikitext: string): Current[] {
  // <ref> は行をまたがない範囲でのみ除去（閉じ忘れで本文が消えるのを防ぐ）
  const text = wikitext
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref[^>\n]*\/>/g, '')
    .replace(/<ref[^>\n]*>[^\n]*?<\/ref>/g, '');
  const out: Current[] = [];
  let country = '';
  let capturing = false;
  let league = '';
  let headerClub: Link | null = null;
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    const sec = line.match(/^==\s*([^=].*?)\s*==$/);
    if (sec) { country = sec[1]; capturing = false; continue; }
    if (/^;\s*現在所属する選手/.test(line)) { capturing = true; league = ''; continue; }
    if (!capturing) continue;
    if (/^<\/div>/.test(line) || /^;\s*過去所属/.test(line)) { capturing = false; continue; }
    if (line.startsWith(';')) {
      // 「; [[シント＝トロイデンVV]]（1部）」のようにクラブ名が見出しの場合がある
      headerClub = parseLink(line);
      league = linkText(line.slice(1)).replace(/<[^>]+>/g, '').trim();
      continue;
    }
    if (!line.startsWith('*')) continue;
    const body = line.slice(1).trim();
    const p = parseLink(body);
    let player: { title: string; name: string };
    let rest: string;
    if (p && (body.startsWith('[[') || body.startsWith('{{仮リンク'))) {
      player = p;
      rest = body.slice(body.indexOf(body.startsWith('[[') ? ']]' : '}}') + 2);
    } else {
      const name = body.split(/[（(]/)[0].trim();
      if (!name) continue;
      player = { title: name, name };
      rest = body.slice(name.length);
    }
    const paren = rest.match(/[（(](.*)[)）]/);
    if (!paren) {
      if (headerClub && /[（(]\s*\d部|部\s*[)）]/.test(league)) {
        out.push({ player: player.name, playerTitle: player.title, clubTitle: headerClub.title, clubName: headerClub.name, clubForeign: headerClub.foreign, country, league: league.match(/[（(](.*?)[)）]/)?.[1] ?? league });
      }
      continue;
    }
    const c = parseLink(paren[1]);
    const plain = paren[1].split(/[,、，]/)[0].replace(/\s*\d{4}\s*[-–～〜].*$/, '').trim();
    const club: Link = c ?? { title: plain, name: plain };
    if (!club.title || /[{}\[\]<>|#]/.test(club.title)) continue;
    out.push({ player: player.name, playerTitle: player.title, clubTitle: club.title, clubName: club.name, clubForeign: club.foreign, country, league });
  }
  return out;
}

async function wikitext(page: string): Promise<string> {
  const url = `${WIKI}?action=parse&format=json&formatversion=2&prop=wikitext&page=${encodeURIComponent(page)}`;
  const res = await fetchJson<{ parse: { wikitext: string } }>(url);
  return res.parse.wikitext;
}

/** Wikipedia 記事名 → Wikidata Q-ID（リダイレクト解決つき） */
export async function titlesToQids(titles: string[], lang = 'ja'): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniq = [...new Set(titles)];
  for (let i = 0; i < uniq.length; i += 50) {
    const chunk = uniq.slice(i, i + 50);
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1&prop=pageprops&ppprop=wikibase_item&titles=${encodeURIComponent(chunk.join('|'))}`;
    const res = await fetchJson<{ query: { pages: { title: string; pageprops?: { wikibase_item?: string } }[]; redirects?: { from: string; to: string }[]; normalized?: { from: string; to: string }[] } }>(url);
    const byTitle = new Map(res.query.pages.map((p) => [p.title, p.pageprops?.wikibase_item]));
    const resolve = (t: string) => {
      let x = t;
      for (const n of res.query.normalized ?? []) if (n.from === x) x = n.to;
      for (const r of res.query.redirects ?? []) if (r.from === x) x = r.to;
      return byTitle.get(x);
    };
    for (const t of chunk) { const q = resolve(t); if (q) map.set(t, q); }
  }
  return map;
}

export async function updatePlayers(): Promise<{ changed: boolean; transfers: string[] }> {
  const file = readJson<PlayersFile>('players.json', { updatedAt: '', trackingStart: TRACKING_START, memberships: [] });
  const current: Current[] = [];
  for (const p of PAGES) current.push(...parseCurrentPlayers(await wikitext(p)));
  const open = file.memberships.filter((m) => m.until === null);
  if (open.length > 0 && current.length < open.length * 0.5) {
    throw new Error(`[players] 取得件数が急減しました（${open.length} → ${current.length}）。記事の形式変更の可能性があるため更新を中止します`);
  }
  const qids = await titlesToQids(current.filter((c) => !c.clubForeign).map((c) => c.clubTitle));
  // 日本語記事がないクラブ（仮リンク）は外国語版から Q-ID を引く
  const byLang = new Map<string, Current[]>();
  for (const c of current) if (c.clubForeign) byLang.set(c.clubForeign.lang, [...(byLang.get(c.clubForeign.lang) ?? []), c]);
  for (const [lang, list] of byLang) {
    const m = await titlesToQids(list.map((c) => c.clubForeign!.title), lang);
    for (const c of list) { const q = m.get(c.clubForeign!.title); if (q) qids.set(c.clubTitle, q); }
  }
  const firstRun = file.memberships.length === 0;
  const key = (m: { playerTitle: string; clubTitle: string }) => `${m.playerTitle}@@${m.clubTitle}`;
  const curKeys = new Set(current.map(key));
  const openKeys = new Set(open.map(key));
  const d = today();
  // 移籍の記録は日時（UTC）で持つ。ハイライト公開時刻と比べて、試合時点の所属を判定する
  const at = new Date().toISOString();
  const transfers: string[] = [];
  for (const m of open) {
    if (!curKeys.has(key(m))) { m.until = at; transfers.push(`退団: ${m.player}（${m.clubName}）`); }
  }
  for (const c of current) {
    if (openKeys.has(key(c))) {
      const m = open.find((x) => key(x) === key(c))!;
      Object.assign(m, { player: c.player, clubName: c.clubName, country: c.country, league: c.league, clubQid: qids.get(c.clubTitle) ?? m.clubQid });
      continue;
    }
    const { clubForeign: _f, ...rest } = c;
    file.memberships.push({ ...rest, clubQid: qids.get(c.clubTitle) ?? null, since: firstRun ? null : at, until: null } satisfies Membership);
    openKeys.add(key(c));
    if (!firstRun) transfers.push(`加入: ${c.player}（${c.clubName}）`);
  }
  file.memberships.sort((a, b) => a.country.localeCompare(b.country) || a.clubName.localeCompare(b.clubName) || a.player.localeCompare(b.player));
  const changed = writeJson('players.json', { ...file, updatedAt: d });
  return { changed, transfers };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  updatePlayers().then((r) => { console.log(`[players] 変更: ${r.changed}`); r.transfers.forEach((t) => console.log('  ' + t)); })
    .catch((e) => { console.error(e); process.exit(1); });
}
