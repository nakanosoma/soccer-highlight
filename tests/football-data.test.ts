import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFdStandings, titleCandidates } from '../scripts/football-data';

test('football-data: 総合順位表を読む', () => {
  const rows = parseFdStandings({
    standings: [
      { stage: 'REGULAR_SEASON', type: 'HOME', table: [] },
      { stage: 'REGULAR_SEASON', type: 'TOTAL', table: [
        { position: 1, team: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS', crest: 'https://crests.football-data.org/57.png' }, playedGames: 15, won: 10, draw: 4, lost: 1, points: 34, goalsFor: 25, goalsAgainst: 12, goalDifference: 13 },
      ] },
    ],
  })!;
  assert.deepEqual(rows[0], { pos: 1, team: { id: 57, name: 'Arsenal FC', shortName: 'Arsenal', tla: 'ARS', crest: 'https://crests.football-data.org/57.png' }, played: 15, won: 10, drawn: 4, lost: 1, gf: 25, ga: 12, gd: 13, pts: 34 });
});

test('football-data: Wikipedia 記事名の候補', () => {
  assert.deepEqual(titleCandidates({ id: 57, name: 'Arsenal FC', shortName: 'Arsenal' }).slice(0, 2), ['Arsenal FC', 'Arsenal F.C.']);
  assert.ok(titleCandidates({ id: 1044, name: 'AFC Bournemouth', shortName: 'Bournemouth' }).includes('Bournemouth'));
  assert.ok(titleCandidates({ id: 1, name: 'Hull City AFC', shortName: 'Hull City' }).includes('Hull City A.F.C.'));
});
