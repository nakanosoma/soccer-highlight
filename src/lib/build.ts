/**
 * 保存データ（動画・所属・チーム）からサイト表示用のデータを組み立てる。
 * サイトのビルド時に毎回実行されるため、解析ルールの修正は過去分にも反映される。
 */
import { loadVideos } from './videos-store';
import playersJson from '../../data/players.json';
import teamsJson from '../../data/teams.json';
import fdTeamsJson from '../../data/fd-teams.json';
import logoOverridesJson from '../../data/logo-overrides.json';
import clubInfoJson from '../../data/club-info.json';
import { CHANNELS, CONFED_TABS, TABS, WEEK_BOUNDARY_HOUR_JST, channelById, competitionById, WOMEN_LEAGUE } from './config';
import { extractAppearances, parseVideo, stripEmoji } from './parse';
import { canonicalTeamName, countryName, shortHash, teamInitials, teamKey } from './teams';
import type {
  ClubInfoFile, FdTeamsFile, HighlightKind, JpPlayer, MatchView, Membership, ParsedVideo, PlayersFile, TeamEntry, TeamView, TeamsFile, VideoView, VideosFile,
} from './types';

const videosFile = loadVideos();
const videos = videosFile.videos;
/** 動画データの最終更新（新しい動画が入った日時） */
export const VIDEOS_UPDATED = videosFile.updatedAt;
// 女子は対象外: 女子リーグ所属の選手は除く
const players: PlayersFile = {
  ...(playersJson as PlayersFile),
  memberships: (playersJson as PlayersFile).memberships.filter((m) => !WOMEN_LEAGUE.test(m.league)),
};
const teams = (teamsJson as TeamsFile).names as Record<string, TeamEntry>;
/** football-data.org のロゴ（Q-ID 別）。あればこちらを優先 */
const crestByQid = new Map(
  Object.values((fdTeamsJson as FdTeamsFile).teams).filter((t) => t.qid && t.crest).map((t) => [t.qid!, t.crest!]),
);
// 手動指定のロゴ（data/logo-overrides.json）を最優先
for (const [qid, v] of Object.entries(logoOverridesJson as Record<string, { logo?: string } | string>))
  if (qid.startsWith('Q') && typeof v === 'object' && v.logo) crestByQid.set(qid, v.logo);
// 8 リーグのクラブは順位表のロゴも使う
for (const l of Object.values((standingsJson as StandingsFile).leagues))
  for (const r of l.rows) if (r.qid && r.logo && !crestByQid.has(r.qid)) crestByQid.set(r.qid, r.logo);

const KIND_RANK: Record<HighlightKind, number> = { long: 0, normal: 1, short: 2, pitch: 3 };

// ---- 週 ----

const pad = (n: number) => String(n).padStart(2, '0');

/** 週の開始日（火曜, YYYY-MM-DD）。境界は火曜 12:00 JST */
export function weekOf(iso: string): string {
  const t = new Date(Date.parse(iso) + (9 - WEEK_BOUNDARY_HOUR_JST) * 3600e3);
  const diff = (t.getUTCDay() - 2 + 7) % 7;
  const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - diff));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

