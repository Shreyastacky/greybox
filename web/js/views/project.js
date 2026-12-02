import { h, timeAgo, toast } from '../dom.js';
import { api, ApiError, watchJob } from '../api.js';
import { INTENSITY, cardId, cube, hpBar, ideaHp, loop, statusPill, tracker } from '../components.js';

const FAILURES = {
  quality_withheld: ['Greybox withheld this review.', 'It couldn’t write notes that pass its own checks (anchored in your pitch, honest about cost, testable). That usually means the brief is missing something. Add what the player does or your constraints and try again.'],
  provider_failed: ['The model provider didn’t answer.', 'This is usually temporary on free tiers. Try again in a minute.'],
  deadline: ['The review ran out of time.', 'The model was too slow. Try again; it usually works on the second attempt.'],
  model_budget: ['The review hit its call budget.', 'The model needed too many attempts. Try again, or add detail to the brief.'],
  model_contract: ['The model returned unusable output.', 'Nothing was published. Try again.'],
  worker_interrupted: ['The review was interrupted.', 'The server restarted while working. Try again.'],
};
const DECISIONS = [['used', 'Using it'], ['testing', 'Testing it'], ['discarded', 'Not for us']];

function briefTags(brief) {
  const c = brief.context ?? {};
  const tags = [['PLATFORM', c.platform], ['TEAM', c.team], ['TIMELINE', c.timeline], ['REFS', c.references?.join(', ')]]
    .filter(([, v]) => v).map(([k, v]) => h('span', { class: 'tag' }, h('b', k), v));
  for (const r of c.requirements ?? []) tags.push(h('span', { class: 'tag' }, h('b', 'MUST'), r));
  return tags.length ? h('div', { class: 'tags' }, tags) : null;
}

