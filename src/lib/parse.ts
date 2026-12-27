import {
  COMPETITIONS,
  EXCLUDED_COMPETITIONS,
  EXCLUDED_VIDEO,
  type CompetitionConfig, OTHER_NATIONAL, competitionById } from './config';
import type { AppearanceKind, HighlightKind, ParsedRound, ParsedVideo, RawVideo } from './types';

/** 全角英数・記号の揺れをそろえる */
export function normalizeText(s: string): string {
  return s
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/　/g, ' ')
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 絵文字・国旗などを除去 */
export function stripEmoji(s: string): string {
  return s
    .replace(/[\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2B00}-\u{2BFF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SEGMENT_SPLIT = /[【】｜|／]/;
const MATCH_SEP = /\s+(?:v|vs|VS|Vs)\s+|\s*×\s*/;

function cleanTeam(s: string, side: 'home' | 'away'): string {
  let t = s.trim();
  if (side === 'home') {
    // 「CL2026-27 リーグフェーズ MD5  アーセナル」→「アーセナル」
    if (/\d{4}|MD\s?\d|第\d+節|フェーズ/.test(t)) {
      const parts = t.split(/\s+/);
      t = parts[parts.length - 1] ?? t;
    }
  } else {
    // 後ろに大会名などが続く場合は最初の空白（2つ以上）で切る
    t = t.split(/\s{2,}/)[0] ?? t;
  }
  return t.replace(/^[「『]|[」』]$/g, '').trim();
}

function findMatchup(segments: string[]): { index: number; home: string; away: string } | null {
  const found: { index: number; home: string; away: string }[] = [];
  for (let i = 0; i < segments.length; i++) {
    const m = segments[i].split(MATCH_SEP);
    if (m.length !== 2) continue;
    const home = cleanTeam(m[0], 'home');
    const away = cleanTeam(m[1], 'away');
    if (!home || !away) continue;
    if (home.length > 24 || away.length > 24) continue;
    if (/ハイライト/.test(home) || /ハイライト/.test(away)) continue;
    // 見出しの「田中碧 vs 前田大然 日本人対決が実現」のような文は対戦カードではない
    if (/[がをにで]|対決|実現|出場|ゴール|[！!]/.test(home + away)) continue;
    found.push({ index: i, home, away });
  }
  // 複数あれば「ハイライト」の直前にあるものを優先
  return found.find((f) => /ハイライト/.test(segments[f.index + 1] ?? '')) ?? found[0] ?? null;
}

export function parseKind(title: string): HighlightKind {
  if (/ピッチレベル/.test(title)) return 'pitch';
  if (/ロングハイライト|フルハイライト|長尺/.test(title)) return 'long';
  if (/ショートハイライト|\d+分ハイライト/.test(title)) return 'short';
  return 'normal';
}

const KO_ROUNDS: [RegExp, string, number][] = [
  [/3位決定戦/, '3位決定戦', 1035],
  [/準々決勝/, '準々決勝', 1020],
  [/準決勝/, '準決勝', 1030],
  [/決勝/, '決勝', 1040],
  [/ラウンド16|ベスト16|R16/, 'ラウンド16', 1010],
  [/ラウンド32|ベスト32/, 'ラウンド32', 1005],
  [/ラウンド64|ベスト64/, 'ラウンド64', 1003],
  [/ラウンド128/, 'ラウンド128', 1002],
  [/プレーオフ/, 'プレーオフ', 1000],
  [/グループ\s*([A-Z])/, 'グループ$1', 500],
];

export function parseRound(text: string): ParsedRound {
  const t = normalizeText(text);
  let leg = '';
  const legM = t.match(/(1st|2nd)\s?leg|第([12])戦|(ファースト|セカンド)レグ/i);
  if (legM) {
    const n = legM[1] ? (legM[1].toLowerCase() === '1st' ? 1 : 2) : legM[2] ? Number(legM[2]) : legM[3] === 'ファースト' ? 1 : 2;
    leg = ` 第${n}戦`;
  }
  const sec = t.match(/第\s?(\d+)\s?節/);
  if (sec) {
    const n = Number(sec[1]);
    return { label: `第${n}節`, num: n, order: n };
  }
  const md = t.match(/MD\s?(\d+)/i);
  if (md) {
    const n = Number(md[1]);
    return { label: `第${n}節`, num: n, order: n };
  }
  // カップ戦の「3回戦」など
  const kai = t.match(/(\d+)\s?回戦/);
  if (kai) {
    const n = Number(kai[1]);
    return { label: `${n}回戦${leg}`, num: null, order: 900 + n + (leg.includes('2') ? 0.5 : 0) };
  }
  for (const [re, label, order] of KO_ROUNDS) {
    const m = t.match(re);
    if (m) {
      const l = label.replace('$1', m[1] ?? '');
      return { label: l + leg, num: null, order: order + (leg.includes('2') ? 0.5 : 0) };
    }
  }
  return { label: 'その他', num: null, order: 9999 };
}

export function seasonFromDate(iso: string): string {
  const d = new Date(iso);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  const start = m >= 7 ? y : y - 1;
  return `${start}/${String((start + 1) % 100).padStart(2, '0')}`;
}

export function parseSeason(text: string, comp: CompetitionConfig, publishedAt: string): string {
  // 国内カップ戦はクラブのシーズン中に行うので公開日で決める（「2025-26」のようなタイトルの書き間違いがあるため）
  if (comp.domesticCup) return seasonFromDate(publishedAt);
  const t = normalizeText(text);
  const m = t.match(/(20\d{2})\s?[\/\-–]\s?(\d{2})(?!\d)/);
  if (m) return `${m[1]}/${m[2]}`;
  // プレシーズンマッチ・スーパーカップはクラブのシーズン（2026/27）の始まりの試合なので、年だけの表記でもシーズンで数える
  // 国内カップ戦も「26/27」のような表記が多く、クラブのシーズンで数える
  if (comp.type === 'cup' && comp.id !== 'preseason' && comp.id !== 'supercup' && !comp.domesticCup) {
    const y = t.match(/(20\d{2})/);
    if (y) return y[1];
    return String(new Date(publishedAt).getUTCFullYear());
  }
  return seasonFromDate(publishedAt);
}

export function parseScore(description: string): string | null {
  const m = description.match(/🆚\s*(.+?)\s+(\d+)\s*[-－–]\s*(\d+)\s+(.+)/);
  if (!m) return null;
  return `${m[2]}-${m[3]}`;
}

export function detectCompetition(text: string): CompetitionConfig | null {
  for (const c of COMPETITIONS) if (c.pattern.test(text)) return c;
  return null;
}

/**
 * 動画タイトルを解析する。試合ハイライトでなければ null。
 * 大会が判定できない場合は「その他」大会として扱う（取りこぼし防止）。
 */
export function parseVideo(video: RawVideo): ParsedVideo | null {
  let title = normalizeText(video.title);
  if (!/ハイライト/.test(title)) return null;
  if (EXCLUDED_VIDEO.test(title)) return null;

  const matchupOf = (t: string) => findMatchup(t.split(SEGMENT_SPLIT).map((s) => s.trim()).filter(Boolean));
  let mu = matchupOf(title);
  if (!mu) {
    // 「…が豪快弾！ヴァランシエンヌ×リール｜ハイライト」のように、見出しと対戦カードの間の区切りが抜けている場合
    title = title.replace(/([！!])\s*([^！!【】｜|]+(?:×|\s(?:v|vs)\s)[^！!【】｜|]+)(?=[｜|]\s*(?:ショート)?ハイライト)/i, '$1｜$2');
    mu = matchupOf(title);
  }
  if (!mu) return null;

  // 見出し: 先頭の【】内で、対戦カードとハイライト種別以外のもの
  let headline = '';
  const bracket = title.match(/^【([^】]+)】/);
  if (bracket) {
    const inner = bracket[1].split(/｜|\s*\|\s*/).map((s) => s.trim());
    headline = stripEmoji(
      // 「田中碧 vs 前田大然 日本人対決が実現」のような見出しは残し、対戦カードだけを除く
      inner.filter((s) => !findMatchup([s]) && !/ハイライト$|INT付き$/.test(s)).join('｜'),
    );
  }

  const compText = headline ? title.replace(headline, '') : title;
  const compTextNoEmoji = stripEmoji(compText);
  if (EXCLUDED_COMPETITIONS.test(compTextNoEmoji)) return null;

  const home = stripEmoji(mu.home);
  const away = stripEmoji(mu.away);
  const japanPlays = [home, away].some((t) => /^日本(代表)?$/.test(t));

  // 日本が出ていない A 代表の試合（ネーションズリーグ・他国の親善試合など）は対象外
  if (!japanPlays && OTHER_NATIONAL.test(compTextNoEmoji)) return null;

  let comp =
    detectCompetition(compTextNoEmoji) ??
    ({ id: 'other', name: 'その他', tab: 'other', pattern: /$^/, type: 'cup' } as CompetitionConfig);
  // 女子の大会は対象外（女子の判定は男子の大会より先に行うため、ここで除外する）
  if (comp.women) return null;
  // 日本の親善試合（大会名が冠スポンサー名のみの場合など）
  if ((comp.id === 'other' || comp.id === 'preseason') && japanPlays) comp = competitionById('japan')!;

  return {
    video,
    competitionId: comp.id,
    season: parseSeason(compTextNoEmoji, comp, video.publishedAt),
    round: parseRound(compTextNoEmoji),
    home,
    away,
    kind: parseKind(title),
    headline,
    score: parseScore(video.description),
  };
}

// ---- 見出しからの出場情報 ----

const KIND_RE = /が(?:揃って|そろって|ともに|共に)?(フル出場|先発出場|スタメン出場|スタメン|先発|途中出場|途中から出場|出場)/g;
const NAME_RE = /^[一-龥々ぁ-んァ-ヶーa-zA-Zｦ-ﾟ・＝=]{2,12}$/;
const NOT_A_NAME = /選手|日本人|代表|チーム|両者|ふたり|2人|3人|コンビ|エース|主将|キャプテン|守護神/;

function toAppearance(k: string): AppearanceKind {
  if (k === 'フル出場') return 'フル出場';
  if (/先発|スタメン/.test(k)) return '先発';
  if (/途中/.test(k)) return '途中出場';
  return '出場';
}

/**
 * 見出しから日本人選手の出場情報を抽出する。
 * - 「Xが先発出場」等は出場区分つき
 * - 既知の選手名が見出しにあるが区分がない場合（例: ゴールの記述）は「出場」
 */
export function extractAppearances(
  headline: string,
  knownNames: string[],
): { name: string; appearance: AppearanceKind }[] {
  const out = new Map<string, AppearanceKind>();
  const h = stripEmoji(headline);
  for (const clause of h.split(/[！!。？?｜]/)) {
    let prev = 0;
    for (const m of clause.matchAll(KIND_RE)) {
      const chunk = clause.slice(prev, m.index).replace(/^[、,\s]+/, '');
      prev = m.index! + m[0].length;
      for (const raw of chunk.split(/[、,]/)) {
        const name = raw.trim();
        if (!NAME_RE.test(name) || NOT_A_NAME.test(name)) continue;
        if (!out.has(name)) out.set(name, toAppearance(m[1]));
      }
    }
  }
  for (const n of knownNames) {
    if (n.length >= 2 && h.includes(n) && !out.has(n)) out.set(n, '出場');
  }
  return [...out].map(([name, appearance]) => ({ name, appearance }));
}
