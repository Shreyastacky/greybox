import { playtestMethods } from '../playtest-methods.mjs';
import { queueCollectionPlan } from '../matchmaking.mjs';
const json = text => (text == null ? null : JSON.parse(text));

export function playtestGuide(pitch,context = {}) {
  const queuePlan = context.matchmaking ? null : queueCollectionPlan(pitch);
  const methods = playtestMethods(pitch,context,{ supplyCovered: Boolean(queuePlan || context.matchmaking) });
  if (queuePlan) methods.unshift(queuePlan);
  if (!methods.length) methods.push('Prototype one repeatable player choice. Ask the player to predict its consequence, observe the outcome, then record what they choose on the next attempt.');
  return { source:'playtest_guide',pitch,methods };
}

export function presentJob(row, usage, stage = null) {
  let nextAction;
  if (row.kind === 'review' && row.state === 'failed' && ['quality_withheld','model_contract','provider_failed','model_budget','worker_interrupted','deadline'].includes(row.error)) {
    const { pitch, context } = JSON.parse(row.payload);
    nextAction = { ...playtestGuide(pitch,context), worksheetsUrl:'/v1/reviews/' + row.id + '/worksheets' };
  }
  return { id: row.id, kind: row.kind, state: row.state, project: row.project ?? null,
    stage, createdAt: new Date(row.created).toISOString(),
    finishedAt: row.finished === null ? null : new Date(row.finished).toISOString(),
    attempts: row.attempts, result: json(row.output), error: row.error, usage, ...(nextAction ? { nextAction } : {}) };
}

// The customer's own brief, without server-composed context notes.
function briefOf(payload) {
  const { notes, ...context } = payload.context ?? {};
  return { title: payload.title, pitch: payload.pitch, intensity: payload.intensity ?? 'honest', context, carriedForward: Boolean(notes) };
}
// Each project uses indexed lookups for its head and count. Only head jobs
// are materialized when listing the board, even for long-running projects.
const summaries = `SELECT p.*, j.id AS job_id, j.payload, j.output, j.state, j.error, f.decision,
    (SELECT count(*) FROM jobs WHERE project=p.id AND kind='review') AS revisions,
    CASE WHEN j.state IN ('queued','running') THEN
      (SELECT stage FROM model_calls WHERE job=j.id ORDER BY seq DESC LIMIT 1) END AS stage
  FROM projects p
  LEFT JOIN jobs j ON j.id=(SELECT id FROM jobs WHERE project=p.id AND kind='review' ORDER BY created DESC,rowid DESC LIMIT 1)
  LEFT JOIN feedback f ON f.job=j.id`;

function projectSummary(row) {
  const result = json(row.output);
  const brief = json(row.payload);
  const points = result?.output?.points ?? [];
  return {
    id: row.id, title: row.title, archived: Boolean(row.archived), revisions: row.revisions,
    createdAt: new Date(row.created).toISOString(), updatedAt: new Date(row.updated).toISOString(),
    latest: row.job_id && {
      id: row.job_id, state: row.state, error: row.error, stage: row.stage,
      pitch: brief.pitch, intensity: brief.intensity ?? 'honest', verdict: result?.output?.verdict ?? null,
      protect: result?.output?.protect ?? null, impacts: points.map(pt => pt.impact),
      topRisk: points[0] ? { title: points[0].title, impact: points[0].impact } : null,
      design: result?.design ?? null, questions: result?.questions ?? null, feedback: row.decision,
    },
  };
}

function append(group, key, item) {
  if (!group.has(key)) group.set(key, []);
  group.get(key).push(item);
}

export function createProjectReader(db) {
  const one = db.prepare(summaries + ' WHERE p.id=? AND p.tenant=?');
  const board = db.prepare(summaries + ' WHERE p.tenant=? AND p.archived=? ORDER BY p.updated DESC,p.rowid DESC LIMIT 200');
  const jobs = db.prepare(`WITH usage AS (
      SELECT c.job, count(*) providerAttempts, sum(answered) calls, sum(prompt) promptTokens,
        sum(completion) completionTokens FROM jobs j JOIN model_calls c ON c.job=j.id
        WHERE j.project=? GROUP BY c.job
    )
    SELECT j.*, f.decision, f.note, u.providerAttempts, u.calls, u.promptTokens, u.completionTokens,
      CASE WHEN j.state IN ('queued','running') THEN
        (SELECT stage FROM model_calls WHERE job=j.id ORDER BY seq DESC LIMIT 1) END AS stage
    FROM jobs j LEFT JOIN usage u ON u.job=j.id LEFT JOIN feedback f ON f.job=j.id
    WHERE j.project=? ORDER BY j.created,j.rowid`);
  const playtests = db.prepare(`SELECT p.* FROM jobs j JOIN playtests p ON p.job=j.id
    WHERE j.project=? ORDER BY p.created,p.rowid`);

  return {
    summary(project) { return projectSummary(one.get(project.id, project.tenant)); },
    listProjects(tenant, { archived = false } = {}) {
      return board.all(tenant, Number(archived)).map(projectSummary);
    },
    detail(project) {
      const notes = new Map();
      for (const p of playtests.all(project.id)) {
        append(notes, p.job, { id: p.id, point: p.point, note: p.note, ...(p.cohort ? { cohort: json(p.cohort) } : {}), createdAt: new Date(p.created).toISOString() });
      }
      const revisions = [];
      const discussion = new Map();
      for (const row of jobs.all(project.id, project.id)) {
        const { providerAttempts, calls, promptTokens, completionTokens } = row;
        const savedUsage = json(row.usage);
        const usage = providerAttempts ? { ...savedUsage, providerAttempts, calls, promptTokens, completionTokens } : savedUsage;
        const job = presentJob(row, usage, row.stage);
        const payload = JSON.parse(row.payload);
        if (row.kind === 'question') {
          append(discussion, row.parent, { ...job, question: payload.question });
        } else {
          revisions.push({ number: revisions.length + 1, brief: briefOf(payload), review: job,
            feedback: row.decision ? { decision: row.decision, note: row.note } : null, playtests: notes.get(row.id) ?? [] });
        }
      }
      for (const revision of revisions) revision.questions = discussion.get(revision.review.id) ?? [];
      return { ...projectSummary(one.get(project.id, project.tenant)), revisions };
    },
  };
}
