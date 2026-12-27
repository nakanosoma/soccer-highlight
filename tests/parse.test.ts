import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseVideo, extractAppearances, parseRound } from '../src/lib/parse';
import { competitionById } from '../src/lib/config';
import type { RawVideo } from '../src/lib/types';

const v = (title: string, channel: RawVideo['channel'] = 'unext', description = ''): RawVideo => ({
  id: 'x', channel, title, publishedAt: '2026-12-14T10:00:00Z', description,
});

test('U-NEXT 通常ハイライト', () => {
  const p = parseVideo(v('【エスパニョール v セルタ｜ハイライト】ラ・リーガ 2026/27 第16節'))!;
  assert.equal(p.competitionId, 'laliga');
  assert.equal(p.home, 'エスパニョール');
  assert.equal(p.away, 'セルタ');
  assert.equal(p.season, '2026/27');
  assert.equal(p.round.label, '第16節');
  assert.equal(p.kind, 'normal');
});

test('U-NEXT ショート＋日本人見出し', () => {
  const p = parseVideo(v('【🇯🇵田中碧が先発出場｜リヴァプール v リーズ｜ショートハイライト】プレミアリーグ2026/27 第15節'))!;
  assert.equal(p.competitionId, 'premier');
  assert.equal(p.home, 'リヴァプール');
  assert.equal(p.away, 'リーズ');
  assert.equal(p.kind, 'short');
  assert.equal(p.headline, '田中碧が先発出場');
});

test('女子は対象外（見出しに日本代表を含んでも男子の試合にしない）', () => {
  assert.equal(parseVideo(v('【🇯🇵日本代表 松窪真心 WSL初アシスト｜チェルシー v ロンドン・シティ・ライオネセズ｜ショートハイライト】WSL 2026/27 第12節')), null);
  assert.equal(parseVideo(v('【日本×ナイジェリア｜ハイライト】決勝｜FIFA U-17女子ワールドカップ モロッコ 2026', 'dazn')), null);
});

test('見出しの「日本代表・選手名」でクラブの試合を代表戦にしない', () => {
  const p = parseVideo(v('【日本代表・鈴木唯人がゴール、堂安律がアシスト| フランクフルト×フライブルク｜ハイライト】ブンデスリーガ第4節｜2026-27シーズン', 'dazn'))!;
  assert.equal(p.competitionId, 'bundesliga');
});

test('日本が出ないA代表戦は対象外、日本の親善試合は日本代表', () => {
  assert.equal(parseVideo(v('【ポーランド×スウェーデン｜ハイライト】UEFAネーションズリーグ｜リーグB・グループ4 第6節｜2026-27', 'dazn')), null);
  assert.equal(parseVideo(v('【ありがとう森保ジャパン｜日本 v パラグアイ｜ショートハイライト】国際親善試合'))!.competitionId, 'japan');
});

test('DAZN ハイライト＋スコア', () => {
  const p = parseVideo(v('【エスパニョール×セルタ｜ハイライト】ラ・リーガ第16節｜2026-27シーズン', 'dazn', '🏆2026-27ラ・リーガ 第16節\n🆚 エスパニョール 1-1 セルタ\n⚽️'))!;
  assert.equal(p.home, 'エスパニョール');
  assert.equal(p.season, '2026/27');
  assert.equal(p.score, '1-1');
});

test('DAZN 半角パイプ・セリエA', () => {
  const p = parseVideo(v('【ユヴェントス×モンツァ | ハイライト】セリエA第15節｜2026-27シーズン', 'dazn'))!;
  assert.equal(p.competitionId, 'seriea');
  assert.equal(p.home, 'ユヴェントス');
  assert.equal(p.away, 'モンツァ');
});

test('DAZN ベルギー・J1', () => {
  assert.equal(parseVideo(v('【日本人6選手が出場｜ヘント×シント＝トロイデン｜ハイライト】ベルギーリーグ第14節｜2026-27シーズン', 'dazn'))!.competitionId, 'belgium');
  const j = parseVideo(v('【横浜F・マリノス×V・ファーレン長崎｜ハイライト】明治安田J1リーグ第19節｜2026/27シーズン｜Jリーグ', 'dazn'))!;
  assert.equal(j.competitionId, 'j1');
  assert.equal(j.home, '横浜F・マリノス');
  assert.equal(j.away, 'V・ファーレン長崎');
});

test('DAZN U-17 W杯 決勝', () => {
  const p = parseVideo(v('【イタリアが悲願の初優勝！U-17欧州選手権との2冠達成｜スペイン×イタリア｜決勝ハイライト】FIFA U-17ワールドカップ カタール 2026', 'dazn'))!;
  assert.equal(p.competitionId, 'youth');
  assert.equal(p.round.label, '決勝');
  assert.equal(p.season, '2026');
});

