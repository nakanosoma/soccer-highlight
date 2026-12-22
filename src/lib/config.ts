import type { ChannelId } from './types';

export const SITE_NAME = 'ハイライト一覧';

export interface ChannelConfig {
  id: ChannelId;
  name: string;
  handle: string;
  channelId: string;
  /** 小さいほど優先（同一試合の重複時） */
  priority: number;
}

export const CHANNELS: ChannelConfig[] = [
  { id: 'unext', name: 'U-NEXT', handle: '@UNEXT_football', channelId: 'UCMjvvElkdLRTgcTKklAUkSw', priority: 1 },
  { id: 'dazn', name: 'DAZN', handle: '@DAZNJapan', channelId: 'UCoFLB_Gw_AoxUuuzKjXrc_Q', priority: 2 },
  { id: 'wowow', name: 'WOWOW', handle: '@wowowsoccer', channelId: 'UCJQj2lbG_3w8UrncJd7JZXw', priority: 3 },
];

export const channelById = (id: ChannelId) => CHANNELS.find((c) => c.id === id)!;

export interface TabConfig {
  id: string;
  name: string;
}

/** タブの並び順（固定） */
export const TABS: TabConfig[] = [
  { id: 'premier', name: 'プレミア' },
  { id: 'laliga', name: 'ラ・リーガ' },
  { id: 'bundesliga', name: 'ブンデス' },
  { id: 'seriea', name: 'セリエA' },
  { id: 'ligue1', name: 'リーグ・アン' },
  { id: 'eredivisie', name: 'エールディヴィジ' },
  { id: 'belgium', name: 'ジュピラー' },
  { id: 'j1', name: 'J1' },
  { id: 'uefa', name: 'UEFA' },
  { id: 'afc', name: 'AFC' },
  { id: 'fifa', name: 'FIFA' },
  { id: 'national', name: '代表' },
  { id: 'other', name: 'その他' },
];

/**
 * 連盟（協会）のタブ: その連盟の大会（UEFA なら CL・EL・ECL・UEFAスーパーカップ）をまとめ、中で大会を切り替える。
 * ハイライトがある連盟だけタブを出す。
 */
export const CONFED_TABS = ['uefa', 'afc', 'fifa'];

export interface CompetitionConfig {
  id: string;
  name: string;
  tab: string;
  /** タイトル（】以降の大会表記を含む全体）に対する判定。上から順に評価 */
  pattern: RegExp;
  /** 'league' は節番号あり、'cup' は節番号なしの大会も含む */
  type: 'league' | 'cup';
  /** 女子大会（チーム名解決で女子クラブを探す） */
  women?: boolean;
  /** 代表戦（チームは国名） */
  national?: boolean;
  /** 日本人所属バッジを付けない（J リーグ等） */
  noJpBadge?: boolean;
  /** 国内カップ戦（リーグのタブの中の「カップ戦」ページにまとめる） */
  domesticCup?: boolean;
  /** 連盟のタブの中の切り替えボタンに出す短い名前 */
  short?: string;
}

/**
 * 大会判定。上から順に最初にマッチしたものを採用。
 * 女子・年代別は男子トップより先に判定する。
 */