const WD = ['日', '月', '火', '水', '木', '金', '土'];
export function weekLabel(week: string): string {
  const s = new Date(week + 'T00:00:00Z');
  const e = new Date(s.getTime() + 6 * 86400e3);
  const f = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WD[d.getUTCDay()]})`;
  const y = s.getUTCFullYear() !== new Date().getUTCFullYear() ? `${s.getUTCFullYear()}年 ` : '';
  return `${y}${f(s)}〜${f(e)}`;
}

export function formatJst(iso: string): string {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WD[d.getUTCDay()]}) ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

// ---- チーム ----

function teamEntry(name: string, women: boolean): TeamEntry | undefined {
  return teams[teamKey(name, women)];
}

/**
 * リーグ戦では、そのリーグのクラブ（順位表）から照合する。
 * 略称（例: 「ラシン」→ ラ・リーガのラシン・サンタンデール）が別クラブ（ラシン・クラブ）と誤って結び付くのを防ぎ、
 * 同じ試合が略称違いで 2 件になるのを防ぐ。
 */
const flat = (s: string) => stripEmoji(s).replace(/[・＝=\s.]/g, '');
function clubQid(name: string, women: boolean, compId?: string): string | null {
  const own = teamEntry(name, women)?.qid ?? null;
  const rows = compId ? (standingsJson as StandingsFile).leagues[compId]?.rows : undefined;
  if (!rows || women) return own;
  if (own && leagueOfQid.get(own) === compId) return own;
  const n = flat(canonicalTeamName(name));
  if (n.length < 2) return own;
  const hits = rows.filter((r) => r.qid && [r.name, r.title].some((x) => flat(x).startsWith(n) || n.startsWith(flat(x))));
  return hits.length === 1 ? hits[0].qid : own;
}

const isJapanTeam = (name: string) => /^(U-?\d{2}\s?)?(日本|なでしこジャパン)(代表)?$/.test(name) || /^(U-?\d{2})?日本/.test(name);

/** チームページの ID: クラブは Wikidata の Q-ID、代表は国コード、不明なものは名前のハッシュ */
export function teamSlug(name: string, women: boolean, national: boolean, compId?: string): string {
  if (national) {
    const flag = teams[`N:${countryName(name)}`]?.logo;
    const code = flag?.match(/\/([a-z-]+)\.svg$/)?.[1];
    const age = stripEmoji(name).match(/^U-?(\d{2})/)?.[1];
    return `n-${code ?? shortHash(countryName(name))}${age ? `-u${age}` : ''}${women ? '-w' : ''}`;
  }
  return clubQid(name, women, compId) ?? `x-${shortHash(teamKey(name, women))}`;
}

function teamView(name: string, women: boolean, national: boolean, compId?: string): TeamView {
  // 表示は配信元の表記（短く読みやすい）。照合には正規化した名前を使う
  const display = stripEmoji(name).replace(/=/g, '＝');
  const e = national ? undefined : teamEntry(name, women);
  const qid = national ? null : clubQid(name, women, compId);
  const logo = national ? teams[`N:${countryName(name)}`]?.logo ?? null : (qid && crestByQid.get(qid)) || (e?.qid === qid ? e?.logo : null) || null;
  return { name: display, logo, flag: national, initials: teamInitials(display), isJapan: national && isJapanTeam(display), slug: teamSlug(name, women, national, compId) };
}

// ---- 日本人 ----

/** iso（ハイライト公開日時など）の時点で所属していたか。since/until は日時（古いデータは日付のみ） */
function activeAt(m: Membership, iso: string): boolean {
  const since = m.since ?? players.trackingStart;
  return since <= iso && (m.until === null || iso < m.until);
}

const membershipsByQid = new Map<string, Membership[]>();
for (const m of players.memberships) {
  if (!m.clubQid) continue;
  membershipsByQid.set(m.clubQid, [...(membershipsByQid.get(m.clubQid) ?? []), m]);
}
const knownNames = [...new Set(players.memberships.map((m) => m.player))];

/** 現在、日本人が所属しているクラブの Q-ID */
export function clubHasJapanese(qid: string | null | undefined, iso = new Date().toISOString()): boolean {
  return !!qid && (membershipsByQid.get(qid) ?? []).some((m) => activeAt(m, iso));
}

// ---- 組み立て ----

function videoView(p: ParsedVideo): VideoView {
  return {
    id: p.video.id,
    channel: p.video.channel,
    channelName: channelById(p.video.channel).name,
    title: p.video.title,
    kind: p.kind,
    embeddable: p.video.embeddable !== false,
  };
}

/** 8 リーグのクラブ（順位表に載っているクラブ）の所属リーグ */
const leagueOfQid = new Map<string, string>();
for (const [id, l] of Object.entries((standingsJson as StandingsFile).leagues))
  for (const r of l.rows) if (r.qid) leagueOfQid.set(r.qid, id);

/**
 * トップチームではない所属（ユース・下部組織）。Wikipedia の一覧で U19・ユースなどの区分、
 * または 8 リーグのクラブなのに「その他」区分（例: バルセロナの下部組織の選手）。
 * 「その他」でも下部リーグのクラブ（アンテケラなど）はトップチームとして扱う。
 */
const isAcademy = (m: Membership) =>
  /U\d{2}|ユース|フベニール/.test(m.league) || (/^(男子)?その他$/.test(m.league) && !!m.clubQid && leagueOfQid.has(m.clubQid));

/**
 * 動画タイトルのリーグ名が間違っている場合（例: PSV の試合が「プレミアリーグ」）に、チームの所属リーグで正す。
 * タイトルがリーグ戦で、両チームとも同じ別リーグのクラブの場合のみ変更する。
 */
function fixLeague(p: ParsedVideo): ParsedVideo {
  if (competitionById(p.competitionId)?.type !== 'league' || !leagueOfQid.size) return p;
  const lh = leagueOfQid.get(teamEntry(p.home, false)?.qid ?? '');
  const la = leagueOfQid.get(teamEntry(p.away, false)?.qid ?? '');
  if (lh && lh === la && lh !== p.competitionId) return { ...p, competitionId: lh };
  return p;
}

function buildMatches(): MatchView[] {
  const groups = new Map<string, ParsedVideo[]>();
  for (const v of videos) {
    const parsed = parseVideo(v);
    if (!parsed) continue;
    const p = fixLeague(parsed);
    const comp = competitionById(p.competitionId);
    const women = !!comp?.women;
    const id = (n: string) => clubQid(n, women, p.competitionId) ?? canonicalTeamName(n);
    // 同一試合: 大会 + シーズン + ホーム + アウェイ（ノックアウトの2試合目はホーム/アウェイが逆）
    const key = `${p.competitionId}|${p.season}|${id(p.home)}|${id(p.away)}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  const out: MatchView[] = [];
  for (const [key, list] of groups) {
    const prio = (p: ParsedVideo) => channelById(p.video.channel).priority;
    // ピッチレベルは配信元にかかわらず最後（通常・ショートがなければ使う）
    const pitch = (p: ParsedVideo) => (p.kind === 'pitch' ? 1 : 0);
    list.sort((a, b) => pitch(a) - pitch(b) || prio(a) - prio(b) || KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.video.publishedAt.localeCompare(b.video.publishedAt));
    const primary = list[0];
    const comp = competitionById(primary.competitionId);
    const women = !!comp?.women;
    const national = !!comp?.national;
    const firstAt = list.map((p) => p.video.publishedAt).sort()[0];
    // 公開より後に取り込んだ動画もあるため、新着の印は「サイトに載った日時」で判定する
    const addedAt = list.map((p) => p.video.addedAt ?? p.video.publishedAt).sort()[0];
    const headlines = [...new Set(list.map((p) => p.headline).filter(Boolean))];
    const headline = headlines.join(' ／ ');
    const home = teamView(primary.home, women, national, primary.competitionId);
    const away = teamView(primary.away, women, national, primary.competitionId);

    // 日本人: 試合時点の所属 + 見出しに名前が出ている選手（所属チームの側に表示）
    const jp = new Map<string, JpPlayer>();
    if (!comp?.noJpBadge) {
      const sideQid = {
        home: national ? undefined : clubQid(primary.home, women, primary.competitionId),
        away: national ? undefined : clubQid(primary.away, women, primary.competitionId),
      };
      for (const side of ['home', 'away'] as const) {
        for (const m of (sideQid[side] && membershipsByQid.get(sideQid[side]!)) || []) {
          if (activeAt(m, firstAt) && !isAcademy(m)) jp.set(m.player, { name: m.player, team: side });
        }
      }
      for (const a of extractAppearances(headline, knownNames)) {
        const name = knownNames.find((n) => a.name.includes(n) && n.length >= 2) ?? a.name;
        if (jp.has(name)) continue;
        if (!knownNames.includes(name) && /・/.test(name)) continue; // 外国人選手の可能性
        let team: JpPlayer['team'] = null;
        if (national) team = home.isJapan ? 'home' : away.isJapan ? 'away' : null;
        else {
          // 所属履歴（期間外も含む）からどちらのチームかを推定
          const clubs = new Set(players.memberships.filter((m) => m.player === name).map((m) => m.clubQid));
          team = sideQid.home && clubs.has(sideQid.home) ? 'home' : sideQid.away && clubs.has(sideQid.away) ? 'away' : null;
        }
        jp.set(name, { name, team });
      }
    }

    out.push({
      key,
      competitionId: primary.competitionId,
      competitionName: comp?.name ?? 'その他',
      tab: comp?.tab ?? 'other',
      season: primary.season,
      // 節のない大会は、まとまりの見出しを大会名に（「その他」ではなく「プレシーズンマッチ」など）
      round: primary.round.num === null && primary.round.label === 'その他' ? { ...primary.round, label: comp?.name ?? 'その他' } : primary.round,
      shift: null,
      home,
      away,
      publishedAt: firstAt,
      addedAt,
      week: weekOf(firstAt),
      primary: videoView(primary),
      alternates: list.slice(1).map(videoView),
      jp: [...jp.values()],
      headlines,
    });
  }

  // 節ずれ: 週 × 大会ごとに最も多い節を「主な節」とする
  const byWeekComp = new Map<string, MatchView[]>();
  for (const m of out) {
    const k = `${m.week}|${m.competitionId}|${m.season}`;
    byWeekComp.set(k, [...(byWeekComp.get(k) ?? []), m]);
  }
  // 節ごとの「本来の週」= その節の試合が最も多い週（同数なら早い週）
  const byRound = new Map<string, MatchView[]>();
  for (const m of out) {
    if (m.round.num === null) continue;
    const k = `${m.competitionId}|${m.season}|${m.round.num}`;
    byRound.set(k, [...(byRound.get(k) ?? []), m]);
  }
  const homeWeek = new Map<string, string>();
  for (const [k, list] of byRound) {
    const c = new Map<string, number>();
    for (const m of list) c.set(m.week, (c.get(m.week) ?? 0) + 1);
    homeWeek.set(k, [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]);
  }
  for (const list of byWeekComp.values()) {
    const main = mainRound(list);
    for (const m of list) {
      if (m.round.num === null) continue;
      const k = `${m.competitionId}|${m.season}|${m.round.num}`;
      if ((byRound.get(k)?.length ?? 0) >= 3) {
        // 試合数が十分ある節: 本来の週と比べる（週に 2 節ある過密日程でも誤判定しない）
        const home = homeWeek.get(k)!;
        if (m.week !== home) m.shift = m.week < home ? 'pre' : 'post';
      } else if (main !== null && m.round.num !== main) {
        // 日本人所属クラブの試合だけ上がるリーグなど、試合数が少ない節: 週の主な節と比べる
        m.shift = m.round.num > main ? 'pre' : 'post';
      }
    }
  }

  return out.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
}

