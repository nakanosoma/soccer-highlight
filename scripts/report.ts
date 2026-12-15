/** 解析結果の確認用: 試合として扱った動画と、除外した「ハイライト」動画を一覧表示する */
import { parseVideo } from '../src/lib/parse';
import type { VideosFile } from '../src/lib/types';
import { readJson } from './util';

const videos = readJson<VideosFile>('videos.json', { updatedAt: '', videos: [] }).videos;
const ok: string[] = [];
const skipped: string[] = [];
for (const v of videos) {
  const p = parseVideo(v);
  if (p) ok.push(`${v.channel.padEnd(5)} ${p.competitionId.padEnd(10)} ${p.season} ${p.round.label.padEnd(6)} ${p.home} vs ${p.away}${p.kind !== 'normal' ? ` [${p.kind}]` : ''}${p.headline ? ` 見出し:${p.headline}` : ''}`);
  else skipped.push(`${v.channel.padEnd(5)} ${v.title}`);
}
console.log(`■ 試合ハイライト ${ok.length} 件\n` + ok.join('\n'));
console.log(`\n■ 除外 ${skipped.length} 件\n` + skipped.join('\n'));
