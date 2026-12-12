import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pairedPlaytest } from '../src/paired-playtest.mjs';
import { playtestMethods } from '../src/playtest-methods.mjs';

test('paired bounds match exhaustive completions in both trial orders', () => {
  const choices = ['A','B',null];
  for (const order of ['AB','BA']) for (const first of choices) for (const second of choices) {
    const outcomes = [];
    for (const a of ['A','B']) for (const b of ['A','B']) {
      if ((first === null || a === first) && (second === null || b === second)) outcomes.push(Number(a+b === order));
    }
    const result = pairedPlaytest({pairs:[{order,first,second}]});
    assert.equal(result.minimumBothCorrect,Math.min(...outcomes));
    assert.equal(result.maximumBothCorrect,Math.max(...outcomes));
    assert.equal(Object.values(result.counts).reduce((x,y)=>x+y),1);
    assert.match(result.summary,/Reverse the order/);
  }
});

test('paired results expose fixed sequences and missing observations without assuming causation', () => {
  const pairs = ['AB','BA'].map(order => ({order,first:'A',second:'B'}));
  const result = pairedPlaytest({pairs});
  assert.equal(result.byOrder.AB.bothCorrect,1);
  assert.equal(result.byOrder.BA.bothCorrect,0);
  assert.equal(result.counts.bothReversed,1);
  assert.match(result.summary,/cannot establish/);
  for (const bad of [[],Array(1001).fill(pairs[0]),[null],[{...pairs[0],first:''}],[{...pairs[0],order:'AA'}],
    [{order:'BA',first:'B'}],[{...pairs[0],name:'private'}]]) {
    assert.throws(() => pairedPlaytest({pairs:bad}),{status:400});
  }
});

test('playtest methods preserve roles and separate access from puzzle difficulty', () => {
  assert.match(playtestMethods('Cooperative public matchmaking',{}, {supplyCovered:true})[0],/final move changed/);
  const tests = playtestMethods('Navigate a puzzle by screen reader.');
  assert.equal(tests.length,2);
  assert.ok(tests.some(t=>t.includes('announced change')));
  assert.ok(tests.some(t=>t.includes('decisive clue')));
});
