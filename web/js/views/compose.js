import { h, toast } from '../dom.js';
import { api } from '../api.js';
import { INTENSITY, dial } from '../components.js';

const EXAMPLE = {
  title: 'Last Light',
  pitch: 'A roguelike where you are a lighthouse keeper. At night storms break parts of the lighthouse and you repair them to keep ships safe; at dawn you trade salvage with passing ships for upgrades.',
  platform: 'PC', team: 'Solo', timeline: '6 months', references: 'FTL, Darkwood',
};
const PLACEHOLDER = 'A roguelike where you’re a lighthouse keeper. At night, storms break the lighthouse and you repair it; at dawn, you trade salvage with passing ships…';

const titleFrom = pitch => {
  const words = pitch.replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ').replace(/[.,;:!?]+$/, '');
  return (words.length > 60 ? words.slice(0, 60) : words) || 'Untitled idea';
};

/**
 * The pitch box. New project by default; pass `project` + `initial` to revise.
 * `hero` renders it as the board's front door, `full` opens the details.
 */
export function pitchForm(ctx, { project = null, initial = null, hero = false, full = false, prefix = '' } = {}) {
  let intensity = initial?.intensity ?? 'honest';
  const ctxIn = initial?.context ?? {};
  const pitch = h('textarea', { class: 'input pitch', name: 'pitch', maxLength: 8000, rows: 4, placeholder: PLACEHOLDER, required: true,
    'aria-label': 'Your game pitch', value: (initial?.pitch ?? '') + prefix });
  const counter = h('span', { class: 'counter' });
  const field = (label, name, value, props = {}) => h('label', { class: ['field', props.wide && 'wide'] }, label,
    props.hint ? h('span', { class: 'hint' }, ' · ', props.hint) : null,
    h(props.multiline ? 'textarea' : 'input', { class: 'input', name, value: value ?? '', maxLength: props.max ?? 160, rows: props.multiline ? 3 : undefined, placeholder: props.placeholder ?? '' }));
  const details = h('details', { class: 'details', open: full || Boolean(project) },
    h('summary', 'Details that change the advice'),
    h('div', { class: 'grid2' },
      field('Working title', 'title', initial?.title, { max: 100, placeholder: 'Auto from your pitch' }),
      field('Platform', 'platform', ctxIn.platform, { placeholder: 'PC, Switch, Roblox…' }),
      field('Team', 'team', ctxIn.team, { placeholder: 'Solo, 2 people…' }),
      field('Timeline', 'timeline', ctxIn.timeline, { placeholder: '6 weekends, 1 year…' }),
      field('Reference games', 'references', ctxIn.references?.join(', '), { max: 800, wide: true, hint: 'comma-separated', placeholder: 'Hades, FTL' }),
      field('Must stay true', 'requirements', ctxIn.requirements?.join('\n'), { max: 2000, wide: true, multiline: true,
        hint: 'one per line; the advice is never allowed to break these', placeholder: 'Both players must participate.' })));
  const submit = h('button', { class: 'btn primary', type: 'submit' });
  const label = () => { submit.replaceChildren(INTENSITY[intensity].action, h('span', { class: 'kbd' }, 'Ctrl ↵')); };
  label();
  const update = () => {
    const n = pitch.value.length;
    counter.textContent = n < 20 ? 'Two sentences is plenty' : `${n} / 8000`;
    counter.classList.toggle('over', n > 8000);
  };
  pitch.addEventListener('input', update);
  update();

  const form = h('form', { class: ['pitchbox', hero && 'hero'], on: { submit: send, keydown: e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(e); } } },
    pitch,
    h('div', { class: 'row' },
      h('div', dial(intensity, v => { intensity = v; label(); })),
      h('div', { style: 'display:flex;gap:10px;align-items:center' }, counter,
        project ? null : h('button', { class: 'btn ghost small', type: 'button', on: { click: example } }, 'Use an example'),
        submit)),
    details);

  function example() {
    pitch.value = EXAMPLE.pitch;
    details.open = true;
    for (const k of ['title', 'platform', 'team', 'timeline', 'references']) form.elements[k].value = EXAMPLE[k];
    update();
    pitch.focus();
  }

  async function send(e) {
    e.preventDefault();
    if (submit.disabled) return;
    const text = pitch.value.trim();
    if (!text) { pitch.focus(); toast('Write your pitch first. Two sentences is enough.'); return; }
    const v = name => form.elements[name].value.trim();
    const body = {
      title: v('title') || titleFrom(text), pitch: text, intensity,
      context: {
        ...(ctxIn.balance ? { balance:ctxIn.balance } : {}),
        ...(ctxIn.strategy ? { strategy:ctxIn.strategy } : {}),
        ...(ctxIn.timing ? { timing:ctxIn.timing } : {}),
        platform: v('platform'), team: v('team'), timeline: v('timeline'),
        references: v('references').split(',').map(x => x.trim()).filter(Boolean).slice(0, 8),
        requirements: v('requirements').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 8),
      },
    };
    submit.disabled = true;
    try {
      const out = await api(project ? `/projects/${project.id}/revisions` : '/projects', { method: 'POST', body, idempotent: true });
      ctx.navigate('/p/' + out.project.id);
    } catch (err) {
      toast(err.message, { tone: 'bad', detail: err.requestId ? 'Request ' + err.requestId.slice(0, 8) : '' });
    } finally { submit.disabled = false; }
  }
  queueMicrotask(() => { if (hero || full || project) pitch.focus(); });
  return form;
}

export async function composeView(ctx, projectId = null) {
  let project = null;
  let initial = null;
  if (projectId) {
    project = await api('/projects/' + projectId);
    initial = project.revisions.at(-1)?.brief ?? null;
  }
  return h('div', { class: 'page', style: 'max-width:860px' },
    h('div', { class: 'page-head' }, h('div',
      h('p', { class: 'kicker' }, project ? `${project.title} · REVISION ${project.revisions.length + 1}` : 'NEW PITCH'),
      h('h1', project ? 'Revise the pitch.' : 'Pitch it in two sentences.'),
      h('p', { class: 'lede' }, project
        ? 'Change what the player does, cut what didn’t work. Your playtest notes and feedback carry forward into the next review.'
        : 'Say what the player does and what makes it different. Add your team and timeline so the advice fits what you can build.'))),
    pitchForm(ctx, { project, initial, full: !project }));
}
