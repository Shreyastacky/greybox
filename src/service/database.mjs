import { migrate } from './migrations.mjs';
import { measureCohort, cohortSummary } from '../playtest-cohort.mjs';
import { calculateBalance } from '../balance.mjs';
import { analyzeStrategy } from '../strategy.mjs';
import { analyzeTiming } from '../timing.mjs';
import { analyzeCues } from '../cue-analysis.mjs';
import { cueTrials } from '../playtest-plan.mjs';
import { analyzeMatchmaking, matchmakingBrief, queueCollectionPlan } from '../matchmaking.mjs';
import { createProjectReader, presentJob } from './project-reader.mjs';
import { playtestGuide } from '../playtest-guide.mjs';
import { createAdmission } from './admission.mjs';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { RequestError } from '../input.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const missing = () => new RequestError(404, 'Review or job not found.');
const noProject = () => new RequestError(404, 'Project not found.');
const dayMs = 86400000;
const SESSION_MS = 30 * dayMs;
const LOGIN_CODE_MS = 10 * 60000;
const json = text => (text == null ? null : JSON.parse(text));

export function openDatabase(file, { dailyLimit = 30, pendingLimit = 4, now = Date.now } = {}) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON');
  function transaction(fn, { readOnly = false } = {}) {
    db.exec(readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE');
    try { const value = fn(); db.exec('COMMIT'); return value; }
    catch (err) { db.exec('ROLLBACK'); throw err; }
  }
  try {
    transaction(() => migrate(db));
  } catch (error) {
    db.close();
    throw error;
  }
  db.prepare('DELETE FROM sessions WHERE expires<=?').run(now());
  db.prepare('DELETE FROM login_codes WHERE expires<=?').run(now());

  function find(tenant, id) {
    const row = db.prepare('SELECT * FROM jobs WHERE tenant=? AND id=?').get(tenant, id);
    if (!row) throw missing();
    return row;
  }
  function review(tenant, id, allowClarification = false) {
    const row = find(tenant, id);
    if (row.kind !== 'review') throw missing();
    if (row.state !== 'succeeded' && !(allowClarification && row.state === 'needs_input')) throw new RequestError(409, 'This action requires a completed review.');
    return row;
  }
  function findProject(tenant, id) {
    const row = db.prepare('SELECT * FROM projects WHERE tenant=? AND id=?').get(tenant, id);
    if (!row) throw noProject();
    return row;
  }
  function touch(projectId, time = now()) {
    if (projectId) db.prepare('UPDATE projects SET updated=? WHERE id=?').run(time, projectId);
  }
  function stageOf(id) {
    return db.prepare('SELECT stage, count(*) OVER () calls FROM model_calls WHERE job=? ORDER BY seq DESC LIMIT 1').get(id) ?? null;
  }
  function present(row) {
    const usage = meteredUsage(row.id, json(row.usage));
    const live = ['queued', 'running'].includes(row.state) ? stageOf(row.id) : null;
    return presentJob(row, usage, live?.stage ?? null);
  }
  function meteredUsage(id, fallback) {
    const totals = db.prepare(`SELECT count(*) providerAttempts, sum(answered) calls,
      sum(prompt) promptTokens, sum(completion) completionTokens FROM model_calls WHERE job=?`).get(id);
    return totals.providerAttempts ? { ...fallback, ...totals } : fallback;
  }
  const reader = createProjectReader(db);
  const { summary } = reader;

  return {
    close: () => db.close(),
    ping: () => db.prepare('SELECT 1 ok').get().ok === 1,
    bindLegacyQueue(profile) {
      return db.prepare("UPDATE jobs SET profile=? WHERE profile IS NULL AND state IN ('queued','running')").run(profile).changes;
    },

    // ---- credentials, browser sessions and one-time login codes ----
    issue(tenant) {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(tenant)) throw new Error('Use a 1–80 character tenant identifier.');
      const token = 'gb_' + randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO credentials VALUES (?,?)').run(hash(token), tenant);
      return token;
    },
    revoke(tenant) {
      return transaction(() => {
        db.prepare('DELETE FROM sessions WHERE tenant=?').run(tenant);
        db.prepare('DELETE FROM login_codes WHERE tenant=?').run(tenant);
        return db.prepare('DELETE FROM credentials WHERE tenant=?').run(tenant).changes;
      });
    },
    authenticate(token) {
      if (!token || token.length > 120) return null;
      return db.prepare('SELECT tenant FROM credentials WHERE digest=?').get(hash(token))?.tenant ?? null;
    },
    createSession(tenant) {
      const token = 'gbs_' + randomBytes(32).toString('base64url');
      const time = now();
      db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(hash(token), tenant, time, time + SESSION_MS);
      return { token, maxAge: Math.floor(SESSION_MS / 1000) };
    },
    sessionTenant(token) {
      if (!token || token.length > 120) return null;
      return db.prepare('SELECT tenant FROM sessions WHERE digest=? AND expires>?').get(hash(token), now())?.tenant ?? null;
    },
    endSession(token) {
      if (token) db.prepare('DELETE FROM sessions WHERE digest=?').run(hash(token));
    },
    issueLoginCode(tenant) {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(tenant)) throw new Error('Use a 1–80 character tenant identifier.');
      const code = 'gbl_' + randomBytes(24).toString('base64url');
      db.prepare('INSERT INTO login_codes VALUES (?,?,?)').run(hash(code), tenant, now() + LOGIN_CODE_MS);
      return code;
    },
    // Single use: a code is deleted as it is redeemed.
    redeemLoginCode(code) {
      if (!code || code.length > 120) return null;
      return transaction(() => {
        const row = db.prepare('SELECT tenant,expires FROM login_codes WHERE digest=?').get(hash(code));
        db.prepare('DELETE FROM login_codes WHERE digest=?').run(hash(code));
        return row && row.expires > now() ? row.tenant : null;
      });
    },

    ...createAdmission({ db, transaction, now, dailyLimit, pendingLimit, review, find, findProject, touch, present, summary }),

    // ---- jobs ----
    get(tenant, id) { return present(find(tenant, id)); },
    progress(tenant, id) {
      const row = db.prepare('SELECT id,state,finished FROM jobs WHERE tenant=? AND id=?').get(tenant, id);
      if (!row) throw missing();
      const live = ['queued', 'running'].includes(row.state) ? stageOf(id) : null;
      return { id, state: row.state, stage: live?.stage ?? null, calls: live?.calls ?? 0, done: row.finished !== null };
    },
    diagnose(id) {
      const row = db.prepare('SELECT state,error,detail FROM jobs LEFT JOIN job_diagnostics ON job=id WHERE id=?').get(id);
      if (!row) throw missing();
      return {state:row.state,error:row.error,detail:json(row.detail)};
    },
    usage(tenant) {
      const time = now();
      const since = time - time % dayMs;
      const totals = db.prepare(`SELECT COUNT(*) submissions,
        COALESCE(SUM(json_extract(usage,'$.calls')),0) modelCalls,
        COALESCE(SUM(json_extract(usage,'$.promptTokens')),0) promptTokens,
        COALESCE(SUM(json_extract(usage,'$.completionTokens')),0) completionTokens
        FROM jobs WHERE tenant=? AND created>=?`).get(tenant,since);
      const states = db.prepare('SELECT state,count(*) n FROM jobs WHERE tenant=? AND created>=? GROUP BY state').all(tenant,since);
      return { since:new Date(since).toISOString(), dailyLimit, pendingLimit, ...totals, states:Object.fromEntries(states.map(r=>[r.state,r.n])) };
    },
    stats() {
      const jobs = db.prepare('SELECT kind,state,error,count(*) n FROM jobs GROUP BY kind,state,error').all();
      const feedback = db.prepare('SELECT decision,count(*) n FROM feedback GROUP BY decision').all();
      const since = now() - 30 * dayMs;
      const adoption = db.prepare(`
        WITH reviews AS (
          SELECT j.id,j.tenant,j.finished,f.decision
          FROM jobs j LEFT JOIN feedback f ON f.job=j.id
          WHERE j.kind='review' AND j.state='succeeded' AND j.finished>=?
            AND json_extract(j.output,'$.provider')!='mock'
        ), studios AS (
          SELECT tenant, count(DISTINCT CAST(finished / 86400000 AS INTEGER)) days
          FROM reviews GROUP BY tenant
        )
        SELECT count(*) delivered, count(decision) withFeedback,
          count(CASE WHEN decision='used' THEN 1 END) markedUsed,
          (SELECT count(*) FROM studios) studios,
          (SELECT count(*) FROM studios WHERE days>1) studiosOnMultipleDays FROM reviews
      `).get(since);
      const stages = db.prepare(`SELECT stage,count(*) reserved,sum(answered) answered,
        sum(prompt) promptTokens,sum(completion) completionTokens FROM model_calls GROUP BY stage`).all();
      const models = db.prepare(`SELECT provider,model,count(*) reserved,sum(answered) answered,
        sum(prompt) promptTokens,sum(completion) completionTokens FROM model_calls GROUP BY provider,model`).all();
      const projects = db.prepare('SELECT count(*) projects, count(DISTINCT tenant) tenants FROM projects').get();
      const playtests = db.prepare('SELECT count(*) n FROM playtests').get().n;
      return { jobs, feedback, stages, models, projects: { ...projects, playtests }, adoption:{ since:new Date(since).toISOString(), ...adoption } };
    },
    feedback(tenant, id, decision, note) {
      if (!['used','testing','discarded'].includes(decision)) throw new RequestError(400, 'Choose used, testing or discarded.');
      return transaction(() => {
        const row = review(tenant, id);
        db.prepare('INSERT INTO feedback VALUES (?,?,?) ON CONFLICT(job) DO UPDATE SET decision=excluded.decision,note=excluded.note').run(id, decision, note);
        touch(row.project);
        return { decision, note };
      });
    },
    reviewWorksheets(tenant, id) {
      const row = find(tenant,id);
      if (row.kind !== 'review') throw missing();
      const { pitch,context = {} } = JSON.parse(row.payload);
      const saved = json(row.output);
      let matchmaking;
      if (context.matchmaking) {
        const replay = analyzeMatchmaking(context.matchmaking);
        matchmaking = {kind:'replay',...replay,summary:matchmakingBrief(replay)};
      } else {
        const plan = queueCollectionPlan(pitch);
        if (plan) matchmaking = {kind:'collection',summary:plan};
      }
      const cues=context.cues ? analyzeCues(context.cues) : null;
      return { reviewId:id, state:row.state, guide:playtestGuide(pitch,context),
        ...(cues ? {cues,cueTrials:cueTrials(context.cues,cues)} : {}),
        ...(matchmaking ? { matchmaking } : {}),
        ...(context.balance ? { worksheet:saved?.worksheet ?? calculateBalance(context.balance) } : {}),
        ...(context.strategy ? { strategy:saved?.strategy ?? analyzeStrategy(context.strategy) } : {}),
        ...(context.timing ? { timing:saved?.timing ?? analyzeTiming(context.timing) } : {}) };
    },
    decisionRecord(tenant, id) {
      return transaction(() => {
        const row = review(tenant, id);
        return { input: JSON.parse(row.payload), result: JSON.parse(row.output),
          comparisons: db.prepare(`SELECT json_extract(payload,'$.question') AS question,
            json_extract(output,'$.answer') AS answer FROM jobs
            WHERE tenant=? AND parent=? AND kind='question' AND state='succeeded'
            AND json_extract(output,'$.provider')='local'
            AND (json_extract(output,'$.source') IN ('strategy_comparison','queue_comparison','cue_comparison')
              OR (json_extract(output,'$.source')='calculator' AND json_type(output,'$.worksheet.candidate')='object'))
            ORDER BY created,rowid`).all(tenant,id),
          notes: db.prepare('SELECT point,note FROM playtests WHERE job=? ORDER BY created,rowid').all(id),
          feedback: db.prepare('SELECT decision,note FROM feedback WHERE job=?').get(id) };
      }, { readOnly: true });
    },

    // ---- projects ----
    listProjects: reader.listProjects,
    getProject(tenant, projectId) {
      return transaction(() => reader.detail(findProject(tenant, projectId)), { readOnly: true });
    },
    updateProject(tenant, projectId, { title, archived }) {
      return transaction(() => {
        findProject(tenant, projectId);
        if (title !== undefined) db.prepare('UPDATE projects SET title=? WHERE id=?').run(title, projectId);
        if (archived !== undefined) db.prepare('UPDATE projects SET archived=? WHERE id=?').run(archived ? 1 : 0, projectId);
        touch(projectId);
        return summary(findProject(tenant, projectId));
      });
    },
    addPlaytest(tenant, reviewId, point, note, measurement) {
      return transaction(() => {
        const row = review(tenant, reviewId);
        const result = JSON.parse(row.output);
        const points = result.output.points;
        if (!Number.isInteger(point) || !points[point]) throw new RequestError(400, 'Choose a reviewed design risk.');
        const count = db.prepare('SELECT count(*) n FROM playtests WHERE job=?').get(reviewId).n;
        if (count >= 50) throw new RequestError(409, 'This review already has 50 playtest notes.');
        const id = randomUUID();
        const time = now();
        const cohort = measurement === undefined ? null : measureCohort(result.worksheet, measurement);
        const observed = cohort ? [note, cohortSummary(cohort)].filter(Boolean).join('\n') : note;
        db.prepare('INSERT INTO playtests(id,job,point,note,created,cohort) VALUES (?,?,?,?,?,?)')
          .run(id, reviewId, point, observed, time, cohort ? JSON.stringify(cohort) : null);
        touch(row.project, time);
        return { id, point, note: observed, ...(cohort ? { cohort } : {}), createdAt: new Date(time).toISOString() };
      });
    },

    // ---- worker ----
    claim(leaseMs, profile = null) {
      return transaction(() => {
        const time = now();
        const exhausted = db.prepare("SELECT id,project FROM jobs WHERE state='running' AND expires<=? AND attempts>=2").all(time);
        for (const row of exhausted) {
          db.prepare("UPDATE jobs SET state='failed',error='worker_interrupted',finished=?,usage=?,lease=NULL,expires=NULL WHERE id=?")
            .run(time,JSON.stringify(meteredUsage(row.id,null)),row.id);
          touch(row.project, time);
        }
        const row = db.prepare(`SELECT id,kind,payload FROM jobs WHERE profile IS ?
          AND (state='queued' OR (state='running' AND expires<=?)) ORDER BY created,rowid LIMIT 1`).get(profile,time);
        if (!row) return null;
        const lease = randomUUID();
        db.prepare("UPDATE jobs SET lease=?,expires=?,attempts=attempts+1,state='running' WHERE id=?").run(lease,time+leaseMs,row.id);
        return { id: row.id, kind: row.kind, input: JSON.parse(row.payload), lease };
      });
    },
    renew(job, leaseMs) {
      const time = now();
      return db.prepare("UPDATE jobs SET expires=? WHERE id=? AND lease=? AND state='running' AND expires>?").run(time+leaseMs, job.id, job.lease,time).changes === 1;
    },
    reserveProviderSlot(account, spacingMs) {
      const time = now();
      const { next_start } = db.prepare(`INSERT INTO provider_pacing(account,next_start) VALUES (?,?+?)
        ON CONFLICT(account) DO UPDATE SET next_start=max(provider_pacing.next_start,?)+?
        RETURNING next_start`).get(account,time,spacingMs,time,spacingMs);
      return next_start - spacingMs - time;
    },
    reserveCall(job, stage, limit, provider = null, model = null) {
      return transaction(() => {
        const owner = db.prepare("SELECT 1 FROM jobs WHERE id=? AND state='running' AND lease=? AND expires>?").get(job.id,job.lease,now());
        if (!owner) return { error:'lease_lost' };
        const { count } = db.prepare('SELECT count(*) count FROM model_calls WHERE job=?').get(job.id);
        if (count >= limit) return { error:'model_budget' };
        const seq = count+1;
        db.prepare('INSERT INTO model_calls(job,seq,stage,provider,model) VALUES (?,?,?,?,?)').run(job.id,seq,stage,provider,model);
        return { seq };
      });
    },
    recordUsage(job, seq, usage) {
      const tokens = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
      db.prepare('UPDATE model_calls SET answered=1,prompt=?,completion=? WHERE job=? AND seq=? AND answered=0')
        .run(tokens(usage.prompt_tokens),tokens(usage.completion_tokens),job.id,seq);
    },
    finish(job, output, error, usage, diagnostic = null) {
      const state = error ? 'failed' : output?.questions && !output.output ? 'needs_input' : 'succeeded';
      const time = now();
      return transaction(() => {
        const committed = db.prepare("UPDATE jobs SET state=?,finished=?,output=?,error=?,usage=?,expires=NULL,lease=NULL WHERE id=? AND lease=? AND state='running' AND expires>?")
          .run(state, time, JSON.stringify(output), error, JSON.stringify(meteredUsage(job.id,usage)), job.id, job.lease,time).changes === 1;
        if (committed && diagnostic) db.prepare('INSERT INTO job_diagnostics VALUES (?,?)').run(job.id,JSON.stringify(diagnostic));
        if (committed) touch(db.prepare('SELECT project FROM jobs WHERE id=?').get(job.id)?.project, time);
        return committed;
      });
    },
  };
}
