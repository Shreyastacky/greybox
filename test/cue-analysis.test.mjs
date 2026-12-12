import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyzeCues,cueInputs,cueQuestion,groundCueTest } from '../src/cue-analysis.mjs';
import { runRoast } from '../src/pipeline.mjs';
import { mockChat } from '../src/mock.mjs';
import { cuePlaytest } from '../src/cue-playtest.mjs';

const example = JSON.parse(readFileSync(new URL('../examples/co-op-signals.json',import.meta.url)));
const trials = JSON.parse(readFileSync(new URL('../examples/co-op-trials.json',import.meta.url)));

test('a shortcut finding uses matched decisions before audit and leaves unrelated tests intact',async()=>{
  const candidate=JSON.parse(await mockChat({stage:'draft',user:'Pitch: A navigator guides the ferry.'}));
  candidate.points[0].problem='Auto arrow covers the score.';
  const {playtest}=analyzeCues(example);
  assert.equal(groundCueTest(candidate,playtest),candidate);
  candidate.points[0].problem='An automatic arrow lets the helm ignore the navigator.';
  candidate.points[0].cheap_test='Count how often they talk in ten minutes.';
  candidate.points.length=1;
  let audited;
  const client={chat:async req=>{
    if (req.stage==='draft') return JSON.stringify(candidate);
    if (req.stage==='audit') audited=req.user;
    return mockChat(req);
  }};
  const result=await runRoast(client,{pitch:'A navigator guides the ferry.',context:{cues:example}});
  const test=result.output.points[0].cheap_test;
  assert.match(test,/Navigator call hidden/);
  assert.match(test,/Record the move/);
  assert.match(result.output.points[0].fix,/after the move/);
  assert.ok(audited.includes(test));
  assert.ok(!audited.includes('Count how often'));
});

test('trial scores use the actual mix and bound missing moves against each cue omission',()=>{
  const r=cuePlaytest({cues:example,trials});
  assert.deepEqual([r.trials,r.missing,r.low,r.high,r.fixed,r.shown,r.perfect],[4,1,32,48,16,48,48]);
  assert.equal(r.againstFixed,'above');
  assert.deepEqual(r.without.map(c=>[c.score,c.comparison]),[[16,'above'],[16,'above']]);
  const arrow=cuePlaytest({cues:example,visible:example.cues,trials});
  assert.deepEqual(arrow.without.map(c=>c.score),[48,48,48]);
  const lucky=cuePlaytest({cues:example,trials,visible:['Beacon']});
  assert.equal(lucky.shown,16);
  assert.match(lucky.summary,/guessing/);
  assert.deepEqual(example.visible,['Navigator call','Beacon']);
});

test('uninformative trials, negative scores and unknown moves do not manufacture evidence',()=>{
  const one=cuePlaytest({cues:example,trials:[trials[0],trials[0]]});
  assert.equal(one.fixed,24);
  assert.match(one.summary,/requires switching/);
  const missing=cuePlaytest({cues:example,trials:trials.map(t=>({...t,action:null}))});
  assert.equal(missing.againstFixed,'overlap');
  assert.deepEqual([missing.low,missing.high],[-16,48]);
  const wrong=cuePlaytest({cues:example,trials:trials.map((t,i)=>({...t,action:i===0||i===3?'Right':'Left'}))});
  assert.equal(wrong.high,-16);
  assert.equal(wrong.againstFixed,'below');
  for (const change of [{visible:null},{visible:['Bad']},{trials:[]},{trials:Array(1001).fill(trials[0])},
    {trials:[null]},{trials:[{situation:'West at dawn'}]},{trials:[{...trials[0],action:'none'}]},
    {trials:[{...trials[0],situation:'Bad'}]},{trials:[{...trials[0],player:'private'}]},{other:0}])
    assert.throws(()=>cuePlaytest({cues:example,trials,...change}),{status:400});
});

test('combining two individually unhelpful signals makes the navigator essential until an arrow replaces both',()=>{
  const result = analyzeCues(example);
  assert.equal(result.fixed.weightedScore,72);
  assert.equal(result.current.weightedScore,120);
  assert.deepEqual(result.current.minimalSets,[['Navigator call','Beacon']]);
  assert.deepEqual(result.all.minimalSets,[['Auto arrow'],['Navigator call','Beacon']]);
  assert.deepEqual(result.changes.map(c=>c.alone),[72,72,120]);
  assert.deepEqual(result.changes.map(c=>c.weightedDelta),[-48,-48,0]);
  assert.equal(result.playtest.kind,'switch');
  assert.deepEqual(result.playtest.cases.map(c=>c.bestActions),[['Left'],['Right']]);
  const reveal = cueQuestion('what if we reveal auto arrow',example);
  assert.equal(reveal.delta,0);
  assert.deepEqual(reveal.lostDependencies,['Navigator call','Beacon']);
  assert.equal(reveal.canIgnoreTogether,true);
  assert.equal(cueQuestion('what if we show beacon',example).source,'cues');
  assert.equal(cueQuestion('what if we hide navigator call',example).delta,-48);
  assert.equal(cueQuestion('what if we hide navigator call and change scoring',example),null);
  assert.deepEqual(example.visible,['Navigator call','Beacon']);
});

