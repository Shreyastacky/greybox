import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { replayDecisions } from '../src/decision-replay.mjs';

const example=JSON.parse(readFileSync(new URL('../examples/decision-replay.json',import.meta.url)));
test('a win can mask unintended play, input mismatches and missed feedback',()=>{
  const r=replayDecisions(example);
  assert.equal(r.incomplete,2);
  assert.deepEqual(r.counts,{
    won:{min:5,max:5},intendedWin:{min:1,max:3},offTargetPlan:{min:1,max:2},
    missedExecution:{min:1,max:1},alternateWin:{min:2,max:2},
    targetFailed:{min:1,max:1},misread:{min:2,max:3},
  });
  assert.equal(r.next[0].trial,2);
  assert.ok(r.next.every(({check})=>r.counts[check].min>0));
});

test('all 81 observation patterns give tight bounds, including fully missing rows',()=>{
  const bit=v=>({min:Number(v===true),max:Number(v!==false)});
  const not=v=>v===null?null:!v;
  const and=(...args)=>args.includes(false)?false:args.includes(null)?null:true;
  const all=[true,false,null];
  for (const plan of all) for (const move of all) for (const won of all) for (const read of all) {
    const r=replayDecisions({decisions:[{plan,move,won,read}]});
    assert.deepEqual(r.counts,{
      won:bit(won),intendedWin:bit(and(plan,move,won,read)),offTargetPlan:bit(not(plan)),
      missedExecution:bit(and(plan,not(move))),alternateWin:bit(and(not(move),won)),
      targetFailed:bit(and(move,not(won))),misread:bit(read===null || won===null ? null : read!==won),
    });
  }
});

test('reject missing fields, identifiers, non-boolean answers and oversized sessions',()=>{
  const first=example.decisions[0];
  for (const decisions of [[],null,[null],[{...first,player:'private'}],[{...first,plan:1}],
    [{move:true,read:true,won:true}],Array(1001).fill(first)]) {
    assert.throws(()=>replayDecisions({decisions}),{status:400});
  }
  assert.throws(()=>replayDecisions({...example,notes:'unstructured'}),{status:400});
});
