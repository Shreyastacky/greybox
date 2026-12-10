import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeStrategy } from '../src/strategy.mjs';

const example = JSON.parse(readFileSync(new URL('../examples/mining-routes.json', import.meta.url)));
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} should equal ${expected}`);

test('different goals select different routes and unlock decisions adapt to the first outcome', () => {
  const { currency, unlock, openings, observations } = analyzeStrategy(example);
  assert.deepEqual(currency.actions, ['Deep vault']);
  close(currency.expected, 12.6);
  assert.deepEqual(unlock.actions, ['Crystal vein']);
  close(unlock.chance, .7 + .3 * .35);
  assert.deepEqual(openings[1].afterSuccess.actions, ['Quarry']);
  assert.deepEqual(openings[1].afterFailure.actions, ['Deep vault']);
  assert.equal(openings[0].afterFailure, null);
  assert.equal(observations.bestOpeningCount, 5);
  close(observations.projectedChance, (3 * .7 + 5 * .805 + 2 * (.35 + .65 * .35)) / 10);
});

test('duration, ties, impossible unlocks and missing observations stay explicit', () => {
  const routes = { turns: 3, target: 12, actions: [
    { name: 'Cart', duration: 2, successPercent: 100, win: 8, miss: 0 },
    { name: 'Dig', duration: 1, successPercent: 0, win: 40, miss: 4 },
  ] };
  const tied = analyzeStrategy(routes);
  assert.deepEqual(tied.unlock.actions, ['Cart', 'Dig']);
  assert.equal(tied.currency.expected, 12);
  assert.deepEqual(tied.openings[0].afterSuccess.actions, ['Dig']);
  assert.equal(tied.openings[1].afterSuccess, null);
  assert.equal(tied.observations, null);
  const impossible = analyzeStrategy({ ...routes, target: 13, openingCounts: [0, 1] });
  assert.deepEqual(impossible.unlock, { state: 'unreachable', actions: [], chance: 0 });
  assert.equal(impossible.observations.bestOpeningCount, null);
  assert.throws(() => analyzeStrategy({ ...routes, openingCounts: [2] }), /count per action/);
});
