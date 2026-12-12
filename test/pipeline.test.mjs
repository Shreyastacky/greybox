import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeClient, parseJson } from '../src/llm.mjs';
import { mockChat as stagedReply } from '../src/mock.mjs';
import { runRoast } from '../src/pipeline.mjs';
import { runEval, summarise } from '../src/eval.mjs';
import { loadPrompt, roastPrompt } from '../src/prompts.mjs';
import { draftSchema, compileDraft } from '../src/contracts.mjs';
import { playtestPlan,printPlaytestPlan } from '../src/playtest-plan.mjs';

test('the draft contract keeps each part of the experiment in the audited answer', async () => {
  const pitch = 'At dusk, couriers must pick one of two fading trails.';
  const schema = draftSchema([],2);
  const draft = JSON.parse(await stagedReply({stage:'draft',user:'Pitch: ' + pitch,responseSchema:schema}));
  assert.equal(schema.properties.points.minItems,2);
  assert.equal(schema.properties.points.maxItems,2);
  const experiment = {
    decision:'If players ignore the cue, test a slower fade.',
    observe:'Record their chosen trail and why',
    contrast:'Swap which trail fades first.',
    setup:'Give a courier two trails at dusk.',
  };
  draft.points = ['Reading the trail','Repeating a route'].map(title=>({
    ...draft.points[0],title,anchor:'B1',cheap_test:experiment,
  }));
  const expected = 'Give a courier two trails at dusk.\nSwap which trail fades first.\nRecord their chosen trail and why.\nIf players ignore the cue, test a slower fade.';
  assert.equal(compileDraft(draft,2).points[0].cheap_test,expected);
  assert.equal(compileDraft(draft,1),null);
  for (const change of [{decision:' '},{setup:null},{observe:{}},{contrast:undefined},{extra:'secret'}]) {
    const invalid = structuredClone(draft);
    Object.assign(invalid.points[1].cheap_test,change);
    assert.equal(compileDraft(invalid,2),null);
  }
  const seen = [];
  const client = {chat:async req => {
    if (req.stage === 'draft') return draft;
    if (req.stage === 'audit') seen.push(JSON.parse(req.user).candidate);
    return stagedReply(req);
  }};
  const answer = await runRoast(client,{pitch});
  assert.deepEqual(seen,[answer.output]);
  assert.equal(answer.output.points[1].cheap_test,expected);
});

test('a provider that omits the second risk is retried and cannot publish an incomplete draft', async () => {
  const stages = [];
  const client = {chat:async req => {
    stages.push(req.stage);
    const value = JSON.parse(await stagedReply(req));
    if (req.stage === 'draft') value.points.pop();
    return value;
  }};
  await assert.rejects(runRoast(client,{pitch:'Choose a route through the storm.'}),/invalid structured response/);
  assert.deepEqual(stages,['extract','draft','draft']);
});

test('editing cannot silently replace a complete playtest with a general recommendation', async () => {
  const stages = [];
  const client = {chat:async req => {
    stages.push(req.stage);
    const value = JSON.parse(await stagedReply(req));
    if (req.stage === 'critic') value.final.points[0].cheap_test = 'Verify compatibility.';
    return value;
  }};
  await assert.rejects(runRoast(client,{pitch:'Choose a route through the storm.'}),/invalid structured response/);
  assert.deepEqual(stages,['extract','draft','critic','critic']);
});

test('legacy reviews keep their original instructions even when those already contain line breaks', () => {
  const original = 'Set up.\nChoose.\nCompare.\nAsk why.';
  const plan = playtestPlan({input:{title:'Old save'},notes:[],result:{quality:{version:'review-v7'},
    output:{points:[{title:'Signals',anchor:'Signal on the left',cheap_test:original}]}}},'review-1');
  assert.equal(plan.cards[0].steps,null);
  assert.ok(printPlaytestPlan(plan).includes(original));
});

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
      return { checks: [], issues: auditInputs.length === 1 ? ['Point 2: Distinguish reading from luck.'] : [] };
    }
    if (request.stage === 'repair_points') {
      const { findings } = JSON.parse(request.user);
      assert.deepEqual(findings.map(f => f.number), [2]);
      const {finding} = findings[0];
      return { replacements: [{ ...finding,cheap_test:{ ...finding.cheap_test,contrast:'On paper, swap which reef flashes.',observe:'Ask for a prediction before each crossing.' } }] };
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
