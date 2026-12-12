import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { openDatabase } from '../src/service/database.mjs';
import { createService } from '../src/service/api.mjs';
import { processNext } from '../src/service/worker.mjs';

const mock = { provider: 'mock' };
const webRoot = fileURLToPath(new URL('../web/', import.meta.url));

test('a brief alone produces a private local guide without a job, nonce or model',async t=>{
  const {base,db}=await start(t);
  const api=client(base,{authorization:'Bearer '+db.issue('guide')});
  const path='/v1/playtest/guide';
  const body={pitch:'Each turn the pilot and teammate share a controller. Take turns passing one controller.'};
  assert.equal((await client(base,{})(path,{body})).status,401);
  const result=await api(path,{body});
  assert.equal(result.status,200);
  assert.deepEqual(result.body.probes.map(p=>p.id),['shared-device','cooperation']);
  const text=await api(path+'?format=txt',{body});
  assert.match(text.headers.get('cache-control'),/no-store/);
  assert.match(text.body,/rotations on one device/);
  assert.match(text.body,/Player prediction/);
  assert.equal((await api(path+'?format=html',{body})).status,400);
  assert.equal((await api(path,{body:{pitch:'  '}})).status,400);
  assert.equal(db.claim(6000),null);
  const queued=await api('/v1/reviews',{nonce:'guided',body});
  assert.deepEqual((await api('/v1/reviews/'+queued.body.id+'/worksheets')).body.guide,result.body);
});
const brief = { title: 'Last Light', pitch: 'Each night you steer a lighthouse beam between two reefs. Every rescue burns fuel you need until dawn.',
  context: { team: 'Solo', timeline: 'Six weekends' }, intensity: 'brutal' };

