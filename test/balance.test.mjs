import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBalance } from '../src/balance.mjs';
import { mockChat } from '../src/mock.mjs';
import { runRoast } from '../src/pipeline.mjs';
import { comparePairs } from '../src/eval.mjs';
import { attachSources, inspectCandidate, relevantEvidence, resolveAnchors } from '../src/quality.mjs';
import { isCritique } from '../src/contracts.mjs';
import { worksheetIssues } from '../src/worksheet-checks.mjs';
import { measureCohort } from '../src/playtest-cohort.mjs';
import { generationCosts } from '../src/unit-cost.mjs';

const loot = (chancePercent, more = {}) => calculateBalance({ mechanic: 'loot',
  current: { chancePercent, minutesPerAttempt: 3, attempts: 2, ...more } }).current.results;

test('first-drop model handles independence, hard guarantees and impossible drops', () => {
  assert.deepEqual(loot(50), { chanceByAttempts: 0.75, expectedAttempts: 2, medianAttempts: 1, p90Attempts: 4, medianMinutes: 3, p90Minutes: 12, expectedMinutes: 6 });
  assert.deepEqual(loot(50, { guaranteedBy: 2 }), { chanceByAttempts: 1, expectedAttempts: 1.5, medianAttempts: 1, p90Attempts: 2, medianMinutes: 3, p90Minutes: 6, expectedMinutes: 4.5 });
  assert.equal(loot(0).expectedAttempts, null);
  assert.equal(loot(0, { guaranteedBy: 3 }).expectedAttempts, 3);
  assert.equal(loot(100).medianAttempts, 1);
  assert.equal(loot(100).expectedMinutes, 3);
  assert.equal(loot(5).p90Attempts, 45);
  assert.throws(() => loot('5'), { status: 400 });
  assert.throws(() => loot(5, { guaranteeBy: 20 }), { status: 400 });
});

test('the Salvage Shift live-demo unit error is rejected even if the auditor would accept it', async () => {
  const balance = { mechanic: 'loot', current: { chancePercent: 5, attempts: 20, minutesPerAttempt: 3 } };
  const incorrect = 'The p90 tail reaches 45 minutes of gameplay per drop.';
  const sheet = calculateBalance(balance);
  assert.match(worksheetIssues([incorrect], sheet)[0], /135 minutes/);
  assert.deepEqual(worksheetIssues(['The p90 tail reaches 135 minutes. The median is 14 attempts. Test for 45 minutes.'], sheet), []);
  const client = { chat: async req => {
    const raw = await mockChat(req);
    if (!['critic','repair'].includes(req.stage)) return raw;
    const edited = JSON.parse(raw);
    edited.final.verdict = incorrect;
    return JSON.stringify(edited);
  }};
  await assert.rejects(runRoast(client, { pitch: 'Choose a derelict ship and salvage a relic.', context: { balance } }), /135 minutes/);
});

test('economy rounds up complete runs and distinguishes already reached from unreachable', () => {
  const current = { startingBalance: 4, goal: 30, earnedPerRun: 15, spentPerRun: 5, minutesPerRun: 3 };
  const result = calculateBalance({ mechanic: 'economy', current, candidate: { ...current, spentPerRun: 16 } });
  assert.deepEqual(result.current.results, { netPerRun: 10, reachable: true, runsToGoal: 3, minutesToGoal: 9 });
  assert.equal(result.candidate.results.reachable, false);
  assert.equal(result.candidate.results.runsToGoal, null);
  assert.equal(calculateBalance({ mechanic: 'economy', current: { ...current, startingBalance: 30, earnedPerRun: 0 } }).current.results.runsToGoal, 0);
});

test('a missed hard guarantee triggers a rule check while an unlucky random sample does not', () => {
  const current = { attempts: 20, chancePercent: 99, minutesPerAttempt: 3 };
  const sheet = calculateBalance({ mechanic: 'loot', current, candidate: { ...current, guaranteedBy: 20 } });
  const counts = { received: 0, finishedWithoutDrop: 2, leftEarlyWithoutDrop: 2 };
  assert.equal(measureCohort(sheet, { scenario: 'current', ...counts }).ruleMismatch, null);
  assert.match(measureCohort(sheet, { scenario: 'candidate', ...counts }).ruleMismatch, /counter/);
});

