import { h, s, timeAgo } from './dom.js';

export const INTENSITY = {
  gentle: { label: 'Gentle', action: 'Get notes', note: 'Same honesty, warmer delivery. Leads with what to protect.' },
  honest: { label: 'Honest', action: 'Review it', note: 'Direct notes from a lead designer. No padding.' },
  brutal: { label: 'Brutal', action: 'Roast it', note: 'Roast mode. Merciless about the design, never about you.' },
};

export function cube(size = 30, cls = '') {
  return s('svg', { viewBox: '0 0 46 46', width: size, height: size, class: cls, 'aria-hidden': 'true' },
    s('polygon', { points: '23,3 42,13 23,23 4,13', fill: '#B9B7B0' }),
    s('polygon', { points: '4,13 23,23 23,44 4,34', fill: '#8E8C86' }),
    s('polygon', { points: '42,13 23,23 23,44 42,34', fill: 'var(--accent)' }));
}

export function brand(href = '/') {
  return h('a', { class: 'brand', href, dataset: { link: '' }, 'aria-label': 'Greybox board' }, cube(30), h('span', { class: 'word' }, 'greybox'));
}

export const cardId = id => 'IDEA_CARD #' + id.slice(0, 4).toUpperCase();

// Idea HP: a playful read of critique severity. Each high-impact risk hits for 30,
// medium 18, low 10. A revision that resolves risks "heals" the idea.
const DAMAGE = { high: 30, medium: 18, low: 10 };
export function ideaHp(impacts = []) {
  const hits = impacts.map(i => ({ impact: i, dmg: DAMAGE[i] ?? 10 }));
  const total = Math.min(95, hits.reduce((a, x) => a + x.dmg, 0));
  return { hp: 100 - total, hits };
}

export function hpBar(impacts, { label = 'Idea HP' } = {}) {
  const { hp, hits } = ideaHp(impacts);
  let left = 100 - hp;
  const fill = h('div', { class: 'fill', style: `width:${hp}%` });
  const segs = hits.map(x => {
    const w = Math.min(x.dmg, left); left -= w;
    return h('div', { class: ['dmg', x.impact], style: `width:${w}%`, title: `${x.impact} impact: −${x.dmg}` });
  });
  return h('div', { class: 'hp', title: 'Each high-impact risk deals 30, medium 18, low 10. Revise to heal.' },
    h('div', { class: 'label' }, h('span', label), h('span', h('b', String(hp)), ' / 100 · ', hits.length, hits.length === 1 ? ' hit' : ' hits')),
    h('div', { class: 'bar', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(hp), 'aria-label': label }, fill, segs));
}

