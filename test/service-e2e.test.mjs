// End-to-end through the real HTTP model adapter: the worker talks to a fake
// OpenAI-compatible provider, so the wire format, stage prompts and context
// threading are exercised exactly as in production.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { openDatabase } from '../src/service/database.mjs';
import { createService } from '../src/service/api.mjs';
import { processNext } from '../src/service/worker.mjs';
import { mockChat } from '../src/mock.mjs';

const brief = { title: 'Last Light', pitch: 'A lighthouse keeper rations the beam through storms.' };

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  return 'http://127.0.0.1:' + server.address().port;
}

function fakeProvider(requests, { broken = () => false, decision } = {}) {
  return createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const [sys, user] = body.messages;
    const stage = sys.content.includes('independent acceptance reader') ? 'audit' : sys.content.includes('structured design state') ? 'extract' :
      sys.content.includes("Greybox's editor") ? 'critic' : body.response_format ? 'draft' : 'followup';
    requests.push({ stage, user: user.content, format: body.response_format });
    let content = broken(stage) ? '{}' : await mockChat({ stage, user: user.content });
    if (decision && stage === 'extract') content = JSON.stringify({ ...JSON.parse(content),decision_tests:[decision] });
    if (decision && stage === 'audit' && JSON.parse(user.content).decisionTests?.length) {
      content = JSON.stringify({ ...JSON.parse(content), coverage:[{ id:0,status:'addressed',passage:'P1.problem',reason:'The finding explains repeated choices.' }] });
    }
    res.end(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
  });
}

test('project lifecycle over the OpenAI-compatible wire format threads playtests into follow-ups and revisions', async t => {
  const requests = [];
  const decision = { anchor:brief.pitch, intended:'Ration the beam to match the storm.', shortcut:'Repeat the same opening every time.', observation:'Record the opening move.' };
  const cfg = { provider: 'custom', baseUrl: await listen(t, fakeProvider(requests,{ decision })), apiKey: 'fixture', model: 'fixture', auditModel:'fixture-auditor', timeoutMs: 3000 };
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const key = db.issue('studio');
  const base = await listen(t, createService(db));
  const api = async (path, body, nonce) => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', ...(nonce ? { 'idempotency-key': nonce } : {}) },
      body: body && JSON.stringify(body) });
    const data = await r.json();
    assert.ok(r.ok, JSON.stringify(data));
    return data;
  };

  const { project } = await api('/v1/projects', brief, 'one');
  await processNext(db, cfg);
  let p = await api('/v1/projects/' + project.id);
  const review = p.revisions[0].review;
  assert.equal(review.state, 'succeeded');
  assert.equal(review.result.provider, 'custom');
  assert.equal(review.result.decisions[0].reviewExcerpt,review.result.output.points[0].problem);
  const choiceUrl = base + '/v1/reviews/' + review.id + '/choice-trials/';
  const record = (id, outcome, index = 0, token = key) => fetch(choiceUrl + id, {
    method:'PUT', headers:{ authorization:'Bearer ' + token,'content-type':'application/json' },
    body:JSON.stringify({ decision:index,outcome }),
  });
  const first = randomUUID();
  assert.equal((await record(first,'shortcut')).status,200);
  assert.equal((await record(first,'shortcut')).status,200);
  assert.equal((await record(first,'intended')).status,200);
  assert.equal((await record(randomUUID(),'unobserved')).status,200);
  assert.equal((await record(first,'shortcut',5)).status,400);
  assert.equal((await record(first,'unknown')).status,400);
  assert.equal((await record(first,'shortcut',0,db.issue('another-studio'))).status,404);
  const measured = await api('/v1/reviews/' + review.id + '/player-decisions');
  assert.deepEqual(measured[0].opportunities,{ intended:1,shortcut:0,other:0,unobserved:1,total:2 });
  const standalone = await api('/v1/playtest/choices',{ intended:1,shortcut:0,other:0,unobserved:1 });
  assert.deepEqual(standalone.assessment,measured[0].assessment);
  assert.deepEqual(standalone.opportunities,measured[0].opportunities);
  const invalidCounts = await fetch(base + '/v1/playtest/choices', { method:'POST',
    headers:{ authorization:'Bearer ' + key,'content-type':'application/json' },
    body:JSON.stringify({ intended:1,shortcut:-1,other:0,unobserved:1 }) });
  assert.equal(invalidCounts.status,400);
  const exported = await fetch(base + '/v1/reviews/' + review.id + '/brief', { headers:{ authorization:'Bearer ' + key } });
  assert.equal(exported.status,200);
  const report = await exported.text();
  assert.ok(report.includes(decision.shortcut));
  assert.match(report,/Recorded opportunities \(2\): 1 intended, 0 shortcut, 0 other, 1 unobserved/);
  const draftFormat = requests.find(r => r.stage === 'draft').format;
  assert.equal(draftFormat.type, 'json_schema');
  assert.equal(draftFormat.json_schema.schema.additionalProperties, false);
  assert.equal(review.usage.promptTokens, review.usage.calls * 10, 'usage is metered from provider responses');
  const models = db.stats().models;
  assert.equal(models.find(m => m.model === 'fixture-auditor').answered, 1);
  assert.equal(models.reduce((sum,m) => sum + m.promptTokens,0), review.usage.promptTokens);

  await api(`/v1/reviews/${review.id}/playtests`, { point: 0, note: 'Three players ran out of fuel.' });
  await api(`/v1/reviews/${review.id}/questions`, { question: 'How should I tune the fuel?' }, 'q1');
  await processNext(db, cfg);
  assert.match(requests.find(r => r.stage === 'followup').user, /Three players/);
  assert.equal(JSON.parse(requests.find(r => r.stage === 'followup').user).decisions[0].shortcut,decision.shortcut);
  assert.deepEqual(JSON.parse(requests.find(r => r.stage === 'followup').user).decisions[0].opportunities,measured[0].opportunities);
  p = await api('/v1/projects/' + project.id);
  assert.match(p.revisions[0].questions[0].result.answer, /Demo response/);
  assert.equal(p.revisions[0].questions[0].question, 'How should I tune the fuel?');
  const recall = await api(`/v1/reviews/${review.id}/questions`, { question:'Show me the player decisions' }, 'recall');
  const recalled = await api('/v1/jobs/' + recall.id);
  assert.equal(recalled.usage.calls,0);
  assert.ok(recalled.result.answer.includes(decision.shortcut));
  assert.match(recalled.result.answer,/1 unobserved/);

  await api(`/v1/projects/${project.id}/revisions`, { ...brief, pitch: brief.pitch + ' Dawn replenishes fuel.' }, 'two');
  await processNext(db, cfg);
  assert.match(requests.filter(r => r.stage === 'extract').at(-1).user, /Three players/);
  assert.match(requests.filter(r => r.stage === 'extract').at(-1).user, /recordedOpportunities/);
  p = await api('/v1/projects/' + project.id);
  assert.equal(p.revisions.length, 2);
  assert.equal(p.revisions[1].review.state, 'succeeded');
  assert.equal(p.revisions[1].playtests.length, 0);
  assert.equal((await api('/v1/projects'))[0].revisions, 2);
});

