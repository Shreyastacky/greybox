import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditMaterial, relevantEvidence } from '../src/quality.mjs';
import { recommendationIssues, sessionSize } from '../src/commitments.mjs';
import { decisionBrief } from '../src/decision-brief.mjs';
import { playtestMethods } from '../src/playtest-methods.mjs';
import { assessChoices } from '../src/choice-evidence.mjs';

const pitch = 'The person holding the map sees the forks while the other two must remember the last turn.';
const probes = [
  { anchor:pitch, intended:'Consult both partners before choosing a fork.', shortcut:'Let the holder choose alone.', observation:'Count who proposes each fork.' },
  { anchor:pitch, intended:'Recall a landmark.', shortcut:'Wait for instructions.', observation:'Ask for the landmark before each pass.' },
];
const point = { title:'Who navigates?', problem:'The holder can choose alone.', cheap_test:'Count who proposes each fork.', fix:'Test three players.', tradeoff:'One more tester.' };
const candidate = { verdict:'Test the handoff.', points:[point] };
const material = { task:'critique', brief:pitch, candidate, decisionTests:probes };
const addressed = { id:0, status:'addressed', passage:'P1.cheap_test', reason:'The test records who decides.' };
const omitted = { id:1, status:'missing', passage:'', reason:'The test never probes recall between turns.' };
const reply = coverage => ({ checks:[], issues:[], coverage });

test('an unaddressed decision returns to editing even when the general audit passed', async () => {
  const result = await auditMaterial({ chat:async () => reply([addressed,omitted]) }, material);
  assert.match(result.issues[0], /never probes recall/);
  assert.deepEqual(result.decisions, []);
});

test('decision coverage needs a finding quote for each addressed ID and preserves only supported behaviors', async () => {
  const outside = { ...omitted, status:'inapplicable', reason:'This is the same hypothesis in the supplied example.' };
  for (const bad of [[addressed,addressed],[{ ...addressed,passage:'P8.problem' },outside],[]]) {
    let calls = 0;
    const client = { chat:async () => ++calls === 1 ? reply(bad) : reply([addressed,outside]) };
    const result = await auditMaterial(client, material);
    assert.equal(calls,2);
    assert.deepEqual(result.issues,[]);
    assert.equal(result.decisions.length,1);
    assert.equal(result.decisions[0].reviewExcerpt,point.cheap_test);
    const brief = decisionBrief({ input:{ title:'Forks',pitch }, result:{ output:candidate, decisions:result.decisions }, notes:[] });
    assert.ok(brief.includes(probes[0].shortcut));
    assert.ok(!brief.includes(probes[1].shortcut));
  }
});

test('full-group trials respect a stated roster while component checks and variable counts stay available', () => {
  assert.equal(sessionSize(pitch,{team:'Two students'}),3);
  assert.equal(sessionSize('This can be played by two players or more.'),null);
  assert.equal(sessionSize('One player goes north and the other two doors stay shut.'),null);
  assert.equal(sessionSize('The staff is two students.'),null);
  assert.match(recommendationIssues('Run a handoff test with two students.',pitch)[0],/3 players/);
  assert.deepEqual(recommendationIssues('Run a handoff test with three players.',pitch),[]);
  assert.deepEqual(recommendationIssues('Run a component test with two students on the handoff animation.',pitch),[]);
});

test('shared physics can retrieve a verified comparison and distinguish local from remote feasibility', () => {
  const physics = 'Two players carry a couch through buildings in a co-op physics game.';
  assert.equal(relevantEvidence(physics)[0].id,'moving-out-furniture');
  assert.ok(playtestMethods(physics).some(method => method.includes('whether remote play is required')));
  assert.ok(!playtestMethods(physics + ' Local play only.').some(method => method.includes('whether remote play is required')));
});

test('choice evidence keeps missed opportunities in the denominator and limits findings to recorded trials', () => {
  const assess = (intended,shortcut,other,unobserved) => assessChoices({ intended,shortcut,other,unobserved,total:intended+shortcut+other+unobserved });
  assert.equal(assess(0,0,0,0),null);
  const ambiguous = assess(2,3,1,1);
  assert.equal(ambiguous.minShortcutShare,3/7);
  assert.equal(ambiguous.maxShortcutShare,4/7);
  assert.match(ambiguous.finding,/unresolved/);
  assert.match(assess(1,4,1,2).finding,/Shortcuts outnumber/);
  assert.match(assess(4,1,1,2).finding,/Intended actions outnumber/);
  assert.match(assess(1,1,3,0).finding,/equally often/);
  assert.match(assess(0,0,3,0).finding,/outside/);
  assert.match(assess(0,0,0,3).finding,/missed/);
});
