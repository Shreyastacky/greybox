import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { openDatabase } from '../src/service/database.mjs';
import { createService } from '../src/service/api.mjs';
import { processNext, workerProfile } from '../src/service/worker.mjs';
import { runRoast } from '../src/pipeline.mjs';
import { mockChat } from '../src/mock.mjs';
import { assessRelease, loadSuite, suites, digest, engineDigest } from '../src/release.mjs';
import { answerQuestion } from '../src/discussion.mjs';
import { commitmentIssues, requiredConditions } from '../src/commitments.mjs';
import { auditAnswer } from '../src/quality.mjs';

const pitch = 'Two pilots share one compass and steer through shifting reefs.';
const input = { pitch, context: {} };
const mock = { provider: 'mock' };

test('headless API isolates accounts, replays submissions and uses actual recorded feedback', async t => {
  const db = openDatabase(':memory:', { dailyLimit: 3, pendingLimit: 1 });
  t.after(() => db.close());
  const a = db.issue('studio_a'), b = db.issue('studio_b');
  const server = createService(db);
  server.listen(0, '127.0.0.1'); await once(server,'listening');
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  async function req(path, key = a, data, nonce = 'first', method = data ? 'POST' : 'GET') {
    const r = await fetch('http://127.0.0.1:' + server.address().port + '/v1/' + path, { method,
      headers: { authorization: 'Bearer ' + key, 'idempotency-key': nonce, 'content-type':'application/json' },
      body: data && JSON.stringify(data) });
    return { status:r.status, body:await r.json() };
  }
  assert.equal((await req('reviews','wrong',input)).status,401);
  const submission = await req('reviews',a,input);
  assert.equal(submission.status,202);
  const id = submission.body.id;
  assert.equal((await req('reviews',a,input)).body.id,id);
  assert.equal((await req('reviews',a,{pitch:'A different game.'})).status,409);
  assert.equal((await req('reviews',a,input,'second')).status,429);
  assert.equal((await req('jobs/' + id,b)).status,404);
  assert.equal((await req('reviews/' + id + '/questions',b,{ question:'Why?' })).status,404);
  assert.equal(await processNext(db,mock),true);
  const finished = (await req('jobs/' + id)).body;
  assert.equal(finished.state,'succeeded');
  assert.equal(finished.usage.calls,4);
  assert.ok(finished.result.quality.version);
  assert.equal((await req('reviews',a,input)).status,200);
  assert.equal((await req('reviews/'+id+'/feedback',a,{decision:'testing',note:'Two pilots missed the reef.'},'unused','PUT')).status,200);
  const q = await req('reviews/'+id+'/questions',a,{question:'Which pilot should see the reef?'},'question1');
  await processNext(db,mock);
  assert.match((await req('jobs/'+q.body.id)).body.result.answer,/Demo response/);
  await req('reviews',a,{pitch,previous_review:id},'revision2');
  const claimed = db.claim(3000);
  assert.match(claimed.input.context.notes,/Two pilots missed the reef/);
  assert.equal((await req('reviews',a,input,'fourth')).status,429);
  assert.equal((await req('usage')).body.submissions,3);
  assert.equal((await req('usage',b)).body.submissions,0);
  assert.equal(db.stats().feedback[0].decision,'testing');
  db.revoke('studio_a');
  assert.equal((await req('jobs/'+id)).status,401);
});

test('jobs survive restart, a stale lease cannot publish, repeated worker loss is terminal', async t => {
  const dir = await mkdtemp(join(tmpdir(),'gb-queue-'));
  t.after(() => rm(dir,{recursive:true,force:true}));
  let time = 1000;
  const file = join(dir,'jobs.sqlite');
  const db = openDatabase(file,{now:()=>time});
  const submission = db.submit('t','1','review',null,input);
  const old = db.claim(100);
  db.close();
  time += 101;
  const recovered = openDatabase(file,{now:()=>time});
  try {
    const next = recovered.claim(100);
    assert.equal(next.id,old.id);
    assert.equal(recovered.finish(old,{output:'stale'},null,{}),false);
    assert.equal(recovered.renew(next,300),true);
    time+=200;
    assert.equal(recovered.claim(100),null);
    time+=101;
    assert.equal(recovered.claim(100),null);
    assert.equal(recovered.get('t',submission.id).error,'worker_interrupted');
  } finally { recovered.close(); }
});