export function loop(steps = []) {
  if (!steps.length) return null;
  return h('div', { class: 'loop', 'aria-label': 'Core loop' },
    steps.slice(0, 5).flatMap((step, i) => [i ? h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→') : null, h('span', { class: 'step' }, step)]));
}

const ERRORS = {
  quality_withheld: ['WITHHELD', 'warn'], provider_failed: ['PROVIDER DOWN', 'bad'], deadline: ['TIMED OUT', 'bad'],
  model_budget: ['OVER BUDGET', 'bad'], model_contract: ['BAD OUTPUT', 'bad'], worker_interrupted: ['INTERRUPTED', 'bad'],
};
const DECISIONS = { used: ['USING IT', 'ok'], testing: ['TESTING', 'ok'], discarded: ['SHELVED', ''] };

export function statusPill(latest) {
  if (!latest) return h('span', { class: 'pill' }, 'DRAFT');
  if (['queued', 'running'].includes(latest.state)) return h('span', { class: 'pill live' }, latest.state === 'queued' ? 'QUEUED' : 'REVIEWING');
  if (latest.state === 'needs_input') return h('span', { class: 'pill warn' }, 'NEEDS INPUT');
  if (latest.state === 'failed') { const [t, c] = ERRORS[latest.error] ?? ['FAILED', 'bad']; return h('span', { class: ['pill', c] }, t); }
  const [t, c] = DECISIONS[latest.feedback] ?? ['REVIEWED', ''];
  return h('span', { class: ['pill', c] }, t);
}

export function ideaCard(p) {
  const l = p.latest;
  const live = l && ['queued', 'running'].includes(l.state);
  const quote = l?.verdict
    ? h('p', { class: 'quote' }, l.verdict)
    : h('p', { class: 'quote plain' }, l?.pitch ?? '');
  return h('a', { class: ['card', live && 'live'], href: '/p/' + p.id, dataset: { link: '' } },
    h('div', { class: 'top' }, h('span', { class: 'kicker' }, cardId(p.id)), statusPill(l)),
    h('h3', p.title),
    quote,
    loop(l?.design?.core_loop),
    l?.state === 'succeeded' ? hpBar(l.impacts) : null,
    h('div', { class: 'foot' }, h('span', `R${p.revisions}${l?.intensity === 'brutal' ? ' · ROAST' : ''}`), h('span', timeAgo(p.updatedAt))));
}

export function dial(value, onChange) {
  const note = h('p', { class: 'dial-note' }, INTENSITY[value].note);
  const buttons = Object.entries(INTENSITY).map(([key, v]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(key === value), dataset: { v: key },
    on: { click: () => select(key) },
  }, v.label));
  const group = h('div', { class: 'dial', role: 'radiogroup', 'aria-label': 'Critique tone' }, buttons);
  group.addEventListener('keydown', e => {
    const keys = Object.keys(INTENSITY);
    const i = keys.indexOf(value);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      select(keys[(i + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]);
      buttons[keys.indexOf(value)].focus();
    }
  });
  function select(key) {
    value = key;
    for (const b of buttons) b.setAttribute('aria-checked', String(b.dataset.v === key));
    note.textContent = INTENSITY[key].note;
    onChange(key);
  }
  return h('div', group, note);
}

// ---- live job tracker ----
const REVIEW_STAGES = [
  ['extract', 'Reading your brief', 'Pulling out the fantasy, the verbs and the loop.'],
  ['draft', 'Finding the biggest risk', 'Drafting at most three points, worst first.'],
  ['critic', 'Running the Swap Test', 'Cutting anything that would fit a different game.'],
  ['audit', 'Final audit', 'Checking every claim against what you actually wrote.'],
];
const QUESTION_STAGES = [
  ['followup', 'Thinking it through', 'Working from your pitch, the review and your playtests.'],
  ['audit', 'Checking the answer', 'Making sure it respects your constraints.'],
];
const INDEX = { extract: 0, draft: 1, critic: 2, repair: 2, repair_points: 2, repair_experiments: 2, audit: 3, followup: 0 };

export function tracker(kind, startedAt) {
  const stages = kind === 'question' ? QUESTION_STAGES : REVIEW_STAGES;
  const rows = stages.map(([, title, detail], i) => h('div', { class: 'stage' },
    h('span', { class: 'icon', 'aria-hidden': 'true' }, String(i + 1)), h('div', h('b', title), h('small', detail)), h('span')));
  const elapsed = h('span', { class: 'elapsed' }, '0s');
  const caption = h('p', { class: 'kicker' }, 'In the queue');
  const node = h('div', { class: 'tracker', 'aria-live': 'polite' }, rows);
  const timer = setInterval(() => { elapsed.textContent = Math.round((Date.now() - new Date(startedAt)) / 1000) + 's'; }, 500);
  function update({ state, stage }) {
    const current = state === 'queued' || !stage ? -1 : Math.min(INDEX[stage] ?? 0, stages.length - 1);
    rows.forEach((row, i) => {
      row.className = 'stage' + (i < current ? ' done' : i === current ? ' now' : '');
      row.querySelector('.icon').textContent = i < current ? '✓' : String(i + 1);
      row.lastChild.textContent = '';
    });
    if (current >= 0) rows[current].lastChild.append(elapsed);
    caption.textContent = state === 'queued' ? 'In the queue' : stage === 'repair' ? 'Repairing a weak point' : 'Working';
  }
  update({ state: 'queued' });
  return { node, caption, update, stop: () => clearInterval(timer) };
}
