/**
 * 動画データの保存場所: data/videos/<シーズン>.json（例: 2026-27.json）。
 * 1 ファイルが大きくなりすぎないよう、公開日時のシーズン（7 月始まり）ごとに分けて保存する。
 * サイトのビルド時と更新スクリプトの両方から使う（Node の fs で読み書き）。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seasonFromDate } from './parse';
import type { RawVideo, VideosFile } from './types';

const DIR = join(process.cwd(), 'data', 'videos');

/** 公開日時 → 保存ファイル名（2026-27.json） */
export const videoFileOf = (publishedAt: string) => `${seasonFromDate(publishedAt).replace('/', '-')}.json`;

/** 全シーズンの動画をまとめて読む。updatedAt は各ファイルの最新 */
export function loadVideos(): VideosFile {
  if (!existsSync(DIR)) return { updatedAt: '', videos: [] };
  const files = readdirSync(DIR).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort();
  let updatedAt = '';
  const videos: RawVideo[] = [];
  for (const f of files) {
    const v = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as VideosFile;
    if (v.updatedAt > updatedAt) updatedAt = v.updatedAt;
    videos.push(...v.videos);
  }
  videos.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
  return { updatedAt, videos };
}

/**
 * シーズンごとのファイルに分けて書く。内容が変わったファイルだけ書き込む。
 * updatedAt は新しい動画が入ったファイルだけ更新する（addedIds）。
 */
export function saveVideos(videos: RawVideo[], addedIds: Set<string>, now: string): boolean {
  mkdirSync(DIR, { recursive: true });
  const bySeason = new Map<string, RawVideo[]>();
  for (const v of videos) {
    const f = videoFileOf(v.publishedAt);
    bySeason.set(f, [...(bySeason.get(f) ?? []), v]);
  }
  let changed = false;
  for (const [f, list] of bySeason) {
    const p = join(DIR, f);
    const prev = existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as VideosFile) : null;
    const sorted = list.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
    const updatedAt = sorted.some((v) => addedIds.has(v.id)) ? now : prev?.updatedAt ?? now;
    const next = JSON.stringify({ updatedAt, videos: sorted }, null, 1) + '\n';
    if (prev && readFileSync(p, 'utf8') === next) continue;
    writeFileSync(p, next);
    changed = true;
  }
  return changed;
}
