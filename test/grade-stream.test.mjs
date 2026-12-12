import { test } from 'node:test';
import assert from 'node:assert/strict';
import {streamGrades,runHeader,verifyPrefix} from '../src/grade-stream.mjs';
import {digest} from '../src/release.mjs';

const first={date:'run-1',model:'fixture',records:[{id:'one',state:'succeeded'}]};
const last={...first,records:[...first.records,{id:'two',state:'failed'}]};

test('an append-only grading stream emits each arriving case once with the matching source snapshot',async()=>{
  assert.deepEqual(runHeader(first),runHeader(last));
  const rows=[];
  for await (const {row,source} of streamGrades(first,()=>last,2))
    rows.push([row.id,source.records.length]);
  assert.deepEqual(rows,[['one',1],['two',2]]);
});

test('refuse to resume against a changed answer, shortened snapshot or different engine',async()=>{
  const checkpoint={sourceLength:1,sourceDigest:digest(first)};
  verifyPrefix(last,checkpoint);
  for(const replacement of [{...last,records:[]},{...last,model:'another'},
    {...last,records:[{id:'one',state:'failed'}]}, {...last,date:'run-2'}])
    assert.throws(()=>verifyPrefix(replacement,checkpoint),/replaced/);
  const stream=streamGrades(first,()=>first,2,{idleMs:0});
  await stream.next();
  await assert.rejects(stream.next(),/stalled/);
});