test('WOWOW 3分ハイライト', () => {
  const p = parseVideo(v('【アーセナル vs レアル・マドリード】UEFAチャンピオンズリーグ 2026-27 リーグフェーズ MD6／3分ハイライト【WOWOW】', 'wowow'))!;
  assert.equal(p.competitionId, 'ucl');
  assert.equal(p.home, 'アーセナル');
  assert.equal(p.away, 'レアル・マドリード');
  assert.equal(p.round.label, '第6節');
  assert.equal(p.kind, 'short');
});

test('WOWOW ロングハイライト', () => {
  const p = parseVideo(v('ロングハイライト／CL2026-27 リーグフェーズ MD5  アーセナル vs ドルトムント【WOWOW】', 'wowow'))!;
  assert.equal(p.competitionId, 'ucl');
  assert.equal(p.home, 'アーセナル');
  assert.equal(p.away, 'ドルトムント');
  assert.equal(p.round.num, 5);
  assert.equal(p.kind, 'long');
});

test('WOWOW EL / ECL', () => {
  assert.equal(parseVideo(v('【ミラン vs サンダーランド】UEFAヨーロッパリーグ 2026-27 リーグフェーズ MD6／3分ハイライト【WOWOW】', 'wowow'))!.competitionId, 'uel');
  assert.equal(parseVideo(v('【ブライトン vs モナコ】UEFAカンファレンスリーグ 2026-27 リーグフェーズ MD5／3分ハイライト【WOWOW】', 'wowow'))!.competitionId, 'uecl');
});

test('除外: 切り抜き・インタビュー・ゴール集・トピック・他競技', () => {
  for (const t of [
    'アリソンとゴメスが止めて、また止めた🧱｜リヴァプール v リーズ｜プレミアリーグ 2026/27 第15節',
    '【「ミスが多すぎる」｜エンベウモ 試合後インタビュー🎙️】クリスタル・パレス v マンチェスター・U｜プレミアリーグ 2026/27 第15節',
    '【プレミア生粋の点取り屋💪｜マテタ（クリスタル・パレス）今季全ゴール集】プレミアリーグ2026/27',
    '【ECLトピック】シント＝トロイデン 小久保玲央ブライアン 怒涛の好セーブで勝利に貢献！／UEFAカンファレンスリーグ 2026-27 リーグフェーズ MD5【WOWOW】',
    '【FIFA U-17ワールドカップ2026】3位決定戦セネガル×フランス、決勝スペイン×イタリアのデイリーハイライト！',
    '【アンソニー・オラスクアガ】相手を圧倒する怒涛の攻撃力｜世界のモンスター｜DAZN Boxing Another Round',
  ]) assert.equal(parseVideo(v(t)), null, t);
});

test('国内カップ戦: リーグのタブに入り、クラブのシーズンと「n回戦」で数える', () => {
  const fa = parseVideo(v('【アーセナル v チェルシー｜ハイライト】FAカップ 2026/27 3回戦'))!;
  assert.equal(fa.competitionId, 'facup');
  assert.equal(fa.round.label, '3回戦');
  const cdr = parseVideo(v('【カルタヘナ v セビージャ｜ショートハイライト】コパ・デル・レイ26/27 3回戦'))!;
  assert.equal(cdr.competitionId, 'copadelrey');
  assert.equal(cdr.season, '2026/27');
  const cb = parseVideo(v('【マンチェスター・シティ×ブラッドフォード｜ハイライト】カラバオカップ 準々決勝｜2026-27シーズン'))!;
  assert.equal(cb.competitionId, 'carabao');
  assert.equal(cb.round.label, '準々決勝');
  assert.equal(parseVideo(v('【フランクフルト v ドルトムント｜ハイライト】DFBポカール 2026/27 3回戦'))!.competitionId, 'dfbpokal');
  assert.equal(parseVideo(v('【ボローニャ×パレルモ｜ハイライト】コッパ・イタリア ラウンド16｜2026-27シーズン'))!.competitionId, 'coppaitalia');
});

test('節・ラウンドの解析', () => {
  assert.equal(parseRound('UEFAチャンピオンズリーグ 2026-27 ラウンド16 2nd leg').label, 'ラウンド16 第2戦');
  assert.equal(parseRound('準決勝 第1戦').label, '準決勝 第1戦');
  assert.equal(parseRound('決勝').label, '決勝');
});

