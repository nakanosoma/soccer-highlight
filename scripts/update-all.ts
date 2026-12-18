/**
 * 定期実行の入口（cron-job.org が GitHub Actions を起動。日本時間 0・6〜10・14・19・23 時の 17 分）。
 *  - 動画: 毎回
 *  - 日本人選手の所属: 移籍期間中（6/1〜9/5, 1/1〜2/5）は毎日、それ以外は週 1 回（月曜）
 *  - チーム（ロゴ・国旗）: 新しいチーム名が出たときだけ問い合わせ
 *  - クラブの国・所属リーグ: 新しいクラブはすぐ、それ以外は 30 日ごと（Wikidata）
 *  - 順位表: 毎回（6 リーグは football-data.org、ベルギー・J1 は Wikipedia）
 *  - CL 出場クラブのロゴ: 週 1 回（football-data.org）
 * 失敗した処理があれば最後に終了コード 1 で終わる（GitHub からメール通知が届く）。
 */
import { collectVideos } from './collect-videos';
import { updatePlayers } from './update-players';
import { resolveTeams } from './resolve-teams';
import { updateStandings } from './update-standings';
import { updateClubInfo } from './update-club-info';
import { FD_KEY, updateClCrests } from './football-data';
import { readJson, writeJson } from './util';

interface Meta { playersCheckedAt?: string; clCrestsAt?: string }

async function main() {
  const now = new Date();
  const meta = readJson<Meta>('meta.json', {});
  const errors: string[] = [];

  try {
    const v = await collectVideos();
    console.log(`[update] 動画: 新規 ${v.added} 件`);
  } catch (e) { errors.push(`動画収集: ${(e as Error).message}`); }

  // 日本人選手の所属: 毎回確認（Wikipedia 1 記事の取得のみで軽い）。移籍の日時を 1 時間単位で記録する
  {
    try {
      const p = await updatePlayers();
      console.log(`[update] 日本人選手: ${p.changed ? '更新あり' : '変更なし'}`);
      p.transfers.forEach((t) => console.log('  ' + t));
      meta.playersCheckedAt = now.toISOString();
    } catch (e) { errors.push(`日本人選手: ${(e as Error).message}`); }
  }

  // CL 出場クラブのロゴ（football-data.org、週 1 回）
  if (FD_KEY && (!meta.clCrestsAt || now.getTime() - Date.parse(meta.clCrestsAt) > 6.5 * 86400e3)) {
    try { await updateClCrests(); meta.clCrestsAt = now.toISOString(); }
    catch (e) { errors.push(`CL ロゴ: ${(e as Error).message}`); }
  }

  try {
    const t = await resolveTeams();
    if (t.unresolved.length) console.log(`[update] 未解決のチーム名（data/team-aliases.json に追加すると改善）: ${t.unresolved.join(', ')}`);
  } catch (e) { errors.push(`チーム解決: ${(e as Error).message}`); }

  // クラブの国・所属リーグ（新しいクラブはすぐ、それ以外は 30 日ごと）
  try {
    const c = await updateClubInfo();
    if (c.updated) console.log(`[update] クラブの国・リーグ: ${c.updated} クラブを確認`);
  } catch (e) { errors.push(`クラブの国・リーグ: ${(e as Error).message}`); }

  try {
    const s = await updateStandings();
    s.errors.forEach((e) => errors.push(`順位表: ${e}`));
  } catch (e) { errors.push(`順位表: ${(e as Error).message}`); }

  writeJson('meta.json', meta);
  if (errors.length) {
    console.error('[update] 失敗した処理があります:\n' + errors.map((e) => '  - ' + e).join('\n'));
    process.exit(1);
  }
}

main();