async function start(t, options = {}) {
  const db = openDatabase(':memory:', { dailyLimit: 20, pendingLimit: 3 });
  const server = createService(db, null, { webRoot, identity: { provider: 'mock', model: 'mock' }, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  t.after(() => db.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  return { db, base, port: server.address().port };
}

function client(base, headers) {
  return async (path, { method, body, nonce, extra = {} } = {}) => {
    const r = await fetch(base + path, { method: method ?? (body ? 'POST' : 'GET'), redirect: 'manual',
      headers: { ...headers, ...(body ? { 'content-type': 'application/json' } : {}), ...(nonce ? { 'idempotency-key': nonce } : {}), ...extra },
      body: body && JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, headers: r.headers, body: text && r.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text };
  };
}

test('projects: create, replay, review, playtest, revise with carried-forward evidence, tenant isolation', async t => {
  const { db, base } = await start(t);
  const a = client(base, { authorization: 'Bearer ' + db.issue('studio_a') });
  const b = client(base, { authorization: 'Bearer ' + db.issue('studio_b') });

  const created = await a('/v1/projects', { body: brief, nonce: 'p1' });
  assert.equal(created.status, 202);
  assert.equal(created.headers.get('location'), '/v1/jobs/' + created.body.job.id);
  const id = created.body.project.id;
  const replay = await a('/v1/projects', { body: brief, nonce: 'p1' });
  assert.equal(replay.body.project.id, id);
  assert.equal(replay.body.job.id, created.body.job.id);
  assert.equal((await a('/v1/projects', { body: { ...brief, pitch: 'Something else entirely.' }, nonce: 'p1' })).status, 409);
  assert.equal((await a('/v1/projects')).body.length, 1, 'a replay must not create a second project');

  // A revision cannot start while the first review is still queued.
  assert.equal((await a(`/v1/projects/${id}/revisions`, { body: brief, nonce: 'early' })).status, 409);
  assert.equal(await processNext(db, mock), true);

  const project = (await a('/v1/projects/' + id)).body;
  assert.equal(project.revisions.length, 1);
  const [r1] = project.revisions;
  assert.equal(r1.review.state, 'succeeded');
  assert.equal(r1.brief.pitch, brief.pitch);
  assert.equal(r1.brief.intensity, 'brutal');
  assert.ok(r1.review.result.design.fantasy, 'the Idea Card needs the extracted design');
  const summary = (await a('/v1/projects')).body[0];
  assert.equal(summary.latest.state, 'succeeded');
  assert.ok(summary.latest.verdict);
  assert.deepEqual(summary.latest.impacts, r1.review.result.output.points.map(p => p.impact));

  const reviewId = r1.review.id;
  assert.equal((await a(`/v1/reviews/${reviewId}/playtests`, { body: { point: 7, note: 'x' } })).status, 400);
  const note = await a(`/v1/reviews/${reviewId}/playtests`, { body: { point: 0, note: 'Testers stopped thinking by run 2.' } });
  assert.equal(note.status, 201);
  assert.equal((await a(`/v1/reviews/${reviewId}/feedback`, { method: 'PUT', body: { decision: 'testing', note: 'Running the dice test.' } })).status, 200);

  // Tenant B can see none of it.
  assert.equal((await b('/v1/projects/' + id)).status, 404);
  assert.equal((await b(`/v1/reviews/${reviewId}/playtests`, { body: { point: 0, note: 'x' } })).status, 404);
  assert.equal((await b('/v1/projects')).body.length, 0);

  const revised = await a(`/v1/projects/${id}/revisions`, { body: { ...brief, title: 'Last Light II' }, nonce: 'r2' });
  assert.equal(revised.status, 202);
  assert.equal(revised.body.project.title, 'Last Light II');
  const claimed = db.claim(5000);
  assert.equal(claimed.id, revised.body.job.id);
  assert.match(claimed.input.context.notes, /Testers stopped thinking by run 2/);
  assert.match(claimed.input.context.notes, /Running the dice test/);
  db.finish(claimed, { provider: 'mock', model: 'mock', output: r1.review.result.output, design: r1.review.result.design, quality: {} }, null, {});

  const after = (await a('/v1/projects/' + id)).body;
  assert.equal(after.revisions.length, 2);
  assert.equal(after.revisions[1].brief.carriedForward, true);
  assert.equal(after.revisions[0].playtests[0].note, 'Testers stopped thinking by run 2.');
  assert.equal(after.revisions[0].feedback.decision, 'testing');

  assert.equal((await a('/v1/projects/' + id, { method: 'PATCH', body: { archived: true } })).body.archived, true);
  assert.equal((await a('/v1/projects')).body.length, 0);
  assert.equal((await a('/v1/projects?archived=1')).body.length, 1);
  assert.equal((await a(`/v1/projects/${id}/revisions`, { body: brief, nonce: 'r3' })).status, 409);
  assert.equal(db.stats().projects.playtests, 1);
});

test('both review routes serialize revisions and replays preserve subsequent project edits', async t => {
  const { db, base } = await start(t);
  const api = client(base, { authorization: 'Bearer ' + db.issue('studio') });
  const first = await api('/v1/projects', { nonce: 'create', body: brief });
  const project = '/v1/projects/' + first.body.project.id;
  const revise = project + '/revisions';
  const linked = { pitch: brief.pitch, previous_review: first.body.job.id };
  await processNext(db, mock);
  assert.equal((await api(revise, { nonce: 'create', body: brief })).status, 409);

  const second = await api('/v1/reviews', { nonce: 'integration', body: linked });
  assert.equal(second.status, 202);
  assert.equal((await api(project)).body.title, brief.title);
  assert.equal((await api(revise, { nonce: 'next', body: brief })).status, 409);
  assert.equal((await api('/v1/reviews', { nonce: 'again', body: linked })).status, 409);
  await processNext(db, mock);
  assert.equal((await api('/v1/reviews', { nonce: 'stale', body: linked })).status, 409);
  const third = await api(revise, { nonce: 'next', body: brief });
  assert.equal(third.status, 202);
  await processNext(db, mock);

  const edited = await api(project, { method: 'PATCH', body: { title: 'Playtest build', archived: true } });
  const replay = await api(revise, { nonce: 'next', body: brief });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.job.id, third.body.job.id);
  assert.deepEqual(replay.body.project, edited.body);
  assert.equal((await api('/v1/reviews', { nonce: 'integration', body: linked })).body.id, second.body.id);
  assert.equal((await api('/v1/reviews', { nonce: 'archived', body: { ...linked, previous_review: third.body.job.id } })).status, 409);
  assert.equal(db.usage('studio').submissions, 3);
});

test('a follow-up receives the eight most recent observations while the project retains every note', async t => {
  const db = openDatabase(':memory:', { now: () => 1000 });
  t.after(() => db.close());
  const { project, job } = db.createProject('studio', 'create', brief);
  await processNext(db, mock);
  const notes = Array.from({ length: 12 }, (_, i) => 'Playtest ' + i);
  for (const note of notes) db.addPlaytest('studio', job.id, 0, note);
  const question = db.submit('studio', 'ask', 'question', job.id, { question: 'Which risk should I retest?' });
  const pending = db.claim(5000);
  assert.deepEqual(pending.input.playtests.map(p => p.observed), notes.slice(-8));
  const { seq } = db.reserveCall(pending, 'followup', 12);
  db.recordUsage(pending, seq, { prompt_tokens: 7, completion_tokens: 3 });
  const [revision] = db.getProject('studio', project.id).revisions;
  assert.deepEqual(revision.playtests.map(p => p.note), notes);
  assert.deepEqual(revision.review, db.get('studio', job.id));
  assert.deepEqual(revision.questions, [{ ...db.get('studio', question.id), question: pending.input.question }]);
});

test('cue tests survive inference outages and calculated follow-ups preserve the original rule table', async t => {
  const {base,db}=await start(t);
  const api=client(base,{authorization:'Bearer '+db.issue('ferries')});
  const other=client(base,{authorization:'Bearer '+db.issue('different')});
  const cues=JSON.parse(readFileSync(new URL('../examples/co-op-signals.json',import.meta.url)));
  const preview=await api('/v1/cues',{body:cues});
  assert.equal(preview.status,200);
  assert.equal(preview.body.current.weightedScore,120);
  assert.equal((await api('/v1/cues',{body:{...cues,visible:['unknown']}})).status,400);
  const body={title:'Ferry',pitch:'The navigator guides a ferry using a beacon.',context:{cues}};
  const {body:job}=await api('/v1/reviews',{body,nonce:'initial'});
  const path='/v1/reviews/'+job.id;
  assert.deepEqual((await api(path+'/worksheets')).body.cues,preview.body);
  assert.equal((await other(path+'/worksheets')).status,404);
  db.finish(db.claim(3000),null,'provider_failed',{calls:0});
  assert.deepEqual((await api(path+'/worksheets')).body.cues,preview.body);
  const {body:retry}=await api('/v1/reviews',{body,nonce:'retry'});
  await processNext(db,mock);
  const review='/v1/reviews/'+retry.id;
  const plan=(await api(review+'/playtest-plan')).body;
  assert.deepEqual(plan.cueTrials.trials.map(t=>t.bestActions),[['Left'],['Right']]);
  assert.deepEqual(plan.cueTrials.trials[0].show,[{cue:'Navigator call',signal:'west'},{cue:'Beacon',signal:'gold'}]);
  const text=(await api(review+'/playtest-plan?format=txt')).body;
  assert.match(text,/Navigator call = east/);
  assert.ok(!text.split('Round 3')[0].includes('Auto arrow ='));
  assert.match(text,/Auto arrow = left/);
  assert.deepEqual(plan.cueTrials.repeats.map(c=>c.visible),[['Beacon'],['Beacon','Auto arrow']]);
  assert.deepEqual((await api(path+'/worksheets')).body.cueTrials,plan.cueTrials);
  const ask=(question,nonce)=>api(review+'/questions',{nonce,body:{question}});
  const saved=await ask('Which cues matter?','recall');
  assert.equal(saved.body.result.answer,preview.body.summary);
  const alt=await ask('What if we reveal Auto arrow?','candidate');
  assert.equal(alt.status,200);
  assert.equal(alt.body.usage.calls,0);
  assert.deepEqual(alt.body.result.lostDependencies,['Navigator call','Beacon']);
  assert.equal((await ask('What if we hide Navigator call?','without')).body.result.delta,-48);
  const trials=JSON.parse(readFileSync(new URL('../examples/co-op-trials.json',import.meta.url)));
  const measured=await api('/v1/cues/playtest',{body:{cues,trials}});
  assert.equal(measured.status,200);
  const log={point:0,trials,visible:plan.cueTrials.visible};
  assert.equal((await other(review+'/playtests',{body:log})).status,404);
  for (const bad of [{session:{}},{note:'x'},{pairs:[]},{cohort:{}},{cues},{visible:['missing']}])
    assert.equal((await api(review+'/playtests',{body:{...log,...bad}})).status,400);
  const savedReplay=await api(review+'/playtests',{body:log});
  assert.equal(savedReplay.status,201);
  assert.deepEqual(savedReplay.body.replay,measured.body);
  assert.equal(savedReplay.body.note,measured.body.summary);
  const exported=(await api(review+'/brief')).body;
  assert.ok(exported.includes(measured.body.summary));
  assert.ok(exported.includes(preview.body.summary));
  assert.ok(exported.includes(alt.body.result.answer));
  assert.deepEqual((await api(review+'/worksheets')).body.cues,preview.body);
  assert.equal((await ask('Should we add a new role?','advice')).status,202);
  const material=db.claim(3000).input;
  assert.equal(material.playtests[0].observed,measured.body.summary);
  assert.ok(!JSON.stringify(material).includes('East at dusk'));
  assert.equal(material.constraints.cues,undefined);
  assert.equal(material.cues.summary,preview.body.summary);
});

test('strategy preview survives review, export and zero-call recall', async t => {
  const { base, db } = await start(t);
  const api = client(base, { authorization: 'Bearer ' + db.issue('studio') });
  const strategy = JSON.parse(readFileSync(new URL('../examples/mining-routes.json', import.meta.url)));
  const preview = await api('/v1/strategy', { body: strategy });
  assert.equal(preview.status, 200);
  assert.deepEqual(preview.body.unlock.actions, ['Crystal vein']);
  const created = await api('/v1/projects', { nonce: 'strategy', body: { ...brief, context: { ...brief.context, strategy } } });
  assert.equal(created.status, 202);
  await processNext(db, mock);
  const id = created.body.job.id;
  assert.deepEqual(db.get('studio', id).result.strategy.openings, preview.body.openings);
  const exported = await api('/v1/reviews/' + id + '/brief');
  assert.ok(exported.body.includes(preview.body.summary));
  const reply = await api('/v1/reviews/' + id + '/questions', { nonce: 'recall', body: { question: 'Show me the player strategy' } });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.result.answer, preview.body.summary);
  assert.equal(reply.body.usage.providerAttempts, 0);
  const question = 'What if Deep vault succeeds 20% of the time?';
  const standalone = await api('/v1/strategy/question', { body: { strategy, question } });
  assert.equal(standalone.status, 200);
  assert.deepEqual(standalone.body.candidate.currency.actions, ['Crystal vein']);
  assert.ok(Math.abs(standalone.body.delta.unlockPercentagePoints + 4.5) < 1e-10);
  assert.equal(standalone.body.candidate.observations, null);
  const variant = await api('/v1/reviews/' + id + '/questions', { nonce: 'route-change', body: { question } });
  assert.equal(variant.status, 200);
  assert.equal(variant.body.result.answer, standalone.body.answer);
  assert.equal(variant.body.usage.providerAttempts, 0);
  assert.deepEqual(db.get('studio', id).result.strategy.input, strategy);
  const revisedExport = await api('/v1/reviews/' + id + '/brief');
  assert.ok(revisedExport.body.includes(question));
  assert.ok(revisedExport.body.includes(standalone.body.answer));
  assert.ok(!revisedExport.body.includes('Show me the player strategy'));
});

test('saved decision replays carry only the summary into the next revision',async t=>{
  const {base,db}=await start(t);
  const api=client(base,{authorization:'Bearer '+db.issue('testers')});
  const other=client(base,{authorization:'Bearer '+db.issue('different')});
  const input=JSON.parse(readFileSync(new URL('../examples/decision-replay.json',import.meta.url)));
  const preview=await api('/v1/playtest/decisions',{body:input});
  assert.equal(preview.status,200);
  const {body:project}=await api('/v1/projects',{body:brief,nonce:'start'});
  await processNext(db,mock);
  const path='/v1/reviews/'+project.job.id;
  const body={...input,point:0,note:'The target is the lit reef.'};
  const save=path+'/playtests';
  assert.equal((await other(save,{body})).status,404);
  assert.equal((await api(save,{body:{...body,trials:[]}})).status,400);
  const recorded=await api(save,{body});
  assert.equal(recorded.status,201);
  assert.deepEqual(recorded.body.replay,preview.body);
  const recall=await api(path+'/questions',{body:{question:'Show my playtest notes'},nonce:'saved'});
  assert.equal(recall.body.usage.calls,0);
  assert.ok(recall.body.result.answer.includes(preview.body.summary));
  assert.ok((await api(path+'/brief')).body.includes(recorded.body.note));
  await api('/v1/projects/'+project.project.id+'/revisions',{body:brief,nonce:'revision'});
  const notes=db.claim(6000).input.context.notes;
  assert.ok(notes.includes(preview.body.summary));
  assert.ok(!notes.includes('"won"'));
});

test('paired observations travel into a team brief, local recall and revision without the raw rows', async t => {
  const { base,db } = await start(t);
  const api = client(base,{ authorization:'Bearer ' + db.issue('paired') });
  const input = JSON.parse(readFileSync(new URL('../examples/paired-choices.json',import.meta.url)));
  const preview = await api('/v1/playtest/pairs',{body:input});
  assert.equal(preview.status,200);
  assert.equal(preview.body.minimumBothCorrect,2);
  assert.equal(preview.body.maximumBothCorrect,3);
  const {body:project} = await api('/v1/projects',{body:brief,nonce:'paired'});
  await processNext(db,mock);
  const path = '/v1/reviews/'+project.job.id;
  const body = {...input,point:0,note:'A is left reef, B is right reef.'};
  const saved = await api(path+'/playtests',{body});
  assert.equal(saved.status,201);
  assert.deepEqual(saved.body.paired,preview.body);
  assert.equal((await api(path+'/playtests',{body:{...body,cohort:{}}})).status,400);
  const recall = await api(path+'/questions',{body:{question:'Show my playtest notes'},nonce:'notes'});
  assert.equal(recall.body.usage.calls,0);
  assert.ok(recall.body.result.answer.includes(preview.body.summary));
  assert.ok((await api(path+'/brief')).body.includes(saved.body.note));
  await api('/v1/projects/'+project.project.id+'/revisions',{body:brief,nonce:'again'});
  const notes = db.claim(1000).input.context.notes;
  assert.ok(notes.includes(preview.body.summary));
  assert.ok(!notes.includes('"first"'));
});

test('the moderator can retrieve each accepted test with its observations, without another model call',async t => {
  const { base,db } = await start(t);
  const api = client(base,{ authorization:'Bearer ' + db.issue('facilitator') });
  const other = client(base,{ authorization:'Bearer ' + db.issue('another') });
  const {body:project} = await api('/v1/projects',{nonce:'first',body:brief});
  const path = '/v1/reviews/'+project.job.id;
  assert.notEqual((await api(path+'/playtest-plan')).status,200);
  await processNext(db,mock);
  await api(path+'/playtests',{body:{point:0,note:'Three testers followed the first cue.'}});
  const result = db.get('facilitator',project.job.id).result;
  const plan = await api(path+'/playtest-plan');
  assert.equal(plan.status,200);
  assert.equal(plan.body.demo,true);
  assert.equal(plan.body.cards.length,result.output.points.length);
  const card = plan.body.cards[0];
  assert.equal(card.instructions,result.output.points[0].cheap_test);
  assert.deepEqual(card.observations,['Three testers followed the first cue.']);
  const printed = await api(path+'/playtest-plan?format=txt');
  assert.match(printed.headers.get('content-disposition'),/greybox-playtest.txt/);
  assert.match(printed.body,/Three testers followed/);
  assert.ok(printed.body.includes(card.instructions.split('\n')[0]));
  assert.equal((await api(path+'/playtest-plan?format=html')).status,400);
  assert.equal((await other(path+'/playtest-plan?format=txt')).status,404);
  const reply = await api(path+'/questions',{nonce:'ask',body:{question:'Show me the playtest for risk 1'}});
  assert.equal(reply.body.usage.providerAttempts,0);
  assert.ok(reply.body.result.answer.includes(card.instructions));
  const session = { expected:'A safe crossing.',action:'Lit the west reef.',outcome:'Ran out of fuel before dawn.',
    uncertainty:'May have missed the fuel display.',next:'Try the same crossing once more.' };
  for (const body of [{session:{...session,outcome:''}},{session:{...session,name:'private'}},{session,note:'Duplicate'}]) {
    assert.equal((await api(path+'/playtests',{body:{point:0,...body}})).status,400);
  }
  const saved = await api(path+'/playtests',{body:{point:0,session}});
  assert.equal(saved.status,201);
  assert.match(saved.body.note,/Observed outcome — Ran out of fuel/);
  assert.match(saved.body.note,/Team proposal — Try the same crossing/);
  assert.deepEqual((await api(path+'/playtest-plan')).body.cards[0].observations,[...card.observations,saved.body.note]);
  assert.ok((await api(path+'/brief')).body.includes(saved.body.note));
  await api('/v1/projects/'+project.project.id+'/revisions',{body:brief,nonce:'next'});
  assert.ok(db.claim(1000).input.context.notes.includes(session.outcome));
});

test('matchmaking works before inference and replays new policies locally without leaking raw arrivals', async t => {
  const { base,db } = await start(t);
  const api = client(base,{ authorization:'Bearer ' + db.issue('queue-studio') });
  const sample = JSON.parse(readFileSync(new URL('../examples/queue-replay.json',import.meta.url)));
  const preview = await api('/v1/matchmaking',{ body:sample });
  assert.equal(preview.status,200);
  assert.deepEqual(preview.body.gained,[2,5,6]);
  const { body:project } = await api('/v1/projects',{nonce:'queue',body:{...brief,context:{matchmaking:sample}}});
  const path = '/v1/reviews/'+project.job.id;
  const queued = await api(path+'/worksheets');
  assert.equal(queued.body.state,'queued');
  assert.deepEqual(queued.body.matchmaking,{kind:'replay',...preview.body});
  const outsider = client(base,{ authorization:'Bearer ' + db.issue('other-team') });
  assert.equal((await outsider(path+'/worksheets')).status,404);
  await processNext(db,mock);
  const ask = (question,nonce) => api(path+'/questions',{nonce,body:{question}});
  const recalled = await ask('Show me the queue replay','replay');
  assert.equal(recalled.body.result.answer,preview.body.summary);
  assert.equal(recalled.body.usage.providerAttempts,0);
  const merged = await ask('What if we combine the queues?','merged');
  assert.deepEqual(merged.body.result.lost,[3]);
  const timeout = await ask('What if the queue timeout is 30 seconds?','timeout');
  assert.equal(timeout.body.result.candidate.pooling,'separate');
  assert.equal(timeout.body.result.candidate.timeoutSeconds,30);
  assert.equal(timeout.body.usage.calls,0);
  assert.ok((await api(path+'/brief')).body.includes(timeout.body.result.answer));
  assert.deepEqual((await api(path+'/worksheets')).body.matchmaking,queued.body.matchmaking);
  await ask('Should we add more modes?','advice');
  const input = db.claim(1000).input;
  assert.equal(input.constraints.matchmaking,undefined);
  assert.equal(input.matchmaking.summary,preview.body.summary);
});

test('a failed review still offers a usable sparse-queue experiment without invented results',async t => {
  const { base,db } = await start(t);
  const api = client(base,{ authorization:'Bearer ' + db.issue('sparse-queue') });
  const pitch = 'Two strangers solve mazes together via public matchmaking with a small launch population.';
  const {body:job} = await api('/v1/reviews',{nonce:'sparse',body:{pitch}});
  const first = await api('/v1/reviews/'+job.id+'/worksheets');
  assert.equal(first.body.state,'queued');
  assert.equal(first.body.guide.source,'playtest_guide');
  const claimed = db.claim(60000);
  db.finish(claimed,null,'provider_failed',{calls:0});
  const failed = await api('/v1/jobs/'+job.id);
  const fallback = failed.body.nextAction;
  assert.equal(failed.body.state,'failed');
  assert.deepEqual(first.body.guide.methods,fallback.methods);
  assert.match(fallback.methods[0],/Stagger independent arrivals/);
  const worksheet = (await api(fallback.worksheetsUrl)).body.matchmaking;
  assert.deepEqual(worksheet,{ kind:'collection',summary:fallback.methods[0] });
});

test('recorded timing replays identically through the HTTP worksheet, review export and local recall', async t => {
  const { base, db } = await start(t);
  const api = client(base, { authorization:'Bearer ' + db.issue('rhythm-studio') });
  const body = JSON.parse(readFileSync(new URL('../examples/rhythm-timing.json', import.meta.url)));
  const preview = await api('/v1/timing', { body });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.candidate.rescued, 6);
  const { body:project } = await api('/v1/projects', { nonce:'timing', body:{ ...brief, context:{ timing:body } } });
  const path = '/v1/reviews/' + project.job.id;
  const immediate = await api(path + '/worksheets');
  assert.equal(immediate.body.state, 'queued');
  assert.equal(immediate.body.timing.candidate.rescued, 6);
  const outsider = client(base, { authorization:'Bearer ' + db.issue('other-studio') });
  assert.equal((await outsider(path + '/worksheets')).status, 404);
  await processNext(db,mock);
  assert.deepEqual((await api(path + '/worksheets')).body.timing, immediate.body.timing);
  assert.ok((await api(path + '/brief')).body.includes(preview.body.summary));
  const reply = await api(path + '/questions', { nonce:'recall', body:{ question:'How many inputs were late?' } });
  assert.equal(reply.body.result.answer, preview.body.summary);
  assert.equal(reply.body.usage.providerAttempts, 0);
  await api(path + '/questions', { nonce:'design', body:{ question:'How should we plan the next timing test?' } });
  const input = db.claim(1000).input;
  assert.equal(input.constraints.timing, undefined);
  assert.equal(input.timing.current.late, 7);
});

test('balance worksheets survive a review and explicit recall is immediate, metered at zero and isolated', async t => {
  const { base, db } = await start(t);
  const api = client(base, { authorization: 'Bearer ' + db.issue('studio') });
  const outsider = client(base, { authorization: 'Bearer ' + db.issue('other') });
  const balance = { mechanic: 'loot', current: { chancePercent: 5, attempts: 20, minutesPerAttempt: 3 } };
  const preview = await api('/v1/balance', { body: balance });
  assert.equal(preview.status, 200);
  assert.equal(preview.body.current.results.p90Attempts, 45);
  const plainQuestion = { question: 'What are the odds of at least one drop in 20 runs at 5% per run?' };
  const calculated = await api('/v1/balance/question', { body: plainQuestion });
  assert.equal(calculated.status, 200);
  assert.ok(Math.abs(calculated.body.chanceByAttempts - (1 - 0.95 ** 20)) < 1e-12);
  assert.equal((await api('/v1/balance/question', { body: { question: plainQuestion.question + ' Double the rate each time.' } })).status, 400);
  assert.equal((await api('/v1/balance', { body: { ...balance, candidate: {} } })).status, 400);
  const created = await api('/v1/projects', { nonce: 'create', body: { ...brief, context: { ...brief.context, balance } } });
  await processNext(db, mock);
  const review = db.get('studio', created.body.job.id);
  assert.deepEqual(review.result.worksheet, preview.body);
  const exportPath = '/v1/reviews/' + review.id + '/brief';
  assert.equal((await outsider(exportPath)).status, 404);
  await api('/v1/reviews/' + review.id + '/playtests', { body: { point: 0, note: 'Four players repeated the first turn.' } });
  const measured = { scenario: 'current', received: 4, finishedWithoutDrop: 3, leftEarlyWithoutDrop: 3 };
  const standalone = await api('/v1/balance/playtest', { body: { balance, cohort: measured } });
  assert.equal(standalone.status, 200);
  const playtests = '/v1/reviews/' + review.id + '/playtests';
  assert.equal((await api(playtests, { body: { point: 0, cohort: { ...measured, received: -1 } } })).status, 400);
  const observation = await api(playtests, { body: { point: 0, cohort: measured } });
  assert.equal(observation.status, 201);
  assert.equal(observation.body.cohort.lowerFraction, 0.4);
  assert.equal(observation.body.cohort.upperFraction, 0.7);
  assert.deepEqual(standalone.body.cohort, observation.body.cohort);
  const saved = db.getProject('studio', created.body.project.id).revisions[0].playtests;
  assert.deepEqual(saved.at(-1).cohort, observation.body.cohort);
  const exported = await api(exportPath);
  assert.match(exported.headers.get('content-disposition'), /attachment/);
  assert.match(exported.body, /Recorded observation: Four players repeated/);
  assert.match(exported.body, /Calculated balance/);
  assert.match(exported.body, /between 40% and 70%/);
  assert.match(exported.body, /mock model/);
  const ask = '/v1/reviews/' + review.id + '/questions';
  const read = { nonce: 'read', body: { question: 'Show me the balance numbers?' } };
  assert.equal((await outsider(ask, read)).status, 404);
  const recalled = await api(ask, read);
  assert.equal(recalled.status, 200);
  assert.equal(recalled.body.result.reviewId, review.id);
  assert.equal(recalled.body.result.source, 'worksheet');
  assert.match(recalled.body.result.answer, /attempt 45/);
  assert.equal(recalled.body.usage.calls, 0);
  const whatIf = await api(ask, { nonce: 'variant', body: { question: 'What if we guarantee the drop by attempt 20?' } });
  assert.equal(whatIf.status, 200);
  assert.equal(whatIf.body.result.worksheet.candidate.results.p90Attempts, 20);
  assert.equal(whatIf.body.usage.providerAttempts, 0);
  assert.equal(db.get('studio', review.id).result.worksheet.candidate, undefined);
  assert.equal((await api(ask, read)).body.id, recalled.body.id);
  assert.equal(db.claim(1000), null);
  const analysis = await api(ask, { nonce: 'why', body: { question: 'Show me the balance numbers and explain whether this feels fair.' } });
  assert.equal(analysis.status, 202);
  assert.deepEqual(db.claim(1000).input.worksheet, preview.body);
});

test('browser sessions: one-time links, CSRF and same-origin checks, sign-out', async t => {
  const { db, base, port } = await start(t);
  const code = db.issueLoginCode('local');
  const signin = await fetch(`${base}/auth/local?code=${code}`, { redirect: 'manual' });
  assert.equal(signin.status, 303);
  const cookie = signin.headers.get('set-cookie');
  assert.match(cookie, /gb_session=gbs_.+HttpOnly; SameSite=Strict/);
  const reused = await fetch(`${base}/auth/local?code=${code}`, { redirect: 'manual' });
  assert.equal(reused.headers.get('location'), '/?signin=expired', 'a login code works once');

  const web = client(base, { cookie: cookie.split(';')[0] });
  assert.equal((await web('/v1/session')).body.tenant, 'local');
  assert.equal((await web('/v1/projects', { body: brief, nonce: 'x' })).status, 403, 'writes need the CSRF header');
  assert.equal((await web('/v1/projects', { body: brief, nonce: 'x', extra: { 'x-greybox-csrf': '1', origin: 'https://evil.example' } })).status, 403);
  const ok = await web('/v1/projects', { body: brief, nonce: 'x', extra: { 'x-greybox-csrf': '1', origin: `http://127.0.0.1:${port}` } });
  assert.equal(ok.status, 202);

  assert.equal((await web('/v1/session', { method: 'DELETE', extra: { 'x-greybox-csrf': '1' } })).status, 204);
  assert.equal((await web('/v1/session')).status, 401, 'the session is gone after sign-out');

  const key = db.issue('studio');
  const csrf = { 'x-greybox-csrf': '1' };
  assert.equal((await client(base, csrf)('/v1/session', { body: { key: 'gb_wrong' } })).status, 401);
  const exchanged = await client(base, csrf)('/v1/session', { body: { key } });
  assert.equal(exchanged.status, 200);
  assert.equal(exchanged.body.tenant, 'studio');
  assert.match(exchanged.headers.get('set-cookie'), /gb_session=/);
  db.revoke('studio');
  assert.equal((await client(base, { cookie: exchanged.headers.get('set-cookie').split(';')[0] })('/v1/session')).status, 401, 'revoking a tenant ends its sessions');
});

test('progress stream reports stages and ends with the finished job', async t => {
  const { db, base } = await start(t);
  const key = db.issue('studio');
  const job = db.submit('studio', 'sse', 'review', null, { title: 'T', ...brief });
  const response = await fetch(`${base}/v1/jobs/${job.id}/events`, { headers: { authorization: 'Bearer ' + key } });
  assert.equal(response.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const reader = response.body.getReader();
  let text = '';
  const work = processNext(db, mock);
  while (!text.includes('event: done')) {
    const { value, done } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  await work;
  assert.match(text, /event: progress/);
  const done = JSON.parse(text.split('event: done\ndata: ')[1].split('\n')[0]);
  assert.equal(done.state, 'succeeded');
  assert.equal((await fetch(`${base}/v1/jobs/00000000-0000-0000-0000-000000000000/events`, { headers: { authorization: 'Bearer ' + key } })).status, 404);
});

test('web app: served with a strict CSP, client routes fall back, files outside web/ and foreign hosts are refused', async t => {
  const { base, port } = await start(t);
  const home = await fetch(base + '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(await home.text(), /<html/i);
  assert.equal((await fetch(base + '/projects/abc')).status, 200, 'client-side routes get index.html');
  assert.equal((await fetch(base + '/..%2f.env')).status, 404);
  assert.equal((await fetch(base + '/v1/nope')).status, 404);
  assert.equal((await fetch(base + '/v1/projects', { method: 'DELETE' })).status, 405);
  const status = await new Promise((ok, fail) => {
    request({ host: '127.0.0.1', port, path: '/health', headers: { host: 'evil.example' } }, r => { r.resume(); ok(r.statusCode); }).on('error', fail).end();
  });
  assert.equal(status, 403, 'DNS-rebinding guard');
  assert.equal((await fetch(base + '/ready')).status, 200);
});