test('見出しからの出場情報', () => {
  const r = extractAppearances('鈴木唯人が今季6ゴール目！佐野海舟が先発出場、山本理仁、後藤啓介が途中出場', ['鈴木唯人', '佐野海舟']);
  assert.deepEqual(r, [
    { name: '佐野海舟', appearance: '先発' },
    { name: '山本理仁', appearance: '途中出場' },
    { name: '後藤啓介', appearance: '途中出場' },
    { name: '鈴木唯人', appearance: '出場' },
  ]);
  assert.deepEqual(extractAppearances('齋藤俊輔、坂本一彩、木村誠二がスタメン出場', []).map((x) => x.name), ['齋藤俊輔', '坂本一彩', '木村誠二']);
  assert.deepEqual(extractAppearances('久保建英がフル出場！PK誘発など攻守に存在感', []), [{ name: '久保建英', appearance: 'フル出場' }]);
  assert.deepEqual(extractAppearances('日本人6選手が出場', []), []);
});

test('ピッチレベルハイライトは種類 pitch', () => {
  assert.equal(parseVideo(v('【ピッチレベルハイライト｜リヴァプール v アーセナル】プレミアリーグ2026/27 第9節'))!.kind, 'pitch');
});

test('その他タブの種類分け: プレシーズンマッチ（親善試合も含む）・スーパーカップ', () => {
  const v = (title: string) => parseVideo({ id: 'x', title, description: '', publishedAt: '2026-08-10T00:00:00Z', channelId: 'c', thumbnail: '' } as any);
  assert.equal(v('【ジローナ v アーセナル｜ハイライト】プレシーズンマッチ 2026/27')?.competitionId, 'preseason');
  assert.equal(v('【チェルシー×ミラン｜ハイライト】親善試合｜2026-27シーズン')?.competitionId, 'preseason');
  assert.equal(v('【アーセナル v マンチェスター・C｜ショートハイライト】2026 FAコミュニティ・シールド')?.competitionId, 'communityshield');
  assert.equal(v('【アーセナル v マンチェスター・C｜ショートハイライト】2026 FAコミュニティ・シールド')?.season, '2026/27');
  assert.equal(v('【PSVアイントホーフェン v AZアルクマール｜ハイライト】ヨハン・クライフ・スハール 2026/27')?.competitionId, 'cruijffschaal');
});

test('各国のカップ戦・スーパーカップはその国のリーグに入る', () => {
  const tabOf = (t: string) => competitionById(parseVideo(v(t, 'dazn'))?.competitionId ?? '')?.tab;
  assert.equal(tabOf('【中村敬斗が華麗な技あり弾！｜リヨン×ナンシー｜ハイライト】フランス・カップ ラウンド64｜2026-27シーズン'), 'ligue1');
  assert.equal(tabOf('【RCランス×PSG｜ハイライト】フランス スーパーカップ｜2026-27'), 'ligue1');
  assert.equal(tabOf('【ドルトムント×バイエルン｜ハイライト】DFLスーパーカップ｜2026-27シーズン'), 'bundesliga');
  assert.equal(tabOf('【インテル×ナポリ｜ハイライト】スーペルコッパ・イタリアーナ｜2026-27シーズン'), 'seriea');
  assert.equal(tabOf('【バルセロナ v レアル・マドリー｜ハイライト】スーペルコパ・デ・エスパーニャ 2027'), 'laliga');
  assert.equal(tabOf('【ヘント×アントワープ｜ハイライト】ベルギー・カップ 準々決勝｜2026-27シーズン'), 'belgium');
});

test('見出しと対戦カードの間の区切りが抜けたタイトル', () => {
  const p = parseVideo(v('【途中出場の上田綺世が豪快弾！ヴァランシエンヌ×リール｜ハイライト】フランス・カップ ラウンド64｜2026-27シーズン', 'dazn'))!;
  assert.deepEqual([p.home, p.away, p.competitionId, p.round.label], ['ヴァランシエンヌ', 'リール', 'coupedefrance', 'ラウンド64']);
  assert.match(p.headline, /上田綺世/);
});

test('見出し: 選手同士の「vs」は対戦カードと区別し、「試合後INT付き」は含めない', () => {
  assert.equal(parseVideo(v('【田中碧 vs 前田大然🇯🇵日本人対決が実現 | リーズ v イプスウィッチ｜ショートハイライト】プレミアリーグ2026/27 第14節'))!.headline, '田中碧 vs 前田大然日本人対決が実現');
  assert.equal(parseVideo(v('【🇯🇵佐藤龍之介がフル出場｜🎙️試合後INT付き｜タベルネス v バレンシア｜ショートハイライト】コパ・デル・レイ26/27 1回戦'))!.headline, '佐藤龍之介がフル出場');
  assert.equal(parseVideo(v('【リヴァプール v リーズ｜ハイライト】プレミアリーグ2026/27 第15節'))!.headline, '');
});