export const COMPETITIONS: CompetitionConfig[] = [
  { id: 'wsl', name: 'WSL（女子）', tab: 'women', pattern: /WSL|ウィメンズ・スーパー・リーグ/, type: 'league', women: true },
  { id: 'uwcl', name: '女子チャンピオンズリーグ', tab: 'women', pattern: /女子チャンピオンズリーグ|女子CL/, type: 'cup', women: true },
  { id: 'women-national', name: '女子代表', tab: 'women', pattern: /女子ワールドカップ|なでしこ|女子代表/, type: 'cup', women: true, national: true },
  { id: 'women-other', name: '女子その他', tab: 'women', pattern: /女子|ウィメンズ/, type: 'cup', women: true },
  { id: 'youth', name: '年代別代表', tab: 'national', pattern: /U-?\d{2}\s*(ワールドカップ|W杯|アジアカップ|欧州選手権|日本代表)/, type: 'cup', national: true },
  { id: 'japan', name: '日本代表', tab: 'national', pattern: /日本代表(?!・|[MDFG][FWK]|選手)|ワールドカップ.*(予選|アジア)|キリン(チャレンジ|カップ)|MIZUHO BLUE CHALLENGE|E-1|アジアカップ/, type: 'cup', national: true },
  // FIFA の大会
  { id: 'intercontinental', name: 'インターコンチネンタルカップ', short: 'インターコンチネンタル', tab: 'fifa', pattern: /インターコンチネンタル/, type: 'cup' },
  { id: 'clubwc', name: 'クラブワールドカップ', short: 'クラブW杯', tab: 'fifa', pattern: /クラブワールドカップ|クラブW杯/, type: 'cup' },
  // UEFA スーパーカップは国内のスーパーカップより先に判定する
  { id: 'uefasupercup', name: 'UEFAスーパーカップ', short: 'スーパーカップ', tab: 'uefa', pattern: /UEFA\s?スーパーカップ/, type: 'cup' },
  // AFC の大会（「チャンピオンズリーグ」を含むため CL より先に判定する）
  { id: 'acle', name: 'AFCチャンピオンズリーグエリート', short: 'ACLエリート', tab: 'afc', pattern: /AFC\s?チャンピオンズリーグ\s?エリート|ACL\s?エリート|ACLE/, type: 'cup' },
  { id: 'acl2', name: 'AFCチャンピオンズリーグ2', short: 'ACL2', tab: 'afc', pattern: /AFC\s?チャンピオンズリーグ\s?2|ACL\s?2/, type: 'cup' },
  // 国内のスーパーカップ: その国のリーグのカップ戦に入れる
  { id: 'communityshield', name: 'コミュニティ・シールド', tab: 'premier', pattern: /コミュニティ・?シールド/, type: 'cup', domesticCup: true },
  { id: 'supercopa', name: 'スーペルコパ', tab: 'laliga', pattern: /スーペルコパ|スペイン[・\s]?スーパー(カップ|杯)/, type: 'cup', domesticCup: true },
  { id: 'dflsupercup', name: 'DFLスーパーカップ', tab: 'bundesliga', pattern: /(DFL|ドイツ)[・\s]?スーパー(カップ|杯)|フランツ・?ベッケンバウアー・?スーパーカップ/, type: 'cup', domesticCup: true },
  { id: 'supercoppa', name: 'スーペルコッパ', tab: 'seriea', pattern: /スーペルコッパ|イタリア[・\s]?スーパー(カップ|杯)/, type: 'cup', domesticCup: true },
  { id: 'francesupercup', name: 'フランス・スーパーカップ', tab: 'ligue1', pattern: /フランス[・\s]?スーパー(カップ|杯)|トロフェ・?デ・?シャンピオン/, type: 'cup', domesticCup: true },
  { id: 'cruijffschaal', name: 'ヨハン・クライフ・スハール', tab: 'eredivisie', pattern: /スハール|オランダ[・\s]?スーパー(カップ|杯)/, type: 'cup', domesticCup: true },
  { id: 'belgiansupercup', name: 'ベルギー・スーパーカップ', tab: 'belgium', pattern: /ベルギー[・\s]?スーパー(カップ|杯)/, type: 'cup', domesticCup: true },
  // その他タブの中を種類ごとに分ける（リーグ名より先に判定）
  { id: 'supercup', name: 'スーパーカップ', tab: 'other', pattern: /スーパーカップ|スーパー杯/, type: 'cup' },
  // U-NEXT は「プレシーズンマッチ」、DAZN は「親善試合」と表記するが同じ種類の試合なのでまとめる
  { id: 'preseason', name: 'プレシーズンマッチ', tab: 'other', pattern: /プレシーズン|親善試合|フレンドリーマッチ/, type: 'cup' },
  // 国内カップ戦: 各リーグのタブの中にまとめる（リーグ名より先に判定）
  { id: 'facup', name: 'FAカップ', tab: 'premier', pattern: /FAカップ/, type: 'cup', domesticCup: true },
  { id: 'carabao', name: 'カラバオカップ', tab: 'premier', pattern: /カラバオ|EFLカップ|イングランド[・\s]?リーグカップ/, type: 'cup', domesticCup: true },
  { id: 'copadelrey', name: 'コパ・デル・レイ', tab: 'laliga', pattern: /コパ・?デル・?レイ|国王杯/, type: 'cup', domesticCup: true },
  { id: 'dfbpokal', name: 'DFBポカール', tab: 'bundesliga', pattern: /DFB\s?ポカール|(DFB|ドイツ)[・\s]?(カップ|杯)/, type: 'cup', domesticCup: true },
  { id: 'coppaitalia', name: 'コッパ・イタリア', tab: 'seriea', pattern: /コッパ・?イタリア|イタリア[・\s]?(カップ|杯)/, type: 'cup', domesticCup: true },
  { id: 'coupedefrance', name: 'フランスカップ', tab: 'ligue1', pattern: /クープ・?(ドゥ|ド)・?フランス|フランス[・\s]?(カップ|杯)/, type: 'cup', domesticCup: true },
  { id: 'knvbcup', name: 'KNVBカップ', tab: 'eredivisie', pattern: /KNVB|オランダ[・\s]?(カップ|杯)/, type: 'cup', domesticCup: true },
  { id: 'belgiancup', name: 'ベルギーカップ', tab: 'belgium', pattern: /ベルギー[・\s]?(カップ|杯)|クロッキー・?カップ/, type: 'cup', domesticCup: true },
  { id: 'levain', name: 'ルヴァンカップ', tab: 'j1', pattern: /ルヴァン/, type: 'cup', domesticCup: true, noJpBadge: true },
  { id: 'emperorscup', name: '天皇杯', tab: 'j1', pattern: /天皇杯/, type: 'cup', domesticCup: true, noJpBadge: true },
  { id: 'uecl', name: 'カンファレンスリーグ', short: 'ECL', tab: 'uefa', pattern: /カンファレンスリーグ|(^|[^A-Z])ECL/, type: 'cup' },
  { id: 'uel', name: 'ヨーロッパリーグ', short: 'EL', tab: 'uefa', pattern: /ヨーロッパリーグ|(^|[^A-Z])EL\s?\d{4}|【ELトピック/, type: 'cup' },
  { id: 'ucl', name: 'チャンピオンズリーグ', short: 'CL', tab: 'uefa', pattern: /チャンピオンズリーグ|(^|[^A-Z])CL\s?\d{4}/, type: 'cup' },
  { id: 'premier', name: 'プレミアリーグ', tab: 'premier', pattern: /プレミアリーグ/, type: 'league' },
  { id: 'laliga', name: 'ラ・リーガ', tab: 'laliga', pattern: /ラ・?リーガ/, type: 'league' },
  { id: 'bundesliga', name: 'ブンデスリーガ', tab: 'bundesliga', pattern: /ブンデスリーガ/, type: 'league' },
  { id: 'seriea', name: 'セリエA', tab: 'seriea', pattern: /セリエA/, type: 'league' },
  { id: 'ligue1', name: 'リーグ・アン', tab: 'ligue1', pattern: /リーグ・?アン/, type: 'league' },
  { id: 'eredivisie', name: 'エールディヴィジ', tab: 'eredivisie', pattern: /エールディ[ヴビ]ィジ|オランダリーグ/, type: 'league' },
  { id: 'belgium', name: 'ベルギーリーグ', tab: 'belgium', pattern: /ベルギー|ジュピラー/, type: 'league' },
  { id: 'j1', name: 'J1リーグ', tab: 'j1', pattern: /J1リーグ/, type: 'league', noJpBadge: true },
];