export function mainRound(list: MatchView[]): number | null {
  const count = new Map<number, number>();
  for (const m of list) if (m.round.num !== null) count.set(m.round.num, (count.get(m.round.num) ?? 0) + 1);
  if (!count.size) return null;
  return [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

export const MATCHES = buildMatches();

export const WEEKS = [...new Set(MATCHES.map((m) => m.week))].sort().reverse();

export interface TabState {
  id: string;
  name: string;
  count: number;
  /** その週の最新動画公開日時（新着判定用） */
  latest: string | null;
}

export function tabsForWeek(week: string): TabState[] {
  return VISIBLE_TABS.map((t) => {
    const ms = MATCHES.filter((m) => m.week === week && m.tab === t.id);
    const latest = ms.map((m) => m.addedAt).sort().pop() ?? null;
    return { id: t.id, name: t.name, count: ms.length, latest };
  });
}

/** 大会タブごとに、ハイライトがある前の週・次の週（週ごと表示の左右の切り替え） */
export function neighborWeeks(tab: string, week: string): { older: string | null; newer: string | null } {
  const ws = WEEKS.filter((w) => MATCHES.some((m) => m.week === w && m.tab === tab));
  return { older: ws.find((w) => w < week) ?? null, newer: [...ws].reverse().find((w) => w > week) ?? null };
}

/** 新着タブ: 全大会の新しいハイライト */
export const NEW_COUNT = 100;
export const LATEST = [...MATCHES].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, NEW_COUNT);

/** 大会タブごとの最新の試合 */
export const LATEST_BY_TAB = new Map<string, MatchView>();
/** 大会タブごとの、最後に試合が載った日時（タブの新着の印） */
export const ADDED_BY_TAB = new Map<string, string>();
for (const m of MATCHES) {
  const cur = LATEST_BY_TAB.get(m.tab);
  if (!cur || m.publishedAt > cur.publishedAt) LATEST_BY_TAB.set(m.tab, m);
  if (m.addedAt > (ADDED_BY_TAB.get(m.tab) ?? '')) ADDED_BY_TAB.set(m.tab, m.addedAt);
}

/** 大会タブごとに、ハイライトがある直近の週 */
export function latestWeekForTab(tab: string, before?: string): string | null {
  return WEEKS.find((w) => (!before || w <= before) && MATCHES.some((m) => m.week === w && m.tab === tab)) ?? null;
}

export interface Section {
  competitionId: string;
  competitionName: string;
  season: string;
  title: string;
  matches: MatchView[];
  shifted: MatchView[];
}

/** 週ページ: タブ → 大会 → 主な節 / 節がずれている試合 */
export function sectionsForWeek(week: string, tab: string): Section[] {
  const ms = MATCHES.filter((m) => m.week === week && m.tab === tab);
  const groups = new Map<string, MatchView[]>();
  for (const m of ms) groups.set(`${m.competitionId}|${m.season}`, [...(groups.get(`${m.competitionId}|${m.season}`) ?? []), m]);
  return [...groups.values()].map((list) => {
    const main = mainRound(list);
    const sorted = [...list].sort((a, b) => a.round.order - b.round.order || a.publishedAt.localeCompare(b.publishedAt));
    const rounds = [...new Set(sorted.filter((m) => !m.shift).map((m) => m.round.label))];
    return {
      competitionId: list[0].competitionId,
      competitionName: list[0].competitionName,
      season: list[0].season,
      title: main !== null ? `第${main}節` : rounds.join('・'),
      matches: sorted.filter((m) => !m.shift),
      shifted: sorted.filter((m) => m.shift),
    };
  });
}

// ---- 節ごと表示 ----

export interface SeasonRef { competitionId: string; competitionName: string; tab: string; season: string; slug: string }

export const seasonSlug = (season: string) => season.replace('/', '-');

/** 節・週に分けず 1 ページで見せるタブ（その他・代表） */
export const ONE_PAGE_TABS = ['other', 'national'];

/** 大会ごとの新着に出す試合数 */
export const LEAGUE_NEW_COUNT = 30;

export const isDomesticCup = (competitionId: string) => !!competitionById(competitionId)?.domesticCup;
export const isConfedTab = (tab: string) => CONFED_TABS.includes(tab);

/** 表示するタブ: 連盟のタブはハイライトがあるものだけ */
export const VISIBLE_TABS = TABS.filter((t) => !isConfedTab(t.id) || MATCHES.some((m) => m.tab === t.id));

/** 連盟のタブの大会（切り替えボタン）。シーズンが同じページがあればそこへ、なければ最新シーズン */
export function confedComps(tab: string, season: string): { id: string; label: string; url: string }[] {
  const ids = [...new Set(SEASONS.filter((s) => s.tab === tab).map((s) => s.competitionId))];
  const order = (id: string) => COMPETITION_ORDER.indexOf(id);
  return ids.sort((a, b) => order(a) - order(b)).map((id) => {
    const s = SEASONS.find((x) => x.competitionId === id && x.season === season) ?? SEASONS.find((x) => x.competitionId === id)!;
    const c = competitionById(id);
    return { id, label: c?.short ?? c?.name ?? id, url: `/a/${id}/${s.slug}/` };
  });
}
/** 切り替えボタンの並び（CL → EL → ECL → スーパーカップ など） */
const COMPETITION_ORDER = ['ucl', 'uel', 'uecl', 'uefasupercup', 'acle', 'acl2', 'clubwc', 'intercontinental'];

/** 大会タブの最初の表示（大会ごとの新着）。リーグのタブはリーグの新着（カップ戦も含む）。なければ最新の試合がある大会 */
export const leagueNewUrl = (tab: string): string | null => {
  if (isConfedTab(tab)) return MATCHES.some((m) => m.tab === tab) ? `/n/${tab}/` : null;
  if (MATCHES.some((m) => m.competitionId === tab)) return `/n/${tab}/`;
  const m = LATEST_BY_TAB.get(tab);
  return m ? `/n/${m.competitionId}/` : null;
};

/** リーグのタブの「カップ戦」ページ（そのタブの国内カップ戦をまとめた 1 ページ）。同じシーズンがなければ最新のシーズン */
export const cupPageUrl = (tab: string, season?: string): string | null => {
  const cups = SEASONS.filter((s) => s.tab === tab && isDomesticCup(s.competitionId));
  const s = cups.find((x) => x.season === season) ?? cups[0];
  return s ? `/a/${s.competitionId}/${s.slug}/` : null;
};

/** 全節ページの行き先: リーグ本体（カップ戦ではない大会）の最新シーズン */
export const leagueAllUrl = (tab: string): string | null => {
  const s = SEASONS.find((x) => x.tab === tab && !isDomesticCup(x.competitionId));
  return s ? `/a/${s.competitionId}/${s.slug}/` : null;
};

/** 1 ページのタブの行き先: 最新の試合がある大会・シーズンのページ */
export const onePageUrl = (tab: string): string | null => {
  // 代表タブは日本代表を最初に表示する（年代別代表の試合が新しくても）
  if (tab === 'national') {
    const j = MATCHES.filter((x) => x.competitionId === 'japan').sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))[0];
    if (j) return `/a/japan/${seasonSlug(j.season)}/`;
  }
  const m = LATEST_BY_TAB.get(tab);
  return m ? `/a/${m.competitionId}/${seasonSlug(m.season)}/` : null;
};