test('a repeated semantic defect is withheld and a repair receives the specific objection', async () => {
  const inputs = [];
  const client = { repairModel:'final-editor', chat: async req => {
    inputs.push(req);
    return req.stage === 'audit' ? '{"checks":[],"issues":["The fix removes the two-player premise."]}' : mockChat(req);
  } };
  await assert.rejects(runRoast(client,input), { name:'Error', message:/withheld.*two-player/ });
  assert.equal(inputs.filter(r => r.stage === 'audit').length,3);
  assert.match(inputs.find(r=>r.stage==='repair').user,/fix removes the two-player/);
  assert.deepEqual(inputs.filter(r=>r.model === 'final-editor').map(r=>r.stage), ['repair']);
});

test('fabricated source ids and anchors cannot reach a customer, verified facts come from the catalog', async () => {
  let repair = false;
  const client = { chat:async req => {
    const raw = await mockChat(req);
    if (!['critic','repair'].includes(req.stage)) return raw;
    const value = JSON.parse(raw);
    const p = value.final.points[0];
    repair = req.stage === 'repair';
    p.anchor = repair ? 'share one compass' : 'nonexistent ships';
    p.evidence = { source_id:repair?'ftl-power':'hallucination',game:'FTL: Faster Than Light',lesson:'Consider a visible allocation decision.',
      fact:'made up',url:'https://invalid.example' };
    return JSON.stringify(value);
  }};
  const result = await runRoast(client,input);
  assert.ok(repair);
  assert.equal(result.quality.checks.length,2);
  assert.match(result.quality.checks[0].issues.join(' '),/anchor.*catalog/);
  assert.match(result.output.points[0].evidence.url,/steampowered/);
  assert.match(result.output.points[0].evidence.fact,/ship power/);
});

test('only an ungrounded brief requests more input; follow-ups are audited', async () => {
  const client = { chat:async req => {
    const raw = await mockChat(req);
    if (req.stage === 'extract') return JSON.stringify({...JSON.parse(raw), decision_anchor:null,
      clarification_questions:['What does the player do?']});
    if (req.stage === 'audit') return '{"checks":[],"issues":["It invents a fuel tank."]}';
    return raw;
  } };
  await assert.rejects(runRoast(client,{pitch:'Something cozy.'}),e=>e.questions?.[0]==='What does the player do?');
  await assert.rejects(answerQuestion(client,{critique:{points:[{anchor:'compass',cheap_test:'Try it on paper.'}]}}),/withheld/);
});

test('follow-ups repair a known contradiction before audit and withhold a repeated failure', async () => {
  const condition = 'Both Hindi and English must be playable.';
  const material = { pitch: 'A museum label puzzle.', constraints: { requirements: [condition] } };
  const stages = [];
  let repair = false;
  const client = { chat: async req => {
    stages.push(req.stage);
    const prompt = JSON.parse(req.user);
    if (req.stage === 'audit') {
      assert.deepEqual(prompt.requirements, [{ id: 0, text: condition }]);
      return JSON.stringify({ issues: [], checks: [{ id: 0, preserved: true, reason: 'Both languages stay playable.' }] });
    }
    if (prompt.requiredCorrections.length) {
      assert.match(prompt.requiredCorrections[0], /retain required language support for hindi/);
      if (repair) return 'Time the same puzzle with one pair of players in each language.';
    }
    return 'If onboarding is slow, drop Hindi from the puzzle.';
  } };
  await assert.rejects(answerQuestion(client, material), err => err.checks?.length === 2 && err.issues[0].includes('hindi'));
  assert.deepEqual(stages, ['followup','followup']);
  stages.length = 0;
  repair = true;
  assert.match(await answerQuestion(client, material), /each language/);
  assert.deepEqual(stages, ['followup','followup','audit']);
});

test('the release gate excludes stale, partial and mock benchmarks', () => {
  const gate = assessRelease([{meta:{suite:'pilot',provider:'mock',model:'mock',judgeModel:'mock'},records:[]}]);
  assert.equal(gate.pass,false);
  assert.match(gate.reasons.join(' '),/separate judge.*differs.*incomplete/);
});

