/**
 * 定期実行（GitHub Actions から 1 時間ごと）の入口。
 *  - 動画: 毎回
 *  - 日本人選手の所属: 移籍期間中（6/1〜9/5, 1/1〜2/5）は毎日、それ以外は週 1 回（月曜）
 *  - チーム（ロゴ・国旗）: 新しいチーム名が出たときだけ問い合わせ
 *  - 順位表: 毎回（6 リーグは football-data.org、ベルギー・J1 は Wikipedia）
 *  - CL 出場クラブのロゴ: 週 1 回（football-data.org）
 * 失敗した処理があれば最後に終了コード 1 で終わる（GitHub からメール通知が届く）。
 */
import { collectVideos } from './collect-videos';
import { updatePlayers } from './update-players';
import { resolveTeams } from './resolve-teams';
import { updateStandings } from './update-standings';
import { FD_KEY, updateClCrests } from './football-data';
import { readJson, writeJson } from './util';

interface Meta { playersCheckedAt?: string; clCrestsAt?: string }

function inTransferWindow(d: Date): boolean {
  const md = (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
  return (md >= 601 && md <= 905) || (md >= 101 && md <= 205);
}

function playersDue(meta: Meta, now: Date): boolean {
  if (process.env.FORCE_PLAYERS === '1') return true;
  const last = meta.playersCheckedAt ? new Date(meta.playersCheckedAt) : null;
  if (!last) return true;
  const hours = (now.getTime() - last.getTime()) / 3600e3;
  if (inTransferWindow(now)) return hours >= 23;
  return hours >= 24 * 6.5;
}

async function main() {
  const now = new Date();
  const meta = readJson<Meta>('meta.json', {});
  const errors: string[] = [];

  try {
    const v = await collectVideos();
    console.log(`[update] 動画: 新規 ${v.added} 件`);
  } catch (e) { errors.push(`動画収集: ${(e as Error).message}`); }

  if (playersDue(meta, now)) {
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