/** 対象外の大会・動画（J2 以下、サッカー以外など） */
/** 日本が出ていなければ対象外にする A 代表の大会 */
export const OTHER_NATIONAL = /ネーションズリーグ|国際親善試合|ワールドカップ.*予選|欧州選手権予選|EURO.*予選/;

/** 女子リーグ（Wikipedia の日本人選手一覧の区分名）。女子は対象外 */
export const WOMEN_LEAGUE = /女子|ウィメン|Women|Frauen|フラウエン|リーガF|プルミエール|WSL|スーパーリーグ/;

export const EXCLUDED_COMPETITIONS =
  /J2リーグ|J3リーグ|ボクシング|ラグビー|野球|バスケ|F1|テニス|ゴルフ/;

/** 試合ハイライトではない動画 */
export const EXCLUDED_VIDEO =
  /インタビュー|トピック|ゴール集|ベストゴール|プレー集|全ゴール|会見|プレビュー|デイリーハイライト|抽選会|切り抜き|ふりかえり|振り返り|ダイジェスト！|まとめ/;

export const competitionById = (id: string) => COMPETITIONS.find((c) => c.id === id);

/** 所属データの追跡開始日（初回取得分はこの日から有効とみなす） */
export const TRACKING_START = '2026-07-01';

/**
 * 週の区切り: 火曜〜月曜（日本時間）。
 * 欧州の月曜夜の試合は日本時間の火曜朝に動画が公開されるため、
 * 境界は火曜 12:00 JST とし、火曜午前の公開分は前の週に含める。
 */
export const WEEK_BOUNDARY_HOUR_JST = 12;

/**
 * 「週ごと」「節ごと」の表示への切り替えボタンを出すか。
 * 2026-12-15 に使わなくなったため非表示（ページ自体は作り続けるので、true に戻せばすぐ復活する）。
 */
export const SHOW_WEEK_AND_ROUND_VIEWS = false;