export async function projectView(ctx, id, number = null) {
  const project = await api('/projects/' + id);
  const revs = project.revisions;
  const n = number ?? revs.length;
  const rev = revs[n - 1];
  if (!rev) throw new ApiError(404, 'That revision does not exist.');
  const latest = n === revs.length;
  const job = rev.review;
  const result = job.result;
  const output = result?.output;
  const design = result?.design;
  const live = ['queued', 'running'].includes(job.state);
  const reload = () => ctx.reload();

  // ---------------- left: the Idea Card ----------------
  const pill = statusPill({ state: job.state, error: job.error, feedback: rev.feedback?.decision });
  const decisionButtons = DECISIONS.map(([value, text]) => h('button', {
    type: 'button', 'aria-pressed': String(rev.feedback?.decision === value),
    on: { click: async () => {
      try {
        await api(`/reviews/${job.id}/feedback`, { method: 'PUT', body: { decision: value, note: rev.feedback?.note ?? '' } });
        toast(value === 'used' ? 'Marked as used. Nice.' : value === 'testing' ? 'Marked as testing. Log what happens below.' : 'Shelved. It still informs your next revision.');
        reload();
      } catch (err) { toast(err.message, { tone: 'bad' }); }
    } },
  }, text));

  const idea = h('aside', { class: 'idea' },
    h('div', { class: 'card' },
      h('div', { class: 'top' }, h('span', { class: 'kicker' }, cardId(project.id)), pill),
      h('h3', { style: 'font-size:26px' }, project.title),
      design?.fantasy ? h('p', { class: 'fantasy' }, design.fantasy) : null,
      output ? hpBar(output.points.map(p => p.impact)) : null,
      design ? h('dl',
        design.verbs?.length ? h('div', h('dt', 'Verbs'), h('dd', h('div', { class: 'verbs' }, design.verbs.slice(0, 6).map(v => h('span', v))))) : null,
        design.core_loop?.length ? h('div', h('dt', 'Core loop'), h('dd', loop(design.core_loop))) : null,
        design.session_shape && design.session_shape !== 'unknown' ? h('div', h('dt', 'Session'), h('dd', design.session_shape)) : null,
      ) : null),
    output?.protect ? h('div', { class: 'protect' }, h('p', { class: 'kicker' }, 'Protect this'), h('p', output.protect)) : null,
    h('div', { class: 'panel', style: 'display:grid;gap:12px;padding:16px' },
      h('p', { class: 'kicker' }, 'Revisions'),
      h('nav', { class: 'revs', 'aria-label': 'Revisions' }, revs.map(r => h('a', {
        href: `/p/${project.id}/r/${r.number}`, dataset: { link: '' }, 'aria-current': r.number === n ? 'page' : null,
      }, 'R' + r.number))),
      output ? h('div', { style: 'display:grid;gap:8px' }, h('p', { class: 'kicker' }, 'What did you do with this review?'), h('div', { class: 'decision' }, decisionButtons)) : null,
      h('div', { class: 'row-actions' },
        latest && !live && !project.archived ? h('a', { class: 'btn small primary', href: `/p/${project.id}/revise`, dataset: { link: '' } }, 'Revise pitch') : null,
        h('button', { class: 'btn small ghost', type: 'button', on: { click: async () => {
          try {
            await api('/projects/' + project.id, { method: 'PATCH', body: { archived: !project.archived } });
            toast(project.archived ? 'Restored to your board.' : 'Archived. Find it under Archive.');
            ctx.refreshNav();
            reload();
          } catch (err) { toast(err.message, { tone: 'bad' }); }
        } } }, project.archived ? 'Restore' : 'Archive'))));

  // ---------------- right: brief + state ----------------
  const main = h('div', { class: 'stack' });
  main.append(h('section', { class: 'panel brief', 'aria-label': 'Pitch' },
    h('p', { class: 'kicker', style: 'margin-bottom:8px' }, `REVISION ${n} · ${INTENSITY[rev.brief.intensity]?.label.toUpperCase() ?? ''} · ${timeAgo(job.createdAt)}`),
    h('p', { class: 'pitchtext' }, rev.brief.pitch),
    briefTags(rev.brief),
    rev.brief.carriedForward ? h('p', { class: 'kicker', style: 'margin-top:12px;color:var(--accent-text)' }, '↳ Carried forward: your playtest notes and feedback from earlier revisions') : null));

  if (live) {
    const t = tracker('review', job.createdAt);
    main.append(h('section', { class: 'panel', 'aria-label': 'Review in progress', style: 'display:grid;gap:14px' },
      h('div', { style: 'display:flex;gap:14px;align-items:center' }, cube(42, 'cube-spin'),
        h('div', h('h2', { style: 'font-size:24px;letter-spacing:-.03em' }, 'Greybox is on it.'), t.caption)),
      t.node,
      h('p', { class: 'lede', style: 'font-size:14px;margin:0' }, 'Usually 20–60 seconds. You can leave this page; the review keeps going.')));
    const stop = watchJob(job.id, { onProgress: t.update, onDone: done => {
      t.stop();
      if (done.state === 'succeeded') toast(rev.brief.intensity === 'brutal' ? 'Roast served.' : 'Review ready.');
      reload();
    } });
    ctx.onCleanup(() => { stop(); t.stop(); });
  } else if (job.state === 'needs_input') {
    main.append(clarify(ctx, project, rev, result.questions ?? []));
  } else if (job.state === 'failed') {
    const [title, body] = FAILURES[job.error] ?? ['The review failed.', 'Try again.'];
    main.append(h('section', { class: ['notice', job.error === 'quality_withheld' ? 'warn' : 'bad'] },
      h('h2', { style: 'font-size:20px' }, title), h('p', body),
      latest ? h('div', { class: 'row-actions' },
        h('button', { class: 'btn primary small', type: 'button', on: { click: () => resubmit(ctx, project, rev.brief) } }, 'Try again'),
        h('a', { class: 'btn small', href: `/p/${project.id}/revise`, dataset: { link: '' } }, 'Edit the pitch')) : null));
  } else if (output) {
    main.append(verdict(rev, revs, n, result), ...output.points.map((p, i) => point(ctx, rev, p, i)));
    if (output.questions?.length) {
      main.append(h('section', { class: 'panel', style: 'display:grid;gap:8px' }, h('p', { class: 'kicker' }, 'Greybox wants to know'),
        output.questions.map(q => h('p', '→ ', q))));
    }
    main.append(discussion(ctx, rev, latest));
  }

  return h('div', { class: 'page' },
    h('div', { class: 'page-head', style: 'margin-bottom:18px' }, h('div',
      h('p', { class: 'kicker' }, h('a', { href: project.archived ? '/archive' : '/', dataset: { link: '' }, style: 'text-decoration:none' }, project.archived ? '← ARCHIVE' : '← BOARD')))),
    h('div', { class: 'project' }, idea, main));
}