test('the gate accepts two complete reports and rejects a missing hard case', () => {
  const reports = suites.map(suite => {
    const data = loadSuite(suite);
    return { meta:{suite,dataset:digest(data),engine:engineDigest(),provider:'fixture',model:'a',judgeModel:'b',intensity:'honest'},
      records:data.map(item=>({id:item.id,mode:'full',score:80,coverage:1,ms:20,generationMs:15,judge:{dubious_references:[]},
        lint:{hard:0},result:{quality:{checks:[{issues:[]}]}}})) };
  });
  assert.equal(assessRelease(reports).pass,true);
  reports[0].meta.reasoningEffort = 'medium';
  assert.match(assessRelease(reports).reasons.join(' '),/reasoning effort/);
  reports[1].meta.reasoningEffort = 'medium';
  assert.equal(assessRelease(reports).pass,true);
  const cfg = {provider:'custom',model:'test'};
  assert.notEqual(workerProfile(cfg),workerProfile({...cfg,reasoningEffort:'medium'}));
  reports[0].records.pop();
  assert.equal(assessRelease(reports).pass,false);
});

test('pilot regressions catch inaccessible fallbacks and a mistaken solo-team assumption', () => {
  const accessibility = 'You play by reading the receipts with a screen reader.';
  const point = {fix:'Use a text log.',cheap_test:'If it fails by Sunday, pivot to a visual-only receipt display.'};
  assert.equal(commitmentIssues({points:[point]},accessibility).length,1);
  assert.equal(commitmentIssues({points:[{...point,cheap_test:'Do not pivot to a visual-only receipt display.'}]},accessibility).length,0);
  const simulation={fix:'Add receipt readback.',cheap_test:'Observe if a blindfolded tester can track receipt state using speech synthesis.'};
  assert.match(commitmentIssues({points:[simulation]},accessibility)[0],/target reader/);
  const badTeam = {fix:'Solo, 5 weekends: full localization is off the table.',cheap_test:'Test one room.'};
  assert.equal(commitmentIssues({points:[badTeam]},'A bilingual puzzle.',{team:'Two students'}).length,1);
  assert.equal(commitmentIssues({points:[badTeam]},'A bilingual puzzle.',{team:'Solo'}).length,0);
  const translation = {fix:'Test a bilingual label.',cheap_test:'If it breaks, cut Hindi from the puzzle logic entirely.'};
  assert.match(commitmentIssues({points:[translation]},'Each room must work in English and Hindi.')[0],/retain required language/);
  assert.equal(commitmentIssues({points:[translation]},'Hindi is an optional stretch goal.').length,0);
  const undoPitch='You can undo any move. Read the receipts with a screen reader.';
  const fixed=requiredConditions(undoPitch,{},['Two students']);
  assert.ok(fixed.some(r=>r.includes('undo any move')));
  assert.ok(fixed.some(r=>r.includes('screen reader')));
  assert.match(commitmentIssues({points:[{fix:'Limit the undo stack to exactly three moves.',cheap_test:'Try a puzzle.'}]},undoPitch)[0],/unlimited undo/);
});

test('a tunable display limit cannot silently become an undo limit or require a speculative technology', () => {
  const pitch = 'You can undo any move. Read the receipts with a screen reader.';
  const check = (fix,cheap_test) => commitmentIssues({points:[{fix,cheap_test}]},pitch);
  assert.match(check('Limit undo to precisely the three actions visible on the current receipt.','Try one room.')[0],/unlimited undo/);
  assert.match(check('Keep the receipt.','Give one group infinite undo and one group a 3-undo limit.')[0],/unlimited undo/);
  assert.deepEqual(check('Remove the 3-undo limit.','Do not cap undo to three.'),[]);
  assert.match(check('Do not limit the text. Limit undo to three moves.','Try both.')[0],/unlimited undo/);
  const verdict = 'The core mechanic relies on natural language parsing that two students cannot build in five weekends.';
  assert.match(commitmentIssues({verdict,points:[]},'Rewrite a label.')[0],/technical implementation/);
  assert.deepEqual(commitmentIssues({verdict,points:[]},'Use natural language parsing.'),[]);
  assert.deepEqual(commitmentIssues({verdict:'If this requires NLP, test it first.',points:[]},'Rewrite a label.'),[]);
});

