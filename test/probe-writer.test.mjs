import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionProbes } from '../src/decision-probes.mjs';
import { probeRequest,validInstances } from '../src/probe-writer.mjs';
import { runRoast } from '../src/pipeline.mjs';
import { mockChat } from '../src/mock.mjs';

const pitch='One teammate sees the destination. Two friends share a tablet.';
const probes=decisionProbes(pitch);
const spans={B1:'One teammate sees the destination.',B2:'Two friends share a tablet.'};
function response() {
  return {priority:'Check what the driver knows at the handoff.',protect_anchor:'B1',
    experiments:Object.fromEntries(probes.map(({id},i)=>[id,{
      applies:true,anchor:i?'B1':'B2',risk:'The driver might repeat a familiar route.',
      observation:'Record whether the driver turns at the stop named by the teammate.',
      prediction:'The driver might always use the first stop.',
    }]))};
}

test('probe contracts require known anchors and all applicable fields',()=>{
  const schema=probeRequest(probes);
  assert.deepEqual(schema.properties.experiments.required,['shared-device','cooperation']);
  assert.ok(validInstances(response(),probes,spans));
  for (const key of ['risk','prediction','observation','anchor']) {
    const bad=response();
    bad.experiments.cooperation[key]=' ';
    assert.equal(validInstances(bad,probes,spans),false);
  }
  assert.equal(validInstances({...response(),protect_anchor:'constructor'},probes,spans),false);
  assert.equal(validInstances({...response(),experiments:{}},probes,spans),false);
});

test('model observations and server-controlled methods reach the same acceptance audit',async()=>{
  const calls=[];
  const result=await runRoast({chat:async req=>{
    calls.push(req);
    if (req.stage==='draft') return response();
    return mockChat(req);
  }},{pitch});
  assert.deepEqual(calls.map(c=>c.stage),['extract','draft','audit']);
  assert.deepEqual(JSON.parse(calls.at(-1).user).candidate,result.output);
  assert.equal(result.output.protect,spans.B1);
  for(const [i,point] of result.output.points.entries()) {
    assert.equal(point.anchor,i?spans.B1:spans.B2);
    assert.ok(point.cheap_test.includes(probes[i].test));
    assert.match(point.cheap_test,/driver turns/);
    assert.equal(point.fix,probes[i].decide);
    assert.equal(point.tradeoff,probes[i].cost);
  }
});

test('declined probes fall back to the ordinary writer and cannot publish an empty critique',async()=>{
  const calls=[];
  const result=await runRoast({chat:async req=>{
    calls.push(req);
    return mockChat(req);
  }},{pitch});
  const drafts=calls.filter(r=>r.stage==='draft');
  assert.equal(drafts.length,2);
  assert.ok(drafts[0].responseSchema.properties.experiments);
  assert.ok(drafts[1].responseSchema.properties.points);
  assert.ok(result.output.points.length);
  assert.equal(calls.at(-1).stage,'audit');
});