function verdict(rev, revs, n, result) {
  const impacts = result.output.points.map(p => p.impact);
  const prev = revs.slice(0, n - 1).reverse().find(r => r.review.result?.output);
  let delta = null;
  if (prev) {
    const d = ideaHp(impacts).hp - ideaHp(prev.review.result.output.points.map(p => p.impact)).hp;
    delta = d > 0 ? `+${d} HP since R${prev.number}` : d < 0 ? `${d} HP since R${prev.number}` : `Same HP as R${prev.number}`;
  }
  const mock = result.provider === 'mock';
  return h('section', { class: 'verdict', 'aria-label': 'Verdict' },
    h('p', { class: 'kicker' }, rev.brief.intensity === 'brutal' ? 'THE ROAST' : 'VERDICT'),
    h('h2', result.output.verdict),
    hpBar(impacts),
    h('div', { class: 'meta', style: 'margin-top:14px' },
      delta ? h('span', { class: 'pill', style: 'background:transparent;color:inherit;border-color:currentColor' }, delta) : null,
      h('span', mock ? 'SIMULATED REVIEW · DEMO MODEL' : `REVIEWED BY ${result.model}`),
      result.quality?.passes ? h('span', result.quality.passes === 1 ? '· PASSED AUDIT FIRST TIME' : `· PASSED AUDIT AFTER ${result.quality.passes} PASSES`) : null));
}

function point(ctx, rev, p, i) {
  const notes = rev.playtests.filter(t => t.point === i);
  const log = h('div', { class: 'log' }, notes.map(t => h('div', { class: 'entry' }, h('small', 'PLAYTEST · ' + timeAgo(t.createdAt)), t.note)));
  const note = h('textarea', { class: 'input', rows: 2, maxLength: 1200, placeholder: 'What happened when someone played it?', 'aria-label': 'Playtest observation' });
  const save = h('button', { class: 'btn small primary', type: 'submit' }, 'Save');
  const form = h('form', { class: 'inline-form', hidden: true, on: { submit: async e => {
    e.preventDefault();
    if (!note.value.trim()) return note.focus();
    save.disabled = true;
    try {
      await api(`/reviews/${rev.review.id}/playtests`, { method: 'POST', body: { point: i, note: note.value } });
      toast('Playtest logged. It feeds your next revision.');
      ctx.reload();
    } catch (err) { toast(err.message, { tone: 'bad' }); save.disabled = false; }
  } } }, note, save);
  const ev = p.evidence ?? {};
  const evidence = ev.game
    ? h('dd', h('b', ev.game), ev.fact ? ': ' + ev.fact : '', ev.lesson ? h('span', ' → ', ev.lesson) : null,
      ev.url?.startsWith('https://') ? h('span', ' ', h('a', { href: ev.url, target: '_blank', rel: 'noopener noreferrer' }, 'source')) : null)
    : h('dd', h('span', { class: 'pill', style: 'margin-right:6px' }, 'Hypothesis'), ev.lesson);
  return h('section', { class: 'panel point', 'aria-label': 'Risk ' + (i + 1) },
    h('div', { class: 'head' }, h('span', { class: 'num' }, String(i + 1).padStart(2, '0')), h('h3', p.title), h('span', { class: ['pill', p.impact] }, p.impact)),
    p.anchor ? h('div', { class: 'anchor' }, p.anchor) : null,
    h('dl', { class: 'facts' },
      h('dt', 'Problem'), h('dd', p.problem),
      h('dt', 'Evidence'), evidence,
      h('dt', 'Costs'), h('dd', p.tradeoff),
      h('dt', 'Fix'), h('dd', p.fix)),
    h('div', { class: 'trythis' }, h('p', { class: 'kicker' }, 'Try this weekend'), h('p', p.cheap_test)),
    notes.length ? log : null,
    form,
    h('div', { class: 'actions' },
      h('button', { class: 'btn small', type: 'button', on: { click: () => { form.hidden = !form.hidden; if (!form.hidden) note.focus(); } } }, 'Log playtest'),
      h('button', { class: 'btn small ghost', type: 'button', on: { click: () => ctx.ask(`I disagree with “${p.title}” because `) } }, 'Push back'),
      h('button', { class: 'btn small ghost', type: 'button', on: { click: () => ctx.ask(`About “${p.title}”: `) } }, 'Ask about this')));
}

