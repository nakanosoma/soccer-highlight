/**
 * 3 チャンネルの動画を収集し data/videos.json に保存する。
 * - YOUTUBE_API_KEY があれば YouTube Data API（アップロード一覧を遡れる）
 * - なければ RSS（直近 15 本のみ）
 * 試合ハイライトの候補（タイトルに「ハイライト」を含むもの）だけを保存する。
 * 解析はサイトのビルド時に毎回行うため、解析ルールを直せば過去分にも反映される。
 */
import { CHANNELS, type ChannelConfig } from '../src/lib/config';
import type { RawVideo, VideosFile } from '../src/lib/types';
import { fetchJson, fetchText, readJson, writeJson } from './util';

const API = 'https://www.googleapis.com/youtube/v3';
const KEY = process.env.YOUTUBE_API_KEY?.trim();
/** API モードで遡る最大ページ数（1 ページ 50 本）。BACKFILL=1 で取り込み開始日まで */
const MAX_PAGES = process.env.BACKFILL === '1' ? Infinity : Number(process.env.MAX_PAGES ?? 4);

/** これより前に公開された動画は取り込まない（2026/27 シーズンから運用開始） */
const SINCE = process.env.COLLECT_SINCE ?? '2026-07-31T15:00:00Z'; // 2026-08-01 00:00 JST

const isCandidate = (title: string) => /ハイライト/.test(title);

function decodeXml(s: string) {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

async function fromRss(ch: ChannelConfig): Promise<RawVideo[]> {
  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${ch.channelId}`);
  const out: RawVideo[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const id = e.match(/<yt:videoId>(.*?)<\/yt:videoId>/)?.[1];
    const title = decodeXml(e.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '');
    const publishedAt = e.match(/<published>(.*?)<\/published>/)?.[1];
    const description = decodeXml(e.match(/<media:description>([\s\S]*?)<\/media:description>/)?.[1] ?? '');
    if (!id || !publishedAt) continue;
    out.push({ id, channel: ch.id, title, publishedAt: new Date(publishedAt).toISOString(), description: description.slice(0, 600) });
  }
  return out;
}

interface PlaylistItems {
  nextPageToken?: string;
  items: { snippet: { title: string; description: string; resourceId: { videoId: string } }; contentDetails: { videoPublishedAt?: string } }[];
}

async function fromApi(ch: ChannelConfig, known: Set<string>): Promise<RawVideo[]> {
  const playlistId = 'UU' + ch.channelId.slice(2);
  const out: RawVideo[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${API}/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=${playlistId}&key=${KEY}` + (pageToken ? `&pageToken=${pageToken}` : '');
    const res = await fetchJson<PlaylistItems>(url);
    let allKnown = true;
    let allOld = res.items.length > 0;
    for (const it of res.items) {
      const id = it.snippet.resourceId.videoId;
      if (!known.has(id)) allKnown = false;
      const publishedAt = it.contentDetails.videoPublishedAt;
      if (publishedAt && publishedAt >= SINCE) allOld = false;
      if (!publishedAt || publishedAt < SINCE || !isCandidate(it.snippet.title)) continue;
      out.push({ id, channel: ch.id, title: it.snippet.title, publishedAt, description: it.snippet.description.slice(0, 600) });
    }
    pageToken = res.nextPageToken;
    // 通常運用: 既知の動画だけのページに到達したら打ち切り
    // 取り込み開始日より前の動画だけのページに到達したら打ち切り（一覧は新しい順）
    if (!pageToken || allOld || (allKnown && process.env.BACKFILL !== '1')) break;
  }
  // 埋め込み可否
  const ids = out.filter((v) => !known.has(v.id)).map((v) => v.id);
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const res = await fetchJson<{ items: { id: string; status: { embeddable: boolean } }[] }>(
      `${API}/videos?part=status&id=${chunk.join(',')}&key=${KEY}`,
    );
    const map = new Map(res.items.map((x) => [x.id, x.status.embeddable]));
    for (const v of out) if (map.has(v.id)) v.embeddable = map.get(v.id);
  }
  return out;
}

export async function collectVideos(): Promise<{ added: number; changed: boolean }> {
  const file = readJson<VideosFile>('videos.json', { updatedAt: '', videos: [] });
  const byId = new Map(file.videos.map((v) => [v.id, v]));
  const known = new Set(byId.keys());
  let added = 0;
  for (const ch of CHANNELS) {
    const list = KEY ? await fromApi(ch, known) : await fromRss(ch);
    let n = 0;
    for (const v of list) {
      if (!isCandidate(v.title)) continue;
      const prev = byId.get(v.id);
      if (!prev) { added++; n++; }
      // タイトル変更にも追従（埋め込み情報は保持）
      byId.set(v.id, { ...prev, ...v, embeddable: v.embeddable ?? prev?.embeddable });
    }
    console.log(`[videos] ${ch.name}: ${list.length} 件取得 / 新規 ${n} 件 (${KEY ? 'API' : 'RSS'})`);
  }
  const videos = [...byId.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
  const changed = writeJson('videos.json', { updatedAt: added ? new Date().toISOString() : file.updatedAt, videos });
  return { added, changed };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  collectVideos().then((r) => console.log(`[videos] 新規 ${r.added} 件`)).catch((e) => { console.error(e); process.exit(1); });
}