export const SEASONS: SeasonRef[] = (() => {
  const map = new Map<string, SeasonRef>();
  for (const m of MATCHES) {
    const k = `${m.competitionId}|${m.season}`;
    if (!map.has(k)) map.set(k, { competitionId: m.competitionId, competitionName: m.competitionName, tab: m.tab, season: m.season, slug: seasonSlug(m.season) });
  }
  return [...map.values()].sort((a, b) => b.season.localeCompare(a.season));
})();

export function roundsFor(competitionId: string, season: string): { label: string; order: number; matches: MatchView[] }[] {
  const ms = MATCHES.filter((m) => m.competitionId === competitionId && m.season === season);
  const map = new Map<string, { label: string; order: number; matches: MatchView[] }>();
  for (const m of ms) {
    const r = map.get(m.round.label) ?? { label: m.round.label, order: m.round.order, matches: [] };
    r.matches.push(m);
    map.set(m.round.label, r);
  }
  return [...map.values()].sort((a, b) => a.order - b.order);
}

/**
 * 全節表示: シーズンの全試合を時系列に、節ごとのまとまりで並べる。
 * 前倒し・延期の試合は実施した週の位置に「第10節（前倒し）」「第1節（延期分）」として別のまとまりにする。
 */
export function allRoundsFor(competitionId: string, season: string): RoundGroup[] {
  const ms = MATCHES.filter((m) => m.competitionId === competitionId && m.season === season);
  const weeks = [...new Set(ms.map((m) => m.week))].sort();
  const out: RoundGroup[] = [];
  for (const w of weeks) {
    for (const g of roundGroups(ms.filter((m) => m.week === w))) {
      const last = out[out.length - 1];
      if (last && last.label === g.label && last.shift === g.shift) last.matches.push(...g.matches);
      else out.push(g);
    }
  }
  for (const g of out) g.matches.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  return out;
}

