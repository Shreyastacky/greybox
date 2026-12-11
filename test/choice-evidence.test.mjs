import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { summarizeChoiceCounts } from '../src/choice-evidence.mjs';
import { openDatabase } from '../src/service/database.mjs';
import { createService } from '../src/service/api.mjs';

test('choice evidence keeps missed opportunities in the denominator and limits findings to recorded trials', () => {
  const assess = (intended,shortcut,other,unobserved) => summarizeChoiceCounts({ intended,shortcut,other,unobserved }).assessment;
  assert.equal(assess(0,0,0,0),null);
  const ambiguous = assess(2,3,1,1);
  assert.equal(ambiguous.minShortcutShare,3/7);
  assert.equal(ambiguous.maxShortcutShare,4/7);
  assert.match(ambiguous.finding,/tie is possible/);
  assert.match(assess(3,2,1,1).finding,/Intended actions occurred at least/);
  assert.match(assess(2,3,1,2).finding,/unresolved/);
  assert.match(assess(1,4,1,2).finding,/Shortcuts outnumber/);
  assert.match(assess(4,1,1,2).finding,/Intended actions outnumber/);
  assert.match(assess(1,1,3,0).finding,/equally often/);
  assert.match(assess(0,0,3,0).finding,/outside/);
  assert.match(assess(0,0,0,3).finding,/missed/);
});

test('the standalone choice tally validates counts and serves them without a model worker', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const key = db.issue('test-design-team');
  const server = createService(db);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const post = counts => fetch('http://127.0.0.1:' + server.address().port + '/v1/playtest/choices',{
    method:'POST',headers:{ authorization:'Bearer ' + key,'content-type':'application/json' },body:JSON.stringify(counts),
  });
  const counts = { intended:3,shortcut:5,other:1,unobserved:2 };
  const response = await post(counts);
  assert.equal(response.status,200);
  const { opportunities,assessment } = await response.json();
  assert.deepEqual(opportunities,{ ...counts,total:11 });
  assert.equal(assessment.minShortcutShare,5/11);
  assert.equal(assessment.maxShortcutShare,7/11);
  for (const invalid of [{}, { ...counts,other:-1 },{ ...counts,shortcut:1.5 },{ ...counts,intended:Number.MAX_SAFE_INTEGER }]) {
    assert.equal((await post(invalid)).status,400);
  }
});
