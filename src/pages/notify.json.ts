// 通知に使う「最近サイトに載った試合」の一覧。api/push-send.js が読む。
// 同じデータからはいつ作っても同じ内容になるよう、今の時刻ではなくデータの最新日時を基準にする
import { MATCHES } from '../lib/build';

const DAY = 86400e3;

export function GET() {
  const latest = MATCHES.reduce((a, m) => (m.addedAt > a ? m.addedAt : a), '');
  const matches = MATCHES
    // 過去の動画をまとめて取り込んだときに鳴らないよう、公開から 2 日以内に載った試合だけ
    .filter((m) => Date.parse(m.addedAt) > Date.parse(latest) - 3 * DAY && Date.parse(m.addedAt) - Date.parse(m.publishedAt) < 2 * DAY)
    .map((m) => ({
      home: m.home.name, away: m.away.name, hs: m.home.slug, as: m.away.slug,
      jp: m.jp.length > 0 || m.home.isJapan || m.away.isJapan,
      comp: m.competitionName, at: m.addedAt, pub: m.publishedAt,
    }))
    .sort((a, b) => b.at.localeCompare(a.at) || b.pub.localeCompare(a.pub) || a.home.localeCompare(b.home));
  return new Response(JSON.stringify({ latest, matches }), { headers: { 'Content-Type': 'application/json' } });
}
