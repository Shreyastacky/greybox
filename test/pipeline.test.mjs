import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeClient, parseJson } from '../src/llm.mjs';
import { mockChat as stagedReply } from '../src/mock.mjs';
import { runRoast } from '../src/pipeline.mjs';
import { runEval, summarise } from '../src/eval.mjs';
import { loadPrompt, roastPrompt } from '../src/prompts.mjs';

const items = JSON.parse(readFileSync(new URL('../golden/pitches.json', import.meta.url), 'utf8'));
const mock = () => makeClient({ provider: 'mock' });

test('golden set is well formed', () => {
  assert.equal(items.length, 30);
  assert.equal(new Set(items.map((i) => i.id)).size, 30);
  for (const i of items) {
    assert.ok(i.pitch && i.context && i.mustNotice.length >= 2 && i.traps.length >= 1, i.id);
  }
});

test('prompts render with no unfilled placeholders', () => {
  for (const p of [roastPrompt('brutal'), loadPrompt('critic'), loadPrompt('judge'), loadPrompt('extract')]) {
    assert.ok(!/\{\{\w+\}\}/.test(p));
  }
  assert.match(roastPrompt('honest'), /S12 AI-isms/);
});

test('parseJson survives fences and surrounding prose', () => {
  assert.deepEqual(parseJson('Sure! ```json\n{"a":1}\n``` hope that helps'), { a: 1 });
});

test('critic pass removes the sloppy draft point', async () => {
  const item = items[0];
  const draft = await runRoast(mock(), { ...item, mode: 'draft' });
  const full = await runRoast(mock(), { ...item, mode: 'full' });
  assert.equal(draft.output.points.length, 2);
  assert.ok(draft.lint.hard > 0);
  assert.equal(full.output.points.length, 1);
  assert.equal(full.lint.hard, 0, JSON.stringify(full.lint.hits));
});

test('eval ranks full > draft > baseline on the mock', async () => {
  const records = await runEval(mock(), items.slice(0, 3), { modes: ['baseline', 'draft', 'full'] });
  assert.ok(records.every((r) => !r.error), JSON.stringify(records.filter((r) => r.error)));
  const summary = summarise(records, ['baseline', 'draft', 'full']);
  const s = Object.fromEntries(summary.map((x) => [x.mode, x.score]));
  assert.ok(s.full > s.draft && s.draft > s.baseline, JSON.stringify(s));
  // the mock critic cuts the sloppy point, so the paired critic delta must be positive
  assert.ok(summary.find((x) => x.mode === 'full').criticDelta > 0);
});
test('a point-specific objection preserves the other finding and re-audits the assembled answer', async () => {
  const auditInputs = [];
  const requests = [];
  const client = { chat: async request => {
    requests.push(request.stage);
    if (request.stage === 'draft') {
      const draft = JSON.parse(await stagedReply(request));
      const first = draft.points[0];
      draft.points = [first, { ...first, title: 'Can players read the reef?' }];
      return draft;
    }
    if (request.stage === 'audit') {
      auditInputs.push(JSON.parse(request.user).candidate);
      return { ...JSON.parse(await stagedReply(request)),issues:auditInputs.length === 1 ? ['Point 2: Distinguish reading from luck.'] : [] };
    }
    if (request.stage === 'repair_points') {
      const { findings } = JSON.parse(request.user);
      assert.deepEqual(findings.map(f => f.number), [2]);
      return { replacements: [{ ...findings[0].finding, cheap_test: 'On paper, swap which reef flashes. Ask for a prediction before each crossing.' }] };
    }
    return stagedReply(request);
  } };
  const result = await runRoast(client, { pitch: 'The lighthouse keeper chooses one reef to illuminate.' });
  assert.deepEqual(requests, ['extract','draft','audit','repair_points','audit']);
  assert.deepEqual(result.output.points[0], auditInputs[0].points[0]);
  assert.deepEqual(auditInputs[1], result.output);
  assert.match(result.output.points[1].cheap_test, /prediction/);
});

test('a player-choice hypothesis must point back to the submitted design', async () => {
  const requests = [];
  const client = { chat: async req => {
    requests.push(req.stage);
    assert.equal(req.stage, 'extract');
    const design = JSON.parse(await stagedReply(req));
    return { ...design, decision_tests:[{ anchor:'invented equipment menu', intended:'plan', shortcut:'guess', observation:'record the route' }] };
  } };
  await assert.rejects(runRoast(client, { pitch:'Choose a reef to illuminate.' }), /invalid structured response/);
  assert.deepEqual(requests, ['extract','extract']);
});

test('repairing a misleading experiment preserves every other field and rechecks the assembled review', async () => {
  const candidates = [];
  const requests = [];
  const replacement = 'Change the reef signal before the crossing. Record whether the pilot changes course before the rocks appear.';
  const client = { chat:async request => {
    requests.push(request.stage);
    if (request.stage === 'draft') {
      const draft = JSON.parse(await stagedReply(request));
      draft.points.length = 1;
      return draft;
    }
    if (request.stage === 'audit') {
      candidates.push(JSON.parse(request.user).candidate);
      const audit = JSON.parse(await stagedReply(request));
      if (candidates.length === 1) {
        // Some readers describe the same experiment in the general issues too.
        audit.issues = ['Point 1: The proposed test lets the pilot memorize the crossing.'];
        audit.experiments.P1.counterexample = 'A pilot can memorize this crossing.';
      }
      return audit;
    }
    if (request.stage === 'repair_experiments') {
      assert.deepEqual(request.responseSchema.required,['P1']);
      return { P1:replacement };
    }
    return stagedReply(request);
  } };
  const result = await runRoast(client,{ pitch:'The lighthouse keeper chooses one reef to illuminate.' });
  assert.deepEqual(requests,['extract','draft','audit','repair_experiments','audit']);
  const expected = structuredClone(candidates[0]);
  expected.points[0].cheap_test = replacement;
  assert.deepEqual(candidates[1],expected);
  assert.deepEqual(result.output,expected);
});

test('an omitted experiment check cannot pass and a persistently misleading test is withheld', async () => {
  const stages = [];
  const client = { chat:async request => {
    stages.push(request.stage);
    const raw = await stagedReply(request);
    if (request.stage !== 'audit') return raw;
    const audit = JSON.parse(raw);
    if (stages.filter(s => s === 'audit').length === 1) delete audit.experiments;
    else audit.experiments.P1.counterexample = 'The same recorded signal can occur without reading the reef cue.';
    return audit;
  } };
  await assert.rejects(runRoast(client,{ pitch:'A lighthouse keeper chooses which reef to illuminate.' }),/withheld.*same recorded signal/i);
  assert.equal(stages.filter(s => s === 'repair_experiments').length,1);
  assert.ok(stages.includes('repair'),'the last attempt can revisit a broader design problem');
});
