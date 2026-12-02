import { h } from '../dom.js';
import { api } from '../api.js';
import { ideaCard } from '../components.js';
import { pitchForm } from './compose.js';

export async function boardView(ctx, { archived = false } = {}) {
  const projects = await api('/projects' + (archived ? '?archived=1' : ''));
  const grid = h('div', { class: 'board' });
  function fill(list) {
    grid.replaceChildren(
      ...(archived ? [] : [h('a', { class: 'card new', href: '/new', dataset: { link: '' } },
        h('span', { class: 'plus', 'aria-hidden': 'true' }, '+'), h('h3', 'Pitch a new game'), h('p', { class: 'lede', style: 'margin:0' }, 'Two sentences. Get the problem that decides whether it works.'))]),
      ...list.map(ideaCard));
    if (archived && !list.length) grid.replaceChildren(h('p', { class: 'empty' }, 'Nothing archived. Archive an idea from its page to tidy your board.'));
  }
  fill(projects);

  // Keep cards for in-flight reviews live without a full reload.
  const live = list => list.some(p => ['queued', 'running'].includes(p.latest?.state));
  if (live(projects)) {
    const timer = setInterval(async () => {
      try { const next = await api('/projects' + (archived ? '?archived=1' : '')); fill(next); if (!live(next)) clearInterval(timer); }
      catch { /* transient; try again next tick */ }
    }, 2500);
    ctx.onCleanup(() => clearInterval(timer));
  }

  const first = !archived && projects.length === 0;
  return h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('div',
      h('p', { class: 'kicker' }, archived ? 'ARCHIVE' : `BOARD · ${projects.length} ${projects.length === 1 ? 'IDEA' : 'IDEAS'}`),
      h('h1', archived ? 'Archived ideas' : first ? 'Pitch your game in two sentences.' : 'Ideas, argued with.'),
      h('p', { class: 'lede' }, archived ? 'Old ideas live here. Nothing is deleted.'
        : 'Greybox finds the problem that decides whether your game works, says what fixing it costs, and gives you a test you can run this weekend.'))),
    archived ? null : pitchForm(ctx, { hero: first }),
    first ? null : grid);
}
