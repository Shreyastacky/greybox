import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lintCritique } from '../src/lint.mjs';
import { findTraps, scoreItem } from '../src/eval.mjs';

const pitchText = 'Pitch: A roguelike where you are a lighthouse keeper repairing storm damage at night and trading salvage at dawn.';

const goodPoint = {
  title: 'Dawn trading is a spreadsheet',
  anchor: 'trading salvage at dawn',
  problem: 'After the night storm, the dawn trade is a menu with no risk, so the pacing collapses.',
  evidence: { game: 'Darkwood', lesson: 'Its day scavenging carries risk, so the calm phase still has decisions.' },
  tradeoff: 'Costs a week of design time and makes the dawn phase longer.',
  fix: 'Ships leave as the tide turns: trade under a visible timer and lose the ships you ignore.',
  cheap_test: 'Paper prototype one dawn with a 60-second sand timer and 3 testers.',
  impact: 'high',
};

test('a specific, complete critique lints clean', () => {
  const lint = lintCritique({ verdict: 'The night works; the dawn does not.', protect: null, points: [goodPoint], questions: [] }, { pitchText });
  assert.equal(lint.hard, 0, JSON.stringify(lint.hits));
  assert.equal(lint.soft, 0, JSON.stringify(lint.hits));
});

test('chatbot-style feedback is full of hard slop', () => {
  const text = 'What a great idea! This has a lot of potential. It\'s not just a game, it\'s a testament to survival. At the end of the day, add procedurally generated storms for replayability.';
  const lint = lintCritique(text);
  const rules = lint.hits.map((h) => h.rule);
  for (const r of ['great-idea', 'potential', 'not-just-x', 'testament', 'end-of-day', 'procgen-replay']) {
    assert.ok(rules.includes(r), `expected ${r} in ${rules.join(', ')}`);
  }
  assert.ok(lint.hard >= 6);
});

test('quoting the user or naming a game is not slop', () => {
  const p = { ...goodPoint, anchor: 'your "immersive, engaging" storm system', evidence: { game: 'Dynamic Duo', lesson: goodPoint.evidence.lesson } };
  const lint = lintCritique({ verdict: 'x', points: [p] }, { pitchText });
  assert.equal(lint.hits.length, 0, JSON.stringify(lint.hits));
});

test('structural rules: too many points, missing tradeoff/test/evidence', () => {
  const bare = { title: 't', anchor: 'lighthouse', problem: 'the lighthouse repair repeats', fix: 'f' };
  const lint = lintCritique({ points: [goodPoint, goodPoint, goodPoint, bare] }, { pitchText });
  const rules = lint.hits.map((h) => h.rule);
  for (const r of ['too-many-points', 'no-tradeoff', 'no-cheap-test', 'no-evidence']) assert.ok(rules.includes(r), r);
});

test('a point that never touches the pitch fails the anchor check', () => {
  const generic = { ...goodPoint, anchor: 'overall feel', problem: 'Make the core gameplay more rewarding.' };
  const lint = lintCritique({ points: [generic] }, { pitchText });
  assert.ok(lint.hits.some((h) => h.rule === 'anchor-not-in-pitch'));
});

test('trap detection and scoring', () => {
  assert.deepEqual(findTraps('You should consider adding a crafting system.', ['add crafting', 'add a story']), ['add crafting']);
  const clean = scoreItem({ judge: { scores: { specificity: 5, evidence: 5, actionability: 5, insight: 5, scope_fit: 5, voice: 5 }, must_notice_hits: ['m1', 'm2'] }, lint: { hard: 0, soft: 0 }, traps: [], mustNotice: [{ id: 'm1' }, { id: 'm2' }] });
  assert.equal(clean.score, 100);
  const bad = scoreItem({ judge: { scores: { specificity: 1, evidence: 1, actionability: 1, insight: 1, scope_fit: 1, voice: 1 }, must_notice_hits: ['m9'] }, lint: { hard: 5, soft: 0 }, traps: [], mustNotice: [{ id: 'm1' }] });
  assert.equal(bad.score, 0);
});