test('a requirement violation blocks acceptance even when the auditor reports no general issues', async () => {
  const requirements=['Both languages must support the full puzzle.'];
  const responses=[{checks:[],issues:[]},{checks:[{id:0,preserved:false,reason:'The test drops Hindi.'}],issues:[]}];
  const client={auditModel:'design-reader',chat:async req=>{
    assert.equal(req.model,'design-reader');
    assert.deepEqual(JSON.parse(req.user).requirements,requirements.map((text,id)=>({text,id})));
    return JSON.stringify(responses.shift());
  }};
  const issues=await auditAnswer(client,{requirements});
  assert.equal(responses.length,0);
  assert.match(issues[0],/drops Hindi/);
});

test('worker replay shares the original request budget and preserves model usage', () => {
  let time=0;
  const db=openDatabase(':memory:',{now:()=>time});
  try {
    const record=db.submit('t','budget','review',null,input);
    const first=db.claim(20);
    const {seq}=db.reserveCall(first,'extract',2);
    db.recordUsage(first,seq,{prompt_tokens:40,completion_tokens:10});
    db.recordUsage(first,seq,{prompt_tokens:999});
    time=21;
    const second=db.claim(20);
    assert.equal(db.reserveCall(first,'draft',2).error,'lease_lost');
    assert.equal(db.reserveCall(second,'extract',2).seq,2);
    assert.equal(db.reserveCall(second,'draft',2).error,'model_budget');
    db.finish(second,null,'model_budget',{});
    const usage=db.get('t',record.id).usage;
    assert.deepEqual(usage,{providerAttempts:2,calls:1,promptTokens:40,completionTokens:10});
    assert.equal(db.usage('t').completionTokens,10);
  } finally {db.close();}
});

test('a clarified pitch can continue from a needs-input job', () => {
  const db=openDatabase(':memory:');
  try {
    const first=db.submit('t','vague','review',null,{pitch:'Cozy.'});
    db.finish(db.claim(10000),{questions:['What does a player do?']},null,{});
    assert.equal(db.get('t',first.id).state,'needs_input');
    assert.equal(db.submit('t','clarified','review',first.id,input).state,'queued');
    assert.throws(()=>db.submit('t','q','question',first.id,{question:'Why?'}),{status:409});
  } finally {db.close();}
});

test('model rollouts and demo workers cannot silently consume each other’s jobs', () => {
  const db=openDatabase(':memory:');
  try {
    const id=db.submit('studio','one','review',null,input,'live-v1').id;
    assert.equal(db.claim(1000,'demo'),null);
    assert.equal(db.claim(1000,'live-v2'),null);
    assert.equal(db.claim(1000,'live-v1').id,id);
    const old=db.submit('studio','two','review',null,input).id;
    assert.equal(db.bindLegacyQueue('live-v2'),1);
    assert.equal(db.claim(1000,'live-v2').id,old);
  } finally {db.close();}
});

test('operators can diagnose a withheld review without publishing a failed candidate', () => {
  const db=openDatabase(':memory:');
  try {
    const id=db.submit('studio','diagnostics','review',null,input).id;
    const detail={issues:['The proposed fallback removes a required access mode.'],passes:[]};
    assert.equal(db.finish(db.claim(1000),null,'quality_withheld',{},detail),true);
    assert.deepEqual(db.diagnose(id).detail,detail);
    const record=db.get('studio',id);
    assert.equal(record.result,null);
    assert.equal(record.error,'quality_withheld');
    assert.equal(Object.hasOwn(record,'detail'),false);
  } finally {db.close();}
});

test('a stalled provider times out, and exceeding the provider-call budget publishes no candidate', async t => {
  const db = openDatabase(':memory:');
  t.after(()=>db.close());
  let stall = true;
  const server = createServer(async (req,res) => {
    if (stall) return;
    for await (const _ of req) { /* consume body */ }
    res.end(JSON.stringify({choices:[{message:{content:'{}'}}]}));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const cfg = {provider:'custom',baseUrl:'http://127.0.0.1:'+server.address().port,model:'fixture',apiKey:'test',timeoutMs:10000};
  const first=db.submit('t','one','review',null,input);
  await processNext(db,cfg,{deadlineMs:100});
  assert.equal(db.get('t',first.id).error,'deadline');
  stall = false;
  const second=db.submit('t','two','review',null,input);
  await processNext(db,cfg,{maxAttempts:1});
  const r=db.get('t',second.id);
  assert.equal(r.error,'model_budget');
  assert.equal(r.result,null);
  assert.equal(r.usage.providerAttempts,1);
});