test('an extra clue can replace either of two roles individually without replacing both together',()=>{
  const table = { actions:['00','01','10','11'],cues:['North','South','Parity'],visible:['North','South'],
    situations:['00','01','10','11'].map((name,i)=>({
      name,signals:[...name,name[0]===name[1]?'even':'odd'],scores:[0,1,2,3].map(j=>Number(i===j)),
    }))};
  const result=cueQuestion('what if we reveal parity',table);
  assert.equal(result.delta,0);
  assert.deepEqual(result.lostDependencies,['North','South']);
  assert.equal(result.canIgnoreTogether,false);
  assert.match(result.answer,/one of these at a time/);
});

test('ambiguity can require three cases even when every pair has a common best move',()=>{
  const data = {actions:['A','B','C'],cues:['Noise'],visible:['Noise'],
    situations:[[0,0,-1],[-1,0,0],[0,-1,0],[0,0,0]].map((scores,i)=>({name:'Room '+i,scores,signals:['hum']}))};
  const result = analyzeCues(data);
  assert.equal(result.playtest.kind,'indistinguishable');
  assert.equal(result.all.gapToPerfect,1);
  assert.equal(result.playtest.cases.length,3);
  assert.deepEqual(result.current.minimalSets,[[]]);
  assert.deepEqual(result.fixed.choices[0].bestActions,['A','B','C']);
  const reduced = analyzeCues({...data,situations:data.situations.slice(0,2)});
  assert.equal(reduced.playtest.kind,'fixed');
  assert.deepEqual(reduced.playtest.actions,['B']);
});

test('input is bounded, inputs stay immutable and exact arithmetic holds at the maximum score',()=>{
  for (const change of [{visible:['unknown']},{actions:['Move','move']},{cues:['']},{extra:true},
    {situations:[]},{situations:Array(65).fill(example.situations[0])}]) {
    assert.throws(()=>cueInputs({...example,...change}),{status:400});
  }
  for (const change of [{signals:['gold']},{weight:0},{scores:[1.5,2]},{scores:[-1000001,0]},{name:'a\nb'},{scores:[1]},{notes:'private'}]) {
    assert.throws(()=>cueInputs({...example,situations:[{...example.situations[0],...change},example.situations[1]]}),{status:400});
  }
  const data = {actions:[...'ABCDEFGH'],cues:[...'abcdefgh'],visible:[...'abcdefgh'],
    situations:Array.from({length:64},(_,i)=>({name:'room'+i,signals:Array(8).fill(String(i)),
      scores:Array.from({length:8},(_,j)=>i%8===j?1000000:-1000000),weight:100000}))};
  const original = structuredClone(data);
  const r=analyzeCues(data);
  assert.equal(r.current.weightedScore,6400000000000);
  assert.equal(r.fixed.weightedScore,-4800000000000);
  assert.equal(r.current.minimalSets.length,8);
  assert.deepEqual(data,original);
});

// Enumerate every assignment of moves to situations independently. Discard
// assignments that respond differently to identical observations.
test('optimal scores and all minimal sets agree with brute force on 120 randomized games',()=>{
  let seed = 193;
  const random = n => {
    seed = (Math.imul(1664525,seed)+1013904223)>>>0;
    return Math.floor(n*seed/4294967296);
  };
  for (let i=0;i<120;i++) {
    const cues = ['signal','bell','texture'];
    const actions = ['Wait','Go','Return'];
    const situations = Array.from({length:5},(_,j)=>({name:'case '+j,
      signals:cues.map(()=>String(random(2))),scores:actions.map(()=>random(7)-3),weight:1+random(4)}));
    const visible = mask=>cues.filter((_,j)=>mask & (1<<j));
    const values = Array(8).fill(-Infinity);
    for(let code=0;code<3**situations.length;code++) {
      const moves = situations.map((_,j)=>Math.floor(code/3**j)%3);
      const total = situations.reduce((s,r,j)=>s+r.weight*r.scores[moves[j]],0);
      for(let mask=0;mask<8;mask++) {
        const legal = situations.every((a,j)=>situations.every((b,k)=>moves[j]===moves[k] ||
          cues.some((_,bit)=>(mask & (1<<bit)) && a.signals[bit] !== b.signals[bit])));
        if (legal) values[mask]=Math.max(values[mask],total);
      }
    }
    const mask = random(8);
    const r=analyzeCues({actions,cues,visible:visible(mask),situations});
    const expected=values.flatMap((value,m)=> (m & mask) === m && value===values[mask] &&
      !values.some((v,n)=>n!==m && (n&m)===n && v===value) ? [visible(m).join(',')] : []);
    assert.equal(r.current.weightedScore,values[mask]);
    assert.equal(r.all.weightedScore,values[7]);
    assert.equal(r.fixed.weightedScore,values[0]);
    assert.deepEqual(r.current.minimalSets.map(s=>s.join(',')).sort(),expected.sort());
    assert.deepEqual(r.changes.map(c=>c.weightedDelta),cues.map((_,bit)=>values[mask^(1<<bit)]-values[mask]));
  }
});

test('the draft and audit see the calculated test without the raw signal values',async()=>{
  const cues = structuredClone(example);
  cues.situations[0].signals[2] = 'private-art-name';
  const requests = [];
  const client = {chat:async req=>{requests.push(req);return mockChat(req);}};
  const result=await runRoast(client,{pitch:'A navigator guides the ferry using a beacon.',context:{cues}});
  assert.ok(requests.every(r=>!r.user.includes('private-art-name')));
  assert.ok(requests.find(r=>r.stage==='draft').user.includes(result.cues.summary));
  assert.deepEqual(JSON.parse(requests.find(r=>r.stage==='audit').user).cues,result.cues);
});
