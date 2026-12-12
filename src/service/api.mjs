// The Greybox service: one HTTP surface for integrations (bearer keys) and the
// web app (session cookies), backed by the SQLite job store.
import { createServer } from 'node:http';
import { calculateBalance } from '../balance.mjs';
import { analyzeStrategy, strategyBrief } from '../strategy.mjs';
import { answerStrategyQuestion } from '../strategy-question.mjs';
import { analyzeTiming, timingBrief } from '../timing.mjs';
import { analyzeCues } from '../cue-analysis.mjs';
import { cuePlaytest } from '../cue-playtest.mjs';
import { analyzeMatchmaking, matchmakingBrief } from '../matchmaking.mjs';
import { summarizeChoiceCounts } from '../choice-evidence.mjs';
import { pairedPlaytest } from '../paired-playtest.mjs';
import { playtestGuide,printGuide } from '../playtest-guide.mjs';
import { replayDecisions } from '../decision-replay.mjs';
import { playtestPlan,printPlaytestPlan,sessionNote } from '../playtest-plan.mjs';
import { decisionBrief } from '../decision-brief.mjs';
import { answerBalanceQuestion } from '../balance-question.mjs';
import { measureCohort, cohortSummary } from '../playtest-cohort.mjs';
import { randomUUID } from 'node:crypto';
import { readBody } from '../http-json.mjs';
import { RequestError, brief, field } from '../input.mjs';
import { createRouter } from './router.mjs';
import { authenticate, clearedCookie, readCookie, requireSameOrigin, sessionCookie, SESSION_COOKIE } from './auth.mjs';
import { createStatic } from './static.mjs';
import { streamJob } from './events.mjs';

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * @param db        the service database
 * @param profile   worker profile new jobs are pinned to
 * @param options   { webRoot, identity: {provider, model}, secureCookies, allowedHosts: string[]|null, log }
 */