test('a broken model contract fails the job cleanly and the project can be retried', async t => {
  const requests = [];
  let broken = true;
  const cfg = { provider: 'custom', baseUrl: await listen(t, fakeProvider(requests, { broken: () => broken })), apiKey: 'f', model: 'f', timeoutMs: 3000 };
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const { project, job } = db.createProject('studio', 'n1', { title: 'T', pitch: brief.pitch, context: {}, intensity: 'honest' });
  await processNext(db, cfg);
  const failed = db.get('studio', job.id);
  assert.equal(failed.state, 'failed');
  assert.equal(failed.error, 'model_contract');
  assert.equal(failed.result, null, 'no partial answer is published');
  assert.equal(failed.nextAction.source, 'playtest_guide');
  assert.equal(failed.nextAction.pitch, brief.pitch);
  assert.equal(failed.nextAction.methods.length > 0, true);
  assert.equal(requests.length, 2, 'one retry for malformed output');
  broken = false;
  const retry = db.reviseProject('studio', 'n2', project.id, { title: 'T', pitch: brief.pitch, context: {}, intensity: 'honest' });
  assert.equal(retry.job.state, 'queued');
  await processNext(db, cfg);
  assert.equal(db.get('studio', retry.job.id).state, 'succeeded');
  assert.equal(db.getProject('studio', project.id).revisions.length, 2);
});

test('a sustained upstream outage stops after three attempts and the review still serves its calculations', async t => {
  let calls = 0;
  const upstream = createServer((req,res) => {
    calls++;
    res.writeHead(503, { 'Retry-After':'0.001' });
    res.end('Service unavailable');
  });
  const cfg = { provider:'custom', baseUrl:await listen(t,upstream), apiKey:'fixture', model:'fixture', timeoutMs:3000 };
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const timing = { current:{ earlyMs:10, lateMs:10 }, offsetsMs:[-12,0,7] };
  const { job } = db.createProject('studio', 'outage', { ...brief, context:{ timing }, intensity:'honest' });
  await processNext(db,cfg);
  const failed = db.get('studio',job.id);
  assert.equal(calls,3);
  assert.equal(failed.error,'provider_failed');
  assert.equal(failed.result,null);
  assert.equal(failed.nextAction.worksheetsUrl,'/v1/reviews/' + job.id + '/worksheets');
  assert.equal(db.reviewWorksheets('studio',job.id).timing.current.hit,2);
});

test('the API rejects malformed input before it reaches the queue', async t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const key = db.issue('studio');
  const base = await listen(t, createService(db));
  const post = (body, extra = {}) => fetch(base + '/v1/projects', { method: 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'idempotency-key': 'k', ...extra }, body });
  assert.equal((await post('{')).status, 400);
  assert.equal((await post(JSON.stringify({ ...brief, intensity: 'constructor' }))).status, 400);
  assert.equal((await post(JSON.stringify({ ...brief, title: '' }))).status, 400);
  assert.equal((await post(JSON.stringify(brief), { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await post('a'.repeat(70000))).status, 413);
  assert.equal((await post(JSON.stringify(brief), { 'idempotency-key': 'bad key with spaces' })).status, 400);
  assert.equal(db.listProjects('studio').length, 0);
});
