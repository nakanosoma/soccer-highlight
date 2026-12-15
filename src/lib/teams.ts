import aliasesJson from '../../data/team-aliases.json';
import { stripEmoji } from './parse';

const aliases = aliasesJson as Record<string, string>;

/** 表記ゆれをそろえたチーム名 */
export function canonicalTeamName(raw: string): string {
  const n = stripEmoji(raw).replace(/＝/g, '=').replace(/\s+/g, ' ').trim();
  return aliases[n] ?? aliases[n.replace(/=/g, '＝')] ?? n.replace(/=/g, '＝');
}

/** チーム解決キャッシュのキー（女子は "W:" を付けて男子と区別） */
export const teamKey = (name: string, women = false) => (women ? 'W:' : '') + canonicalTeamName(name);

export function teamInitials(name: string): string {
  const s = name.replace(/^(FC|AC|AS|SS|SL|RB|1\.FSV|TSG\d*|VfL|VfB|KRC|KVC|LOSC|AFC|SC|CF|CD|UD|RC|OGC)\s*/i, '').replace(/[・=＝\s]/g, '');
  return s.slice(0, 2);
}

/** 「U-17日本代表」「なでしこジャパン」→「日本」 */
export function countryName(team: string): string {
  if (/なでしこ|サムライブルー/.test(team)) return '日本';
  return stripEmoji(team).replace(/^U-?\d{2}\s*/, '').replace(/(女子)?(代表)?$/, '').trim();
}

/** URL 用の短いハッシュ */
export function shortHash(s: string): string {
  let h = 5381;
  for (const ch of s) h = ((h << 5) + h + ch.codePointAt(0)!) >>> 0;
  return h.toString(36);
}
