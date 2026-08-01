import { rankOf, suitOf, RANK_CHARS, SUIT_GLYPHS } from '../engine/cards.js';
import { GRADE_META } from '../strategy/coach.js';

// hyperscript helper: el('div.cls', {attr}, ...children)
export function el(spec, attrs = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'onclick') node.addEventListener('click', v);
    else if (k === 'oninput') node.addEventListener('input', v);
    else if (k === 'onchange') node.addEventListener('change', v);
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'style') node.style.cssText = v;
    else if (v !== null && v !== undefined) node.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c.nodeType ? c : document.createTextNode(c));
  }
  return node;
}

export function cardEl(card, size = '') {
  const r = RANK_CHARS[rankOf(card)].replace('T', '10');
  const s = suitOf(card);
  return el(`div.card.s-${s}${size ? '.' + size : ''}.appear`, {},
    el('div.tl', {}, r, el('span.suit', {}, SUIT_GLYPHS[s])),
    el('div.big', {}, SUIT_GLYPHS[s]));
}
export const cardBack = (size = '') => el(`div.card.back${size ? '.' + size : ''}`, {}, '');

export function fmtChips(n, currency = '$') {
  const sign = n < 0 ? '-' : '';
  n = Math.abs(Math.round(n));
  return sign + currency + n.toLocaleString('en-US');
}

export function gradePill(grade) {
  const m = GRADE_META[grade];
  return el(`span.pill.grade-${grade}`, {}, `${m.icon} ${m.label}`);
}

export function modal(content, { closable = true, onClose } = {}) {
  const box = el('div.modal', {}, content);
  const ov = el('div.overlay', {}, box);
  const close = () => { ov.remove(); onClose?.(); };
  if (closable) {
    ov.addEventListener('click', e => { if (e.target === ov) close(); });
    box.append(el('div.spacer'), el('button.btn', { onclick: close }, 'Close'));
  }
  document.body.append(ov);
  return { close, box };
}

export function meter(pctVal, label, color) {
  return el('div.meter', {},
    label ? el('div.small.muted', { style: 'width:130px' }, label) : null,
    el('div.track', {}, el('div.fill', {
      style: `width:${Math.max(0, Math.min(100, pctVal)).toFixed(0)}%${color ? `;background:${color}` : ''}`,
    })),
    el('div.val.num', {}, `${pctVal.toFixed(0)}%`));
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
