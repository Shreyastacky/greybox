import { h } from '../dom.js';
import { api } from '../api.js';
import { cube } from '../components.js';

export function signinView(onSignedIn) {
  const expired = new URLSearchParams(location.search).get('signin') === 'expired';
  const key = h('input', { class: 'input mono', name: 'key', type: 'password', autocomplete: 'off', placeholder: 'gb_…', required: true, 'aria-describedby': 'signin-help' });
  const error = h('p', { class: 'kicker', role: 'alert', style: 'color:var(--bad)' });
  const submit = h('button', { class: 'btn primary block', type: 'submit' }, 'Sign in');
  const form = h('form', { class: 'panel signin', on: { submit: async e => {
    e.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    try { onSignedIn(await api('/session', { method: 'POST', body: { key: key.value } })); }
    catch (err) { error.textContent = err.message; key.select(); }
    finally { submit.disabled = false; }
  } } },
    h('div', { style: 'display:flex;gap:12px;align-items:center' }, cube(40), h('span', { class: 'kicker' }, 'The senior designer you don’t have')),
    h('h1', 'Sign in to Greybox'),
    expired ? h('div', { class: 'notice warn' }, 'That sign-in link has expired or was already used. Run ', h('code', 'node src/cli/backend.mjs login local'), ' for a new one.') : null,
    h('label', { class: 'field' }, 'Studio key', key),
    error,
    submit,
    h('p', { id: 'signin-help', class: 'lede', style: 'font-size:14px;margin:0' },
      'Running Greybox on this computer? Use the one-click link that ', h('code', 'npm start'), ' prints. Teams sign in with the studio key their admin issued.'));
  return h('div', { class: 'center' }, form);
}
