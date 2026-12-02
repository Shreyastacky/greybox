import { h, $, toast } from './dom.js';
import { api, ApiError } from './api.js';
import { brand } from './components.js';
import { signinView } from './views/signin.js';
import { boardView } from './views/board.js';
import { composeView } from './views/compose.js';
import { projectView } from './views/project.js';

const UUID = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const routes = [
  [/^\/$/, () => boardView(ctx), 'board'],
  [/^\/archive$/, () => boardView(ctx, { archived: true }), 'archive'],
  [/^\/new$/, () => composeView(ctx), 'new'],
  [new RegExp(`^/p/${UUID}$`), m => projectView(ctx, m[1]), 'board'],
  [new RegExp(`^/p/${UUID}/r/(\\d+)$`), m => projectView(ctx, m[1], Number(m[2])), 'board'],
  [new RegExp(`^/p/${UUID}/revise$`), m => composeView(ctx, m[1]), 'board'],
];

const app = $('#app');
let main;
let navLinks = {};
let modelChip;
let renderId = 0;
let cleanups = [];

const ctx = {
  session: null,
  navigate(path, { replace = false } = {}) {
    history[replace ? 'replaceState' : 'pushState'](null, '', path);
    render({ scroll: true });
  },
  reload: () => render({ quiet: true }),
  onCleanup: fn => cleanups.push(fn),
  refreshNav,
  ask: () => {},
};

// ---- theme: auto (system) → light → dark ----
const THEMES = ['auto', 'light', 'dark'];
function theme() { try { return localStorage.getItem('gb-theme') ?? 'auto'; } catch { return 'auto'; } }
function applyTheme(value) {
  if (value === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = value;
  try { localStorage.setItem('gb-theme', value); } catch { /* private mode */ }
}
applyTheme(theme());

function shell() {
  const link = (href, text, key) => (navLinks[key] = h('a', { href, dataset: { link: '' } }, text));
  modelChip = h('div', { class: 'chip-model' });
  const themeBtn = h('button', { class: 'btn ghost small', type: 'button', on: { click: () => {
    const next = THEMES[(THEMES.indexOf(theme()) + 1) % THEMES.length];
    applyTheme(next);
    themeBtn.textContent = 'Theme: ' + next;
  } } }, 'Theme: ' + theme());
  const signOut = async () => {
    try { await api('/session', { method: 'DELETE' }); } catch { /* signing out anyway */ }
    ctx.session = null;
    history.replaceState(null, '', '/');
    boot();
  };
  main = h('main', { class: 'main', id: 'main', tabindex: '-1' });
  app.replaceChildren(h('div', { class: 'shell' },
    h('nav', { class: 'rail', 'aria-label': 'Greybox' },
      brand(), h('p', { class: 'tagline' }, 'THE SENIOR DESIGNER YOU DON’T HAVE'),
      h('div', { class: 'nav' }, link('/', 'Board', 'board'), link('/new', '＋ New pitch', 'new'), link('/archive', 'Archive', 'archive')),
      h('div', { class: 'spacer' }),
      modelChip,
      h('div', { class: 'rail-actions' }, themeBtn, h('button', { class: 'btn ghost small', type: 'button', on: { click: signOut } }, 'Sign out'))),
    h('div', h('header', { class: 'topbar' }, brand(), h('div', { class: 'row-actions' },
      h('a', { class: 'btn small primary', href: '/new', dataset: { link: '' } }, 'New pitch'),
      h('button', { class: 'btn small ghost', type: 'button', on: { click: signOut } }, 'Sign out'))), main)));
  refreshNav();
}

function refreshNav() {
  const m = ctx.session?.model;
  const demo = !m || m.provider === 'mock';
  modelChip.replaceChildren(h('span', { class: ['dot', demo && 'demo'], 'aria-hidden': 'true' }),
    h('div', h('strong', demo ? 'Demo model' : m.provider), h('small', demo ? 'Simulated reviews' : m.model)));
}

async function render({ quiet = false, scroll = false } = {}) {
  if (!ctx.session) return;
  const id = ++renderId;
  for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
  ctx.ask = () => {};
  const path = location.pathname;
  const match = routes.map(([re, view, nav]) => [path.match(re), view, nav]).find(([m]) => m);
  for (const [key, a] of Object.entries(navLinks)) a.setAttribute('aria-current', match?.[2] === key ? 'page' : 'false');
  if (!match) { main.replaceChildren(notFound()); return; }
  if (!quiet) main.replaceChildren(h('div', { class: 'page' }, h('div', { class: 'skeleton', style: 'min-height:220px' })));
  const y = window.scrollY;
  try {
    const node = await match[1](match[0]);
    if (id !== renderId) return; // a newer navigation won
    main.replaceChildren(node);
    if (scroll) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); } else if (quiet) window.scrollTo(0, y);
    document.title = (main.querySelector('h1')?.textContent ?? main.querySelector('h3')?.textContent ?? 'Board') + ' · Greybox';
  } catch (err) {
    if (id !== renderId) return;
    if (err instanceof ApiError && err.status === 401) { ctx.session = null; return boot(); }
    main.replaceChildren(err instanceof ApiError && err.status === 404 ? notFound() : failure(err));
  }
}

const notFound = () => h('div', { class: 'page' }, h('div', { class: 'empty' }, h('h2', 'Nothing here.'),
  h('p', 'This idea may belong to another studio, or the link is wrong.'), h('p', h('a', { href: '/', dataset: { link: '' } }, 'Back to the board'))));
const failure = err => h('div', { class: 'page' }, h('div', { class: 'notice bad' }, h('h2', 'Something went wrong.'), h('p', err.message),
  err.requestId ? h('small', { class: 'kicker' }, 'Request ' + err.requestId) : null, h('div', h('button', { class: 'btn small', type: 'button', on: { click: () => render() } }, 'Try again'))));

document.addEventListener('click', e => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  if (a.getAttribute('href') !== location.pathname) ctx.navigate(a.getAttribute('href'));
});
window.addEventListener('popstate', () => render({ scroll: true }));

async function boot() {
  try {
    ctx.session = await api('/session');
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) {
      app.replaceChildren(signinView(session => {
        ctx.session = session;
        history.replaceState(null, '', '/');
        boot();
      }));
      return;
    }
    app.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'notice bad signin' }, h('h1', 'Greybox is offline.'), h('p', err.message),
      h('button', { class: 'btn', type: 'button', on: { click: boot } }, 'Retry'))));
    return;
  }
  if (location.search.includes('signin=')) history.replaceState(null, '', location.pathname);
  shell();
  render({ scroll: true });
}

window.addEventListener('unhandledrejection', e => { toast(e.reason?.message ?? 'Unexpected error.', { tone: 'bad' }); });
boot();