export function createService(db, profile = null, options = {}) {
  const { webRoot = null, identity = null, secureCookies = false, allowedHosts = null, log = null } = options;
  const serveStatic = webRoot ? createStatic(webRoot) : null;
  const nonce = req => req.headers['idempotency-key'];
  const accepted = job => (['queued', 'running'].includes(job.state) ? 202 : 200);

  const api = createRouter()
    .add('GET', '/v1/session', ({ who }) => [200, { tenant: who.tenant, via: who.via, model: identity }])
    .add('DELETE', '/v1/session', ({ who, res }) => {
      if (who.token) db.endSession(who.token);
      res.setHeader('set-cookie', clearedCookie(secureCookies));
      return [204];
    })
    .add('GET', '/v1/usage', ({ who }) => [200, db.usage(who.tenant)])
    .add('POST', '/v1/balance', async ({ req }) => [200, calculateBalance(await readBody(req))])
    .add('POST', '/v1/playtest/choices', async ({ req }) => [200, summarizeChoiceCounts(await readBody(req))])
    .add('POST', '/v1/playtest/pairs', async ({ req }) => [200, pairedPlaytest(await readBody(req))])
    .add('POST', '/v1/playtest/decisions', async ({ req }) => [200, replayDecisions(await readBody(req))])
    .add('POST', '/v1/playtest/guide', async ({ req,res,query }) => {
      const {pitch,context}=brief({title:'Playtest guide',...await readBody(req)});
      const guide=playtestGuide(pitch,context);
      const format=query.get('format') ?? 'json';
      if (format==='json') return [200,guide];
      if (format!=='txt') throw new RequestError(400,'Choose json or txt.');
      res.writeHead(200,{'content-type':'text/plain; charset=utf-8','cache-control':'no-store',
        'content-disposition':'attachment; filename="greybox-guide.txt"'});
      res.end(printGuide(guide));
      return null;
    })
    .add('POST', '/v1/cues', async ({ req }) => [200, analyzeCues(await readBody(req))])
    .add('POST', '/v1/cues/playtest', async ({ req }) => [200, cuePlaytest(await readBody(req))])
    .add('POST', '/v1/matchmaking', async ({ req }) => {
      const result = analyzeMatchmaking(await readBody(req));
      return [200,{ ...result,summary:matchmakingBrief(result) }];
    })
    .add('POST', '/v1/timing', async ({ req }) => {
      const timing = analyzeTiming(await readBody(req));
      return [200, { ...timing, summary:timingBrief(timing) }];
    })
    .add('POST', '/v1/strategy', async ({ req }) => {
      const result = analyzeStrategy(await readBody(req));
      return [200, { ...result, summary: strategyBrief(result) }];
    })
    .add('POST', '/v1/strategy/question', async ({ req }) => {
      const body = await readBody(req);
      const question = field(body.question, 'Question', 1200);
      const answer = answerStrategyQuestion(question, analyzeStrategy(body.strategy));
      if (!answer) throw new RequestError(400, 'Specify one change to the unlock cost, session length or a named action’s success chance.');
      return [200, answer];
    })
    .add('POST', '/v1/balance/playtest', async ({ req }) => {
      const body = await readBody(req);
      const worksheet = calculateBalance(body.balance);
      const cohort = measureCohort(worksheet, body.cohort);
      return [200, { worksheet, cohort, summary: cohortSummary(cohort) }];
    })
    .add('POST', '/v1/balance/question', async ({ req }) => {
      const body = await readBody(req);
      const answer = answerBalanceQuestion(field(body.question, 'Question', 1200),
        body.balance === undefined ? null : calculateBalance(body.balance));
      if (!answer) throw new RequestError(400, 'Use the structured balance worksheet for this calculation.');
      return [200, answer];
    })

    .add('GET', '/v1/projects', ({ who, query }) => [200, db.listProjects(who.tenant, { archived: query.get('archived') === '1' })])
    .add('POST', '/v1/projects', async ({ who, req }) => {
      const created = db.createProject(who.tenant, nonce(req), brief(await readBody(req)), profile);
      return [accepted(created.job), created, { location: '/v1/jobs/' + created.job.id }];
    })
    .add('GET', '/v1/projects/:id', ({ who, params }) => [200, db.getProject(who.tenant, params.id)])
    .add('PATCH', '/v1/projects/:id', async ({ who, req, params }) => {
      const body = await readBody(req);
      const changes = {};
      if (body.title !== undefined) changes.title = field(body.title, 'Title', 100);
      if (body.archived !== undefined) {
        if (typeof body.archived !== 'boolean') throw new RequestError(400, 'archived must be true or false.');
        changes.archived = body.archived;
      }
      return [200, db.updateProject(who.tenant, params.id, changes)];
    })
    .add('POST', '/v1/projects/:id/revisions', async ({ who, req, params }) => {
      const created = db.reviseProject(who.tenant, nonce(req), params.id, brief(await readBody(req)), profile);
      return [accepted(created.job), created, { location: '/v1/jobs/' + created.job.id }];
    })

    .add('GET', '/v1/jobs/:id', ({ who, params }) => [200, db.get(who.tenant, params.id)])
    .add('GET', '/v1/reviews/:id/worksheets', ({ who, params }) => [200, db.reviewWorksheets(who.tenant, params.id)])
    .add('GET', '/v1/reviews/:id/playtest-plan', ({ who, res, params, query }) => {
      const plan = playtestPlan(db.decisionRecord(who.tenant,params.id),params.id);
      if (!query.has('format') || query.get('format') === 'json') return [200,plan];
      if (query.get('format') !== 'txt') throw new RequestError(400,'Choose json or txt.');
      const text = printPlaytestPlan(plan);
      res.writeHead(200,{ 'content-type':'text/plain; charset=utf-8','cache-control':'no-store',
        'content-disposition':'attachment; filename="greybox-playtest.txt"' });
      res.end(text);
      return null;
    })
    .add('GET', '/v1/reviews/:id/brief', ({ who, res, params }) => {
      const body = decisionBrief(db.decisionRecord(who.tenant, params.id));
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store',
        'content-disposition': 'attachment; filename="greybox-decision.txt"' });
      res.end(body);
      return null;
    })
    .add('GET', '/v1/jobs/:id/events', ({ who, req, res, params }) => { streamJob(req, res, db, who.tenant, params.id); return null; })

    .add('POST', '/v1/reviews', async ({ who, req }) => {
      const body = await readBody(req);
      const parent = field(body.previous_review, 'Previous review ID', 36, false) || null;
      const input = brief({ ...body, title: body.title ?? 'Untitled' });
      // Resolve an omitted title against the project inside the admission transaction.
      if (parent && body.title == null) delete input.title;
      const job = db.submit(who.tenant, nonce(req), 'review', parent, input, profile);
      return [accepted(job), job, { location: '/v1/jobs/' + job.id }];
    })
    .add('POST', '/v1/reviews/:id/questions', async ({ who, req, params }) => {
      const body = await readBody(req);
      const job = db.submit(who.tenant, nonce(req), 'question', params.id, { question: field(body.question, 'Question', 1200) }, profile);
      return [accepted(job), job, { location: '/v1/jobs/' + job.id }];
    })
    .add('PUT', '/v1/reviews/:id/feedback', async ({ who, req, params }) => {
      const body = await readBody(req);
      return [200, db.feedback(who.tenant, params.id, body.decision, field(body.note, 'Feedback', 1200, false))];
    })
    .add('POST', '/v1/reviews/:id/playtests', async ({ who, req, params }) => {
      const body = await readBody(req);
      if (body.decisions!==undefined) {
        if (Object.keys(body).some(k=>!['point','note','decisions'].includes(k)))
          throw new RequestError(400,'Record the decision replay separately from other observations.');
        const replay=replayDecisions({decisions:body.decisions});
        const note=[field(body.note,'Observation',1200,false),replay.summary].filter(Boolean).join('\n');
        return [201,{...db.addPlaytest(who.tenant,params.id,body.point,note),replay}];
      }
      if (body.trials !== undefined || body.visible !== undefined) {
        if (Object.keys(body).some(k=>!['point','trials','visible'].includes(k)))
          throw new RequestError(400,'Record cue trials separately using the saved rules.');
        const {input}=db.decisionRecord(who.tenant,params.id);
        const replay=cuePlaytest({cues:input.context?.cues,trials:body.trials,visible:body.visible});
        return [201,{...db.addPlaytest(who.tenant,params.id,body.point,replay.summary),replay}];
      }
      if (body.session !== undefined) {
        if (body.note !== undefined || body.pairs !== undefined || body.cohort !== undefined)
          throw new RequestError(400,'Record a structured session separately from other observations.');
        return [201,db.addPlaytest(who.tenant,params.id,body.point,sessionNote(body.session))];
      }
      if (body.pairs !== undefined) {
        if (body.cohort !== undefined) throw new RequestError(400,'Record paired decisions and drop outcomes separately.');
        const paired = pairedPlaytest({ pairs:body.pairs });
        const note = [field(body.note,'Observation',1200,false),paired.summary].filter(Boolean).join('\n');
        return [201,{ ...db.addPlaytest(who.tenant,params.id,body.point,note),paired }];
      }
      return [201, db.addPlaytest(who.tenant, params.id, body.point, field(body.note, 'Observation', 1200, body.cohort === undefined), body.cohort)];
    });

  function hostAllowed(req) {
    const host = req.headers.host ?? '';
    if (allowedHosts) return allowedHosts.includes(host);
    // Bound to loopback: refuse other Host names (DNS-rebinding protection).
    const local = req.socket.localAddress;
    return !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(local) || LOOPBACK.test(host);
  }

  return createServer(async (req, res) => {
    const started = Date.now();
    const rid = randomUUID();
    let tenant = null;
    res.setHeader('x-request-id', rid);
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    const url = new URL(req.url, 'http://local');
    const path = url.pathname;
    const send = (status, value, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
      res.end(value === undefined ? undefined : JSON.stringify(value));
    };
    res.on('finish', () => log?.({ t: new Date(started).toISOString(), rid, method: req.method, path, status: res.statusCode, ms: Date.now() - started, tenant }));

    try {
      if (!hostAllowed(req)) throw new RequestError(403, 'Unknown host.');
      if (req.method === 'GET' && path === '/health') return send(200, { status: 'ok' });
      if (req.method === 'GET' && path === '/ready') {
        let ready = false;
        try { ready = db.ping(); } catch { ready = false; }
        return send(ready ? 200 : 503, { status: ready ? 'ready' : 'unavailable' });
      }

      // One-time link printed by `backend.mjs studio` / `login`: becomes a browser session.
      if (req.method === 'GET' && path === '/auth/local') {
        const who = db.redeemLoginCode(url.searchParams.get('code'));
        if (!who) { res.writeHead(303, { location: '/?signin=expired', 'cache-control': 'no-store' }); return res.end(); }
        const { token, maxAge } = db.createSession(who);
        res.writeHead(303, { location: '/', 'cache-control': 'no-store', 'set-cookie': sessionCookie(token, maxAge, secureCookies) });
        return res.end();
      }
      // Exchange a studio key for a browser session.
      if (req.method === 'POST' && path === '/v1/session') {
        requireSameOrigin(req);
        const body = await readBody(req);
        tenant = db.authenticate(typeof body.key === 'string' ? body.key.trim() : '');
        if (!tenant) throw new RequestError(401, 'That studio key is not valid.');
        const previous = readCookie(req, SESSION_COOKIE);
        if (previous) db.endSession(previous);
        const { token, maxAge } = db.createSession(tenant);
        return send(200, { tenant, via: 'session', model: identity }, { 'set-cookie': sessionCookie(token, maxAge, secureCookies) });
      }

      if (path.startsWith('/v1/')) {
        const found = api.match(req.method, path);
        if (!found) throw new RequestError(404, 'Route not found.');
        if (found.allowed) { res.setHeader('allow', found.allowed.join(', ')); throw new RequestError(405, 'Method not allowed.'); }
        const who = authenticate(req, db);
        if (!who) throw new RequestError(401, 'Sign in or send a valid studio key.');
        tenant = who.tenant;
        const out = await found.route.handler({ who, req, res, params: found.params, query: url.searchParams });
        if (out) send(out[0], out[1], out[2]);
        return;
      }

      if (serveStatic && ['GET', 'HEAD'].includes(req.method) && await serveStatic(req, res, path)) return;
      throw new RequestError(404, 'Not found.');
    } catch (err) {
      if (res.headersSent) { res.end(); return; }
      if (!(err instanceof RequestError)) console.error(`[${rid}] request failed:`, err.code ?? err.name);
      send(err instanceof RequestError ? err.status : 500, { error: err instanceof RequestError ? err.message : 'Internal service error.', requestId: rid });
    }
  });
}