function discussion(ctx, rev, latest) {
  const thread = h('div', { class: 'thread' });
  for (const q of rev.questions) {
    const item = h('div', { class: 'qa' }, h('p', { class: 'q' }, q.question));
    if (['queued', 'running'].includes(q.state)) {
      const t = tracker('question', q.createdAt);
      item.append(h('div', { class: 'a' }, t.caption, t.node));
      const stop = watchJob(q.id, { onProgress: t.update, onDone: () => { t.stop(); ctx.reload(); } });
      ctx.onCleanup(() => { stop(); t.stop(); });
    } else if (q.state === 'succeeded') {
      item.append(h('p', { class: 'a' }, q.result.answer), h('small', { class: 'kicker' }, q.result.provider === 'mock' ? 'SIMULATED ANSWER' : q.result.model));
    } else {
      item.append(h('p', { class: 'a', style: 'color:var(--bad)' }, q.error === 'quality_withheld'
        ? 'Greybox withheld its answer: it failed the accuracy audit. Try rephrasing.' : 'This answer failed. Ask again.'));
    }
    thread.append(item);
  }
  const box = h('textarea', { class: 'input', rows: 3, maxLength: 1200, placeholder: 'Ask why, argue a point, or ask what to test first…', 'aria-label': 'Your question' });
  const send = h('button', { class: 'btn primary', type: 'submit' }, 'Ask Greybox');
  const form = h('form', { style: 'display:grid;gap:10px', on: { submit: async e => {
    e.preventDefault();
    if (!box.value.trim()) return box.focus();
    send.disabled = true;
    try {
      await api(`/reviews/${rev.review.id}/questions`, { method: 'POST', body: { question: box.value }, idempotent: true });
      ctx.reload();
    } catch (err) { toast(err.message, { tone: 'bad' }); send.disabled = false; }
  } } }, box, h('div', { class: 'row-actions', style: 'justify-content:flex-end' }, send));
  ctx.ask = text => { box.value = text; box.focus(); box.setSelectionRange(text.length, text.length); box.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  return h('section', { class: 'panel', style: 'display:grid;gap:16px', 'aria-label': 'Discussion' },
    h('div', h('p', { class: 'kicker' }, 'Discussion'), h('h2', { style: 'font-size:22px;letter-spacing:-.03em' }, 'Argue with Greybox')),
    rev.questions.length ? thread : h('p', { class: 'lede', style: 'margin:0;font-size:15px' }, 'Disagree with a point? Push back. Greybox defends its reasoning or concedes, but never caves just to please you.'),
    form);
}

function clarify(ctx, project, rev, questions) {
  const answers = questions.map((q, i) => h('label', { class: 'field' }, q, h('textarea', { class: 'input', rows: 2, name: 'a' + i, maxLength: 1000, required: true })));
  const send = h('button', { class: 'btn primary', type: 'submit' }, 'Send answers');
  return h('form', { class: 'notice warn', on: { submit: async e => {
    e.preventDefault();
    const extra = questions.map((q, i) => `- ${q} ${e.target.elements['a' + i].value.trim()}`).join('\n');
    send.disabled = true;
    await resubmit(ctx, project, { ...rev.brief, pitch: `${rev.brief.pitch}\n\nClarifications:\n${extra}`.slice(0, 8000) });
    send.disabled = false;
  } } },
    h('h2', { style: 'font-size:20px' }, 'Greybox needs one more thing.'),
    h('p', 'Your pitch doesn’t say what the player actually does yet, so any critique would be guesswork.'),
    answers, h('div', { class: 'row-actions' }, send));
}

async function resubmit(ctx, project, brief) {
  try {
    await api(`/projects/${project.id}/revisions`, { method: 'POST', idempotent: true,
      body: { title: project.title, pitch: brief.pitch, intensity: brief.intensity, context: brief.context } });
    ctx.navigate('/p/' + project.id);
  } catch (err) { toast(err.message, { tone: 'bad' }); }
}