export interface RoundGroup { label: string; shift: MatchView['shift']; matches: MatchView[] }

/** 1 週分の試合を節ごとのまとまりに（本来の節 → 前倒し → 延期分 の順。前倒し・延期分は「第10節（前倒し）」のように別のまとまり） */
export function roundGroups(ms: MatchView[]): RoundGroup[] {
  const sorted = [...ms].sort((a, b) => a.round.order - b.round.order || a.publishedAt.localeCompare(b.publishedAt));
  const out: RoundGroup[] = [];
  for (const kind of [null, 'pre', 'post'] as const) {
    for (const m of sorted.filter((x) => x.shift === kind)) {
      const label = m.round.label + (kind === 'pre' ? '（前倒し）' : kind === 'post' ? '（延期分）' : '');
      const g = out.find((x) => x.label === label);
      if (g) g.matches.push(m);
      else out.push({ label, shift: kind, matches: [m] });
    }
  }
  for (const g of out) g.matches.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));
  return out;
}

/** 元の節（前倒し・延期でない）のまとまりに対応する、前倒し・延期分のまとまりと位置 */
export function shiftedLinks(groups: RoundGroup[], g: RoundGroup): { group: RoundGroup; index: number }[] {
  if (g.shift) return [];
  return groups.map((group, index) => ({ group, index })).filter(({ group }) => group.shift && group.label.replace(/（.*）$/, '') === g.label);
}