test('a clean draft still needs an audit, and a failed audit reaches the editor', async () => {
  const stages = [];
  let challenge = false;
  const client = { chat: async req => {
    stages.push(req.stage);
    if (req.stage === 'draft') {
      const draft = JSON.parse(await mockChat(req));
      draft.points.pop();
      return JSON.stringify(draft);
    }
    if (req.stage === 'audit' && challenge) {
      challenge = false;
      return JSON.stringify({ checks: [], issues: ['Clarify the observable choice.'] });
    }
    if (req.stage === 'critic') assert.match(req.user, /Clarify the observable choice/);
    return mockChat(req);
  } };
  const input = { pitch: 'A lighthouse keeper chooses which reef to illuminate.' };
  assert.equal((await runRoast(client, input)).quality.path, 'audited_draft');
  assert.deepEqual(stages, ['extract','draft','audit']);
  stages.length = 0;
  challenge = true;
  assert.equal((await runRoast(client, input)).quality.path, 'edited');
  assert.deepEqual(stages, ['extract','draft','audit','critic','audit']);
});

test('observed choices, proposed thresholds and numerical forecasts have different evidence requirements', async () => {
  const pitch = 'Pass the phone to the next player after each order.';
  const raw = JSON.parse(await mockChat({ stage:'draft', user:'Pitch: ' + pitch }));
  raw.points = [raw.points[0]];
  const candidate = resolveAnchors(raw, {});
  const issues = lesson => {
    candidate.points[0].evidence.lesson = lesson;
    return inspectCandidate(candidate, [pitch], { hits:[] });
  };
  assert.match(issues('If the holder calls the order, the others will wait for prompts in more than 70 percent of turns.').join(' '), /unmeasured frequency/);
  assert.match(issues('40% of players will wait for the next handoff.').join(' '), /unmeasured frequency/);
  assert.match(issues('With the hint visible, the helm follows it on 90 percent of trials.').join(' '), /unmeasured frequency/);
  assert.deepEqual(issues('If 40% of players are assigned to the original rule, the observers can compare which role speaks first.'), []);
  assert.deepEqual(issues('Players may wait for a prompt before naming an ingredient.'), []);
  assert.deepEqual(issues('The worksheet gives a 70% chance to find the ingredient.'), []);
});

test('paired reporting distinguishes failed grading from a missing answer', () => {
  const records = [{ id: 'a', mode: 'baseline', score: 80, result: {} }, { id: 'a', mode: 'full', score: 75, result: {} },
    { id: 'b', mode: 'full', error: 'judge unavailable', result: {} }];
  const c = comparePairs(records, ['a','b']);
  assert.equal(c.losses, 1);
  assert.equal(c.unscored, 1);
  assert.deepEqual(c.pairs[1], { id: 'b', directDelivered: false, fullDelivered: true, delta: null });
});

test('cost per delivered answer includes failed generation work and survives grader outages', () => {
  const report = { records: [
    { mode: 'full', result: { output: {} }, errorStage: 'grading', generationUsage: { calls: 2, promptTokens: 1000, completionTokens: 100 } },
    { mode: 'full', errorStage: 'generation', generationUsage: { calls: 1, promptTokens: 500, completionTokens: 50 } },
  ] };
  const [row] = generationCosts(report, 1, 4);
  assert.equal(row.requests, 2);
  assert.equal(row.delivered, 1);
  assert.equal(row.costPerDelivered, 0.0021);
  delete report.records[1].generationUsage;
  assert.equal(generationCosts(report, 1, 4)[0].costPerDelivered, null);
});

test('a prediction has no source metadata and catalog IDs resolve to owned facts', async () => {
  const pitch = 'Two pilots share one compass.';
  const draft = JSON.parse(await mockChat({ stage: 'draft', user: 'Pitch: ' + pitch }));
  draft.points.length = 1;
  draft.points[0].anchor = 'B1';
  const normalize = evidence => {
    draft.points[0].evidence = evidence;
    assert.ok(isCritique(draft));
    return resolveAnchors(draft, { B1: pitch });
  };
  const prediction = normalize({ prediction: 'Pilots will disagree about which reef to avoid.' });
  assert.deepEqual(inspectCandidate(prediction, [pitch], { hits: [] }), []);
  assert.equal(attachSources(prediction).points[0].evidence.game, '');
  const sourced = normalize({ source_id: 'ftl-power', lesson: 'Test competing demands.', url: 'https://invalid.example' });
  assert.deepEqual(inspectCandidate(sourced, [pitch], { hits: [] }), []);
  assert.match(attachSources(sourced).points[0].evidence.url, /steampowered/);
  const missing = normalize({ source_id: 'not-a-source', lesson: 'A claim.' });
  assert.match(inspectCandidate(missing, [pitch], { hits: [] }).join(' '), /catalog/);
  draft.points[0].evidence = { prediction: 'A hypothesis.', source_id: 'ftl-power' };
  assert.equal(isCritique(draft), false);
  assert.equal(relevantEvidence('A word puzzle about rhyming.').length, 0);
  assert.equal(relevantEvidence('A game about ships.', ['FTL'])[0].id, 'ftl-power');
});
