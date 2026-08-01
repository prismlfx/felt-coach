import { el } from './components.js';
import { RANK_CHARS } from '../engine/cards.js';

function cellTitle(cls) {
  if (cls.length === 2) return `pocket ${cls[0]}s — a pair (6 combos)`;
  const kind = cls[2] === 's' ? 'suited (same suit, 4 combos)' : 'offsuit (different suits, 12 combos)';
  return `${cls[0]}${cls[1]} ${kind}`;
}

// 13x13 hand matrix. actionFor(cls) -> 'raise' | '3bet' | 'call' | 'mix' | 'fold'
export function rangeGrid(actionFor, highlightCls = null, legend = null) {
  const grid = el('div.rgrid');
  for (let a = 12; a >= 0; a--) {
    for (let b = 12; b >= 0; b--) {
      const hi = Math.max(a, b), lo = Math.min(a, b);
      let cls, label;
      if (a === b) { cls = RANK_CHARS[a] + RANK_CHARS[a]; label = cls; }
      else if (b < a) { cls = RANK_CHARS[hi] + RANK_CHARS[lo] + 's'; label = cls.slice(0, 2) + 's'; }
      else { cls = RANK_CHARS[hi] + RANK_CHARS[lo] + 'o'; label = cls.slice(0, 2) + 'o'; }
      const action = actionFor(cls) || 'fold';
      const cell = el(`div.cell.a-${action}${cls === highlightCls ? '.hl' : ''}`, { title: cellTitle(cls) }, label);
      grid.append(cell);
    }
  }
  const legendEl = el('div.rgrid-legend', {},
    ...(legend || [
      ['#a8433a', 'Raise'], ['#2c6e46', 'Call'],
      ['linear-gradient(135deg,#a8433a 50%,#6d6127 50%)', 'Either'], ['#23262a', 'Fold'],
    ]).map(([c, t]) => el('span', {}, el('span.sw', { style: `background:${c}` }), t)));
  const note = el('div.small.muted', { style: 'margin-top:6px' },
    '"s" = suited (both cards the same suit), "o" = offsuit; pairs have no letter. Suited hands sit above the diagonal, offsuit below.');
  return el('div', {}, grid, legendEl, note);
}

// convenience: build actionFor from range sets
export function chartAction({ raise, call, mix, threebet }) {
  return cls => {
    if (threebet?.has(cls)) return '3bet';
    if (raise?.has(cls)) return 'raise';
    if (call?.has(cls)) return 'call';
    if (mix?.has(cls)) return 'mix';
    return 'fold';
  };
}
