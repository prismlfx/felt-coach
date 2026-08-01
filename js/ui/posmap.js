import { el } from './components.js';

// Position names + plain-English descriptions (9-max).
export const POS_INFO = {
  UTG:  ['Under the Gun', 'first to act preflop — tightest range'],
  UTG1: ['UTG+1', 'second to act, still early position'],
  MP:   ['Middle Position', 'between early and late position'],
  LJ:   ['Lojack', 'three seats before the button'],
  HJ:   ['Hijack', 'two seats before the button'],
  CO:   ['Cutoff', 'one seat before the button'],
  BTN:  ['Button', 'the dealer — acts last postflop, best seat'],
  SB:   ['Small Blind', 'posts half a blind, acts first postflop'],
  BB:   ['Big Blind', 'posts the blind, closes the preflop action'],
};
export const posName = p => POS_INFO[p]?.[0] || p;

// clockwise from the bottom of the diagram (matches the game table's flow)
const ORDER9 = ['BTN', 'SB', 'BB', 'UTG', 'UTG1', 'MP', 'LJ', 'HJ', 'CO'];

// Mini table diagram with the relevant seats highlighted.
// opts: { hero, opener, openerLabel } — opener is the villain seat (raiser/caller).
export function positionMap({ hero = null, opener = null, openerLabel = 'Raiser' } = {}) {
  const n = ORDER9.length;
  const map = el('div.posmap', {}, el('div.pm-oval'));
  ORDER9.forEach((label, i) => {
    const th = (i / n) * Math.PI * 2;
    const x = 50 - 44 * Math.sin(th), y = 50 + 40 * Math.cos(th);
    const cls = label === hero ? '.hero' : label === opener ? '.opener' : '';
    map.append(el(`div.pm-seat${cls}`, {
      style: `left:${x}%;top:${y}%`,
      title: `${posName(label)} — ${POS_INFO[label]?.[1] || ''}`,
    }, label));
    if (label === 'BTN') {
      map.append(el('div.pm-dealer', {
        style: `left:${50 - 32 * Math.sin(th)}%;top:${50 + 27 * Math.cos(th)}%`,
      }, 'D'));
    }
  });
  const legend = el('div.pm-legend');
  if (hero) legend.append(el('span', {},
    el('span.pm-key.hero'), 'You: ', el('b', {}, posName(hero)),
    el('span.muted', {}, ` — ${POS_INFO[hero]?.[1] || ''}`)));
  if (opener) legend.append(el('span', {},
    el('span.pm-key.opener'), `${openerLabel}: `, el('b', {}, posName(opener)),
    el('span.muted', {}, ` — ${POS_INFO[opener]?.[1] || ''}`)));
  return el('div.pm-box', {}, map, legend.children.length ? legend : null);
}

// Full glossary (used in Theory): map plus every seat spelled out.
export function positionGlossary() {
  return el('div', {},
    positionMap({}),
    el('div.spacer'),
    el('div', { style: 'columns:2;gap:18px;max-width:640px' },
      ...ORDER9.map(p => el('div.small', { style: 'break-inside:avoid;padding:3px 0' },
        el('b.gold', {}, p), ` ${posName(p)}`,
        el('div.muted', {}, POS_INFO[p][1])))));
}