// ---- 日本人選手一覧 ----

export const PLAYERS_UPDATED = players.updatedAt;

/** 対象リーグ（Wikipedia の国・リーグ区分）に所属する日本人と、動画に登場するクラブの日本人 */
/**
 * 日本人選手一覧のリーグ表示。対象リーグのクラブは順位表のリーグ名（Wikipedia の一覧の区分は
 * 「1部」「その他の1部」のように分かりにくいため）、それ以外は Wikipedia の区分のまま。
 */
function leagueLabel(m: Membership): string {
  const lg = m.clubQid ? leagueOfQid.get(m.clubQid) : undefined;
  if (lg) return competitionById(lg)?.name ?? m.league;
  // 8 リーグ以外: Wikidata の所属リーグ（「プリメーラ・フェデラシオン」など）
  const info = m.clubQid ? clubInfo.clubs[m.clubQid] : undefined;
  if (info?.league) return info.league;
  // Wikipedia の {{仮リンク|記事名|...}} が残っている場合は記事名だけにする
  const league = m.league.replace(/\{\{仮リンク\|([^|}]+)[^}]*\}\}/g, '$1');
  if (/^(その他の)?(男子)?\d部$/.test(league)) return `${m.country} ${league.replace(/その他の|男子/g, '')}`;
  return league;
}

