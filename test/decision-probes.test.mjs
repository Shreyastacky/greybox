import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionProbes } from '../src/decision-probes.mjs';
import { playtestGuide,printGuide } from '../src/playtest-guide.mjs';

const pitches=[
  ['Two friends share a tablet. Every teammate has a different station to run.','shared-device','cooperation'],
  ['A voiceover map logs only recent locations.','state','access'],
  ['A bilingual family tree. Renaming a branch affects its descendants.','localization','consequence'],
  ['An irreversible verdict rests on contradictory claims.','deduction','consequence'],
  ['Landing a jump restores energy.','cycle','execution'],
  ['A tutorial teaches players to mix colors using hand tracking.','input','transfer'],
  ['A stationary actor delivers lines of dialogue.','agency','authorship'],
  ['Hidden roles are assigned in procedurally generated towns.','inference','generation'],
  ['A survival game in an open world.','feedback','scale'],
  ['Join a battle royale and earn credits to customize your costume.','progression','participation'],
  ['Each use consumes a pearl.','recovery'],
];

test('the guide selects at most two source-backed questions and each has a decision and a cost',()=>{
  const seen=new Set();
  for (const [pitch,...ids] of pitches) {
    const guide=playtestGuide(pitch);
    assert.deepEqual(guide.probes.map(p=>p.id),ids,pitch);
    const sheet=printGuide(guide);
    for (const probe of guide.probes) {
      seen.add(probe.id);
      assert.ok(probe.anchors.length && probe.anchors.every(a=>pitch.includes(a)));
      for (const field of ['title','test','decide','cost']) assert.ok(probe[field] && sheet.includes(probe[field]));
    }
  }
  assert.equal(seen.size,20);
  const crowded=playtestGuide(pitches.map(p=>p[0]).join(' '));
  assert.equal(crowded.probes.length,2);
});

test('removed features, a farm and irrelevant notes do not activate methods',()=>{
  for (const pitch of ['We removed public matchmaking.','No co-op.','A farming game about planting carrots.',
    'A solo story without a controller.','Our webcam is disabled.','We removed screen reader support.']) {
    const guide=playtestGuide(pitch,{notes:'Recorded observations about a queue and co-op.'});
    assert.deepEqual(guide.probes,[],pitch);
    assert.equal(guide.methods.length,1);
    assert.match(guide.methods[0],/repeatable player choice/);
  }
  const result=decisionProbes('No co-op initially. The next build has co-op.',{requirements:['Must support a screen reader.']});
  assert.deepEqual(result.map(p=>p.id),['access','cooperation']);
});

test('repairable damage and narrative memory do not imply permanent loss or command history',()=>{
  assert.deepEqual(playtestGuide('Waves break dock planks and workers repair them.').probes,[]);
  assert.deepEqual(playtestGuide('The map shows a character’s memory of home.').probes,[]);
});
