import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStandings } from '../scripts/update-standings';
import { countryName } from '../src/lib/teams';

test('順位表: 勝敗が書かれている形式（team_order の順）', () => {
  const t = `{{#invoke:Sports table|main|style=WDL
|team_order = BBB, AAA
|update=13 December 2026
|win_AAA=2|draw_AAA=1|loss_AAA=0|gf_AAA=5|ga_AAA=1<!-- A -->
|win_BBB=3|draw_BBB=0|loss_BBB=0|gf_BBB=6|ga_BBB=2
|name_AAA=[[Alpha F.C.|Alpha]]
|name_BBB=[[Beta F.C.]]
}}`;
  const r = parseStandings([t])!;
  assert.equal(r.updated, '13 December 2026');
  assert.deepEqual(r.rows.map((x) => [x.pos, x.title, x.played, x.pts, x.gd]), [[1, 'Beta F.C.', 3, 9, 4], [2, 'Alpha F.C.', 3, 7, 4]]);
});

test('順位表: 試合結果から自動集計する形式', () => {
  const t = `{{#invoke:Sports table|main|style=WDL
|auto_generate_standings=y
|name_ARS=[[Arsenal F.C.|Arsenal]]
|name_CHE=[[Chelsea F.C.|Chelsea]]
|name_LIV=[[Liverpool F.C.|Liverpool]]
|match_ARS_CHE=[[Arsenal F.C.–Chelsea F.C. rivalry|2–1]]
|match_CHE_LIV=1–1
|match_LIV_ARS=
|adjust_points_CHE=-2
}}`;
  const r = parseStandings([t])!;
  assert.deepEqual(r.rows.map((x) => [x.title, x.won, x.drawn, x.lost, x.gf, x.ga, x.pts]), [
    ['Arsenal F.C.', 1, 0, 0, 2, 1, 3],
    ['Liverpool F.C.', 0, 1, 0, 1, 1, 1],
    ['Chelsea F.C.', 0, 1, 1, 2, 3, -1],
  ]);
});

test('代表チーム名 → 国名', () => {
  assert.equal(countryName('U-17日本代表'), '日本');
  assert.equal(countryName('なでしこジャパン'), '日本');
  assert.equal(countryName('フランス'), 'フランス');
  assert.equal(countryName('U-20イングランド代表'), 'イングランド');
});
