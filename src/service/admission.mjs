import { createHash, randomUUID } from 'node:crypto';
import { RequestError } from '../input.mjs';
import { recallAnswer } from '../recall.mjs';

const digest = parts => createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// All methods run under the same SQLite write lock from nonce lookup through enqueue.
export function createAdmission({ db, transaction, now, dailyLimit, pendingLimit, review, find, findProject, touch, present, summary }) {
  function validNonce(nonce) {
    if (typeof nonce !== 'string' || !/^[a-zA-Z0-9._:-]{1,100}$/.test(nonce)) throw new RequestError(400, 'Supply an Idempotency-Key of 1–100 ASCII letters, digits or ._:-');
  }

  // Observations from earlier revisions of a project, oldest first, newest eight.
  function observations(projectId) {
    const rows = db.prepare(`SELECT p.point, p.note, j.output FROM playtests p JOIN jobs j ON j.id=p.job
      WHERE j.project=? ORDER BY p.created DESC, p.rowid DESC LIMIT 8`).all(projectId);
    return rows.reverse().map(r => {
      const point = JSON.parse(r.output)?.output?.points?.[r.point];
      return { risk: point?.title ?? null, experiment: point?.cheap_test ?? null, observed: r.note };
    });
  }

  function identify(tenant, nonce, action, target, input) {
    validNonce(nonce);
    const fingerprint = 'v2:' + digest([action, target, input]);
    const old = db.prepare('SELECT * FROM jobs WHERE tenant=? AND nonce=?').get(tenant, nonce);
    if (old && old.fingerprint !== fingerprint && !legacyMatch(old, action, target, input)) {
      throw new RequestError(409, 'This idempotency key belongs to a different request.');
    }
    return { tenant, nonce, fingerprint, old };
  }

  // Earlier releases hashed the inferred parent and sometimes the project.
  // A first review and a retry after a failed first review can both have a null parent.
  function legacyMatch(old, action, target, input) {
    if (old.fingerprint.startsWith('v2:')) return false;
    if (action === 'create' || action === 'revise') {
      if (!old.project || old.kind !== 'review' || (action === 'revise' && old.project !== target)) return false;
      const first = db.prepare("SELECT id FROM jobs WHERE project=? AND kind='review' ORDER BY rowid LIMIT 1").get(old.project);
      if ((action === 'create') !== (first.id === old.id)) return false;
      return old.fingerprint === digest(['review', old.parent, input, old.project]);
    }
    if (old.kind !== action || old.parent !== target) return false;
    function matches(payload) {
      const parts = [action, target, payload];
      return old.fingerprint === digest([...parts, null]) || (!old.project && old.fingerprint === digest(parts));
    }
    return matches(input) || (action === 'review' && target && input.title === undefined && matches({ title: 'Untitled', ...input }));
  }

  function enqueue(request, kind, parent, input, profile, projectId, previous = null) {
    const { tenant, nonce, fingerprint } = request;
    const payload = { ...input };
    let queueInputs, cueTable;
    const notes = [];
    if (previous) {
      const previousInput = JSON.parse(previous.payload);
      const feedback = db.prepare('SELECT decision,note FROM feedback WHERE job=?').get(parent);
      if (kind === 'question') {
        const result = JSON.parse(previous.output);
        const recent = db.prepare(`SELECT json_extract(payload,'$.question') AS question, json_extract(output,'$.answer') AS answer
          FROM jobs WHERE tenant=? AND parent=? AND kind='question' AND state='succeeded'
          ORDER BY finished DESC,rowid DESC LIMIT 4`).all(tenant, parent);
        const playtests = db.prepare('SELECT point,note FROM playtests WHERE job=? ORDER BY created DESC,rowid DESC LIMIT 8').all(parent).reverse()
          .map(p => ({ risk: result.output.points[p.point]?.title, observed: p.note }));
        const { timing: recordedInputs, matchmaking: arrivals, cues, ...constraints } = previousInput.context ?? {};
        queueInputs = arrivals;
        cueTable = cues;
        Object.assign(payload, { pitch: previousInput.pitch, constraints, critique: result.output,
          ...(result.worksheet ? { worksheet: result.worksheet } : {}),
          ...(result.strategy ? { strategy: result.strategy } : {}),
          ...(result.timing ? { timing: result.timing } : {}),
          ...(result.matchmaking ? { matchmaking:result.matchmaking } : {}),
          ...(result.cues ? {cues:result.cues} : {}),
          requirements: result.quality?.requirements ?? [], playtests: [...(feedback ? [feedback] : []), ...playtests],
          recentDiscussion: recent.reverse() });
      } else if (feedback) {
        notes.push('Designer feedback on the previous brief: ' + JSON.stringify({ previousPitch: previousInput.pitch, ...feedback }));
      }
    }
    if (kind === 'review' && projectId) {
      const observed = observations(projectId);
      if (observed.length) notes.push('Observations from earlier prototypes:\n' + JSON.stringify(observed));
    }
    if (notes.length) payload.context = { ...input.context, notes: notes.join('\n') };
    const time = now();
    const counts = db.prepare(`SELECT
      (SELECT count(*) FROM jobs WHERE tenant=? AND created>=?) AS daily,
      (SELECT count(*) FROM jobs WHERE tenant=? AND state IN ('running','queued')) AS pending`)
      .get(tenant, time - time % 86400000, tenant);
    if (counts.daily >= dailyLimit) throw new RequestError(429, 'Daily review limit reached. It resets at 00:00 UTC.');
    const recalled = kind === 'question' && recallAnswer(payload, parent, queueInputs, cueTable);
    if (!recalled && counts.pending >= pendingLimit) throw new RequestError(429, 'Too many reviews in progress. Wait for one to finish.');
    const id = randomUUID();
    db.prepare('INSERT INTO jobs(id,tenant,nonce,fingerprint,kind,parent,payload,created,profile,project) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, tenant, nonce, fingerprint, kind, parent, JSON.stringify(payload), time, profile, projectId);
    if (recalled) {
      const usage = { providerAttempts: 0, calls: 0, promptTokens: 0, completionTokens: 0, durationMs: 0 };
      db.prepare("UPDATE jobs SET state='succeeded',finished=?,output=?,usage=? WHERE id=?")
        .run(time, JSON.stringify(recalled), JSON.stringify(usage), id);
    }
    touch(projectId, time);
    return find(tenant, id);
  }

  function enqueueRevision(request, project, brief, profile, expectedParent = null) {
    if (project.archived) throw new RequestError(409, 'Restore this project before revising it.');
    const latest = db.prepare("SELECT state FROM jobs WHERE project=? AND kind='review' ORDER BY created DESC,rowid DESC LIMIT 1").get(project.id);
    if (latest && ['queued', 'running'].includes(latest.state)) throw new RequestError(409, 'The current review is still running.');
    const previous = db.prepare(`SELECT * FROM jobs WHERE project=? AND kind='review' AND state IN ('succeeded','needs_input')
      ORDER BY created DESC,rowid DESC LIMIT 1`).get(project.id);
    if (expectedParent && previous?.id !== expectedParent) throw new RequestError(409, 'Revise the latest completed review in this project.');
    const title = brief.title ?? project.title;
    const job = enqueue(request, 'review', previous?.id ?? null, { ...brief, title }, profile, project.id, previous);
    if (title !== project.title) db.prepare('UPDATE projects SET title=? WHERE id=?').run(title, project.id);
    return job;
  }

  function projectResult(tenant, job) {
    return { project: summary(findProject(tenant, job.project)), job: present(job) };
  }

  return {
    submit(tenant, nonce, kind, parent, input, profile = null) {
      return transaction(() => {
        const request = identify(tenant, nonce, kind, parent, input);
        if (request.old) return present(request.old);
        const previous = parent ? review(tenant, parent, kind === 'review') : null;
        if (previous?.project && kind === 'review') {
          return present(enqueueRevision(request, findProject(tenant, previous.project), input, profile, parent));
        }
        const payload = kind === 'review' && parent ? { title: 'Untitled', ...input } : input;
        return present(enqueue(request, kind, parent, payload, profile, previous?.project ?? null, previous));
      });
    },
    createProject(tenant, nonce, brief, profile = null) {
      return transaction(() => {
        const request = identify(tenant, nonce, 'create', null, brief);
        if (request.old) return projectResult(tenant, request.old);
        const projectId = randomUUID();
        const time = now();
        db.prepare('INSERT INTO projects(id,tenant,title,created,updated) VALUES (?,?,?,?,?)').run(projectId, tenant, brief.title, time, time);
        return projectResult(tenant, enqueue(request, 'review', null, brief, profile, projectId));
      });
    },
    reviseProject(tenant, nonce, projectId, brief, profile = null) {
      return transaction(() => {
        const project = findProject(tenant, projectId);
        const request = identify(tenant, nonce, 'revise', projectId, brief);
        return projectResult(tenant, request.old ?? enqueueRevision(request, project, brief, profile));
      });
    },
  };
}