export function currentPlayersByCountry() {
  const videoClubs = new Set(Object.values(teams).map((t) => t.qid).filter(Boolean));
  const TOP = /^プレミアリーグ$|プリメーラ・ディビシオン|ラ・リーガ|男子1部|ブンデスリーガ$|セリエA$|リーグ・アン|エールディヴィジ$|^1部|その他の1部|ウィメンズ・スーパーリーグ|リーガF|女子1部|フラウエン・エールディヴィジ|1部$|スーパーリーグ/;
  // 2 部まで載せる（イングランドのチャンピオンシップ、ドイツ・スペインの 2 部など）
  const SECOND = /2部|チャンピオンシップ|セグンダ・ディビシオン/;
  const tier = (m: Membership) => (TOP.test(m.league) || (m.clubQid && leagueOfQid.has(m.clubQid)) ? 1 : SECOND.test(m.league) ? 2 : 3);
  const cur = players.memberships
    .filter((m) => m.until === null && !isAcademy(m) && (tier(m) <= 2 || (m.clubQid && videoClubs.has(m.clubQid))))
    // 国の中では 1 部のクラブを先に並べる
    .sort((a, b) => tier(a) - tier(b));
  const byCountry = new Map<string, Map<string, Membership[]>>();
  for (const m of cur) {
    const c = byCountry.get(m.country) ?? new Map<string, Membership[]>();
    // 男子と女子で同じ表示名のクラブがあるため、記事名でまとめる
    c.set(m.clubTitle, [...(c.get(m.clubTitle) ?? []), m]);
    byCountry.set(m.country, c);
  }
  const ORDER = ['イングランド', 'スペイン', 'ドイツ', 'イタリア', 'フランス', 'オランダ', 'ベルギー', 'ポルトガル', 'スコットランド', 'モナコ'];
  return [...byCountry]
    .sort(([a], [b]) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99))
    .map(([country, clubs]) => ({
      country,
      clubs: [...clubs].map(([, ms]) => ({
        slug: ms[0].clubQid && TEAM_PAGES.has(ms[0].clubQid) ? ms[0].clubQid : null,
        club: ms[0].clubName + (/女子|ウィメン|フラウエン|リーガF|プルミエール/.test(ms[0].league) && !/女子|ウィメン|WFC|LFC/.test(ms[0].clubName) ? '（女子）' : ''),
        league: leagueLabel(ms[0]),
        // ロゴ: 順位表・手動指定のロゴ（crestByQid）→ 動画に出たチームのロゴ
        logo: (ms[0].clubQid && crestByQid.get(ms[0].clubQid)) || Object.values(teams).find((t) => t.qid === ms[0].clubQid)?.logo || null,
        players: ms.map((m) => m.player),
      })),
    }));
}

export const CHANNEL_LIST = CHANNELS;

// ---- 順位表 ----

import standingsJson from '../../data/standings.json';
import type { StandingRow, StandingsFile } from './types';

const standings = standingsJson as StandingsFile;

