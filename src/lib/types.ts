// ---- 保存データ（data/*.json） ----

/** YouTube から取得した動画（ハイライト候補のみ保存） */
export interface RawVideo {
  id: string;
  channel: ChannelId;
  title: string;
  /** ISO8601 (UTC) */
  publishedAt: string;
  /** 説明文の先頭（スコア抽出用） */
  description: string;
  /** API で取得できた場合のみ。false なら埋め込み不可 */
  embeddable?: boolean;
  /** YouTube から最後に取得した日時（ISO8601）。規約により 30 日以内に取り直す */
  fetchedAt?: string;
  /** このサイトに初めて取り込んだ日時（ISO8601）。新着の印（NEW）の判定に使う。古いデータにはない（公開日時で代用） */
  addedAt?: string;
}

export interface VideosFile {
  updatedAt: string;
  videos: RawVideo[];
}

export type ChannelId = 'unext' | 'dazn' | 'wowow';

/** チーム解決結果のキャッシュ（data/teams.json） */
export interface TeamEntry {
  /** Wikidata の Q-ID。見つからない場合 null */
  qid: string | null;
  /** 日本語の正式名（Wikidata ラベル） */
  label: string;
  /** 英語名 */
  en?: string;
  /** ロゴ画像 URL */
  logo?: string | null;
  /** 解決を最後に試みた日時 */
  checkedAt: string;
}

export interface TeamsFile {
  /** キー: 動画タイトル上のチーム名（女子は "W:" 接頭辞） */
  names: Record<string, TeamEntry>;
}

/** 日本人選手の所属履歴（data/players.json） */
export interface Membership {
  player: string;
  /** Wikipedia 記事名 */
  playerTitle: string;
  /** 所属クラブの Wikipedia 記事名 */
  clubTitle: string;
  /** 所属クラブの表示名 */
  clubName: string;
  clubQid: string | null;
  /** Wikipedia 上の国（節見出し） */
  country: string;
  /** Wikipedia 上のリーグ区分（例: プレミアリーグ / 2部） */
  league: string;
  /** 所属開始を検知した日時（ISO、UTC）。初回取得分は null（追跡開始日から有効） */
  since: string | null;
  /** 所属終了を検知した日時。現在所属なら null */
  until: string | null;
}

export interface PlayersFile {
  updatedAt: string;
  trackingStart: string;
  memberships: Membership[];
}

// ---- 解析結果 ----

export interface ParsedRound {
  /** 表示名（第15節 / リーグフェーズ 第6節 / ラウンド16 など） */
  label: string;
  /** 節番号（リーグ戦・リーグフェーズのみ） */
  num: number | null;
  /** 並び順 */
  order: number;
}

/** pitch: ピッチレベルハイライト（他の種類がない場合のみ使う） */
export type HighlightKind = 'long' | 'normal' | 'short' | 'pitch';

export interface ParsedVideo {
  video: RawVideo;
  competitionId: string;
  season: string;
  round: ParsedRound;
  home: string;
  away: string;
  kind: HighlightKind;
  /** タイトル内の見出し（ネタバレを含みうる） */
  headline: string;
  score: string | null;
}

export type AppearanceKind = 'フル出場' | '先発' | '途中出場' | '出場';

/** 試合に関係する日本人選手（所属チームの側） */
export interface JpPlayer {
  name: string;
  /** どちらのチームか。判定できない場合 null */
  team: 'home' | 'away' | null;
}

export interface MatchView {
  key: string;
  competitionId: string;
  competitionName: string;
  tab: string;
  season: string;
  round: ParsedRound;
  /** 週の中で主な節とずれている場合 */
  shift: 'pre' | 'post' | null;
  home: TeamView;
  away: TeamView;
  publishedAt: string;
  /** サイトに初めて載った日時（どれかの配信元の動画を最初に取り込んだ日時） */
  addedAt: string;
  week: string;
  primary: VideoView;
  alternates: VideoView[];
  jp: JpPlayer[];
  /** 動画タイトルの見出し（「久保建英がフル出場」など）。配信元ごとに違えば複数 */
  headlines: string[];
}

export interface TeamView {
  name: string;
  /** ロゴ（クラブ）または国旗（代表）の画像 URL */
  logo: string | null;
  /** 代表チーム（ロゴの代わりに国旗） */
  flag: boolean;
  initials: string;
  isJapan: boolean;
  /** チームページの URL 用 ID */
  slug: string;
}

export interface VideoView {
  id: string;
  channel: ChannelId;
  channelName: string;
  title: string;
  kind: HighlightKind;
  embeddable: boolean;
}

// ---- 順位表（data/standings.json） ----

export interface StandingRow {
  pos: number;
  /** Wikipedia 上のチームコード */
  code: string;
  /** 英語版 Wikipedia の記事名 */
  title: string;
  qid: string | null;
  name: string;
  logo: string | null;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  pts: number;
}

export interface LeagueStandings {
  season: string;
  source: string;
  /** Wikipedia 上の更新日（英語表記） */
  updated: string | null;
  rows: StandingRow[];
}

export interface StandingsFile {
  leagues: Record<string, LeagueStandings>;
}

/** football-data.org のチームと Wikidata の対応（data/fd-teams.json） */
export interface FdTeamsFile {
  teams: Record<string, { qid: string | null; name: string; crest: string | null; checkedAt: string }>;
}

/** クラブの国と所属リーグ（Wikidata）。キーは Q-ID */
export interface ClubInfoFile {
  clubs: Record<string, { country?: string; league?: string; checkedAt: string }>;
}
