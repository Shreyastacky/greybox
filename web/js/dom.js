// DOM helpers. Every piece of dynamic text goes through textContent: model output
// and user input can never become markup.
const SVG_NS = 'http://www.w3.org/2000/svg';

function append(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function apply(node, props = {}) {
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : value);
    else if (key === 'on') for (const [event, fn] of Object.entries(value)) node.addEventListener(event, fn);
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'value') node.value = value;
    // CSSOM, not the style attribute: the CSP forbids inline style attributes.
    else if (key === 'style') node.style.cssText = value;
    else if (key in node && typeof value !== 'string' && key !== 'style') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  return node;
}

/** h('div', { class: 'x', on: { click } }, 'text', child, [more]) */
export function h(tag, props, ...children) {
  if (props instanceof Node || typeof props !== 'object' || props === null || Array.isArray(props)) {
    children.unshift(props);
    props = {};
  }
  return append(apply(document.createElement(tag), props), children);
}

export function s(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return append(node, children);
}

export const $ = (selector, root = document) => root.querySelector(selector);

export function timeAgo(iso) {
  const seconds = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
  const steps = [[60, 's'], [60, 'm'], [24, 'h'], [7, 'd'], [4.35, 'w'], [12, 'mo'], [Infinity, 'y']];
  let n = seconds;
  for (const [size, unit] of steps) {
    if (n < size) return `${Math.floor(n)}${unit} ago`;
    n /= size;
  }
  return '';
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const x = [...b].map(v => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

export function toast(message, { tone = '', detail = '' } = {}) {
  const node = h('div', { class: ['toast', tone] }, h('div', message, detail && h('small', detail)));
  document.getElementById('toasts').append(node);
  setTimeout(() => node.remove(), tone === 'bad' ? 7000 : 3500);
}