/** 「マンチェスター・シティFC」→「マンチェスター・シティ」（「FC東京」などはそのまま） */
export const shortClubName = (n: string) => {
  const s = n.replace(/\s*(FC|AFC|CF|SC|BC|CFC|SSC|ACF|LOSC)$/, '').trim();
  return s.length >= 2 ? s : n;
};

/** トップチーム所属の日本人（ユース・下部組織と「その他」区分は除く） */
const currentPlayersOf = (qid: string | null | undefined) =>
  qid
    ? (membershipsByQid.get(qid) ?? [])
        .filter((m) => activeAt(m, new Date().toISOString()) && !isAcademy(m))
        .map((m) => m.player)
    : [];

export interface StandingView extends StandingRow { slug: string; display: string; players: string[] }

export function standingsFor(league: string): { season: string; updated: string | null; source: string; rows: StandingView[] } | null {
  const l = standings.leagues[league];
  if (!l) return null;
  return {
    ...l,
    rows: l.rows.map((r) => ({
      ...r,
      slug: r.qid ?? `x-${shortHash(r.title)}`,
      logo: (r.qid && crestByQid.get(r.qid)) || r.logo,
      display: shortClubName(r.name),
      players: league === 'j1' ? [] : currentPlayersOf(r.qid),
    })),
  };
}

export const STANDINGS_TABS = Object.keys(standings.leagues);

// ---- チームページ ----

/** 8 リーグの国 */
const LEAGUE_COUNTRY: Record<string, string> = {
  premier: 'イングランド', laliga: 'スペイン', bundesliga: 'ドイツ', seriea: 'イタリア',
  ligue1: 'フランス', eredivisie: 'オランダ', belgium: 'ベルギー', j1: '日本',
};
const clubInfo = clubInfoJson as ClubInfoFile;

export interface TeamPage {
  slug: string;
  /** 国と所属リーグ（8 リーグは順位表、それ以外は Wikidata） */
  country: string | null;
  leagueName: string | null;
  name: string;
  logo: string | null;
  flag: boolean;
  qid: string | null;
  matches: MatchView[];
  players: string[];
  standing: { league: string; leagueName: string; row: StandingView } | null;
}

export const TEAM_PAGES: Map<string, TeamPage> = (() => {
  const map = new Map<string, TeamPage>();
  for (const m of MATCHES) {
    for (const t of [m.home, m.away]) {
      const p = map.get(t.slug) ?? { slug: t.slug, name: t.name, logo: t.logo, flag: t.flag, qid: t.slug.startsWith('Q') ? t.slug : null, country: null, leagueName: null, matches: [], players: [], standing: null };
      p.matches.push(m);
      map.set(t.slug, p);
    }
  }
  for (const league of STANDINGS_TABS) {
    const s = standingsFor(league)!;
    const leagueName = competitionById(league)?.name ?? league;
    for (const row of s.rows) {
      const p = map.get(row.slug) ?? { slug: row.slug, name: row.display, logo: row.logo, flag: false, qid: row.qid, country: null, leagueName: null, matches: [], players: [], standing: null };
      p.logo ??= row.logo;
      p.standing = { league, leagueName, row };
      map.set(row.slug, p);
    }
  }
  // 日本人選手の所属クラブは、ハイライトがなくてもページを作る（日本人選手一覧から移動できるように）
  for (const m of players.memberships) {
    if (!m.clubQid || m.until !== null || map.has(m.clubQid) || WOMEN_LEAGUE.test(m.league)) continue;
    const logo = crestByQid.get(m.clubQid) || Object.values(teams).find((t) => t.qid === m.clubQid)?.logo || null;
    map.set(m.clubQid, { slug: m.clubQid, name: m.clubName, logo, flag: false, qid: m.clubQid, country: null, leagueName: null, matches: [], players: [], standing: null });
  }
  const countryOfClub = new Map(players.memberships.filter((m) => m.clubQid).map((m) => [m.clubQid!, m.country]));
  for (const p of map.values()) {
    if (p.standing) {
      p.country = LEAGUE_COUNTRY[p.standing.league] ?? null;
      p.leagueName = p.standing.leagueName;
    } else if (p.qid) {
      const info = clubInfo.clubs[p.qid];
      p.country = info?.country ?? countryOfClub.get(p.qid) ?? null;
      p.leagueName = info?.league ?? null;
    }
    p.matches.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    p.players = p.standing?.league === 'j1' ? [] : currentPlayersOf(p.qid);
  }
  return map;
})();
