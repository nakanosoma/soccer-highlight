import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weekOf, mainRound } from '../src/lib/build';
import type { MatchView } from '../src/lib/types';

test('週の区切り: 火曜 12:00 JST', () => {
  assert.equal(weekOf('2026-12-15T00:15:00Z'), '2026-12-08'); // 火 09:15 JST → 前の週
  assert.equal(weekOf('2026-12-15T03:00:00Z'), '2026-12-15'); // 火 12:00 JST → 新しい週
  assert.equal(weekOf('2026-12-13T12:00:00Z'), '2026-12-08'); // 日 21:00 JST
  assert.equal(weekOf('2026-12-21T14:59:00Z'), '2026-12-15'); // 月 23:59 JST
});

test('主な節: 最も多い節（同数なら新しい節）', () => {
  const m = (num: number | null) => ({ round: { label: '', num, order: num ?? 999 } }) as MatchView;
  assert.equal(mainRound([m(15), m(15), m(15), m(20), m(5)]), 15);
  assert.equal(mainRound([m(null)]), null);
  assert.equal(mainRound([m(3), m(4)]), 4);
});
