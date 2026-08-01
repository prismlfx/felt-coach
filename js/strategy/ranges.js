import { RANK_CHARS, classCombos } from '../engine/cards.js';

// ---------- range notation parser ----------
// Supports: "TT" "77+" "77-33" "AKs" "ATs+" "A5s-A2s" "AJo+" "KQo" (comma separated)
export function parseRange(notation) {
  const set = new Set();
  if (!notation) return set;
  for (let token of notation.split(',')) {
    token = token.trim();
    if (!token) continue;
    const add = cls => set.add(cls);
    const R = ch => RANK_CHARS.indexOf(ch.toUpperCase());

    let m;
    if ((m = token.match(/^([2-9TJQKA])\1(\+)?$/i))) {
      const lo = R(m[1]);
      const hi = m[2] ? 12 : lo;
      for (let r = lo; r <= hi; r++) add(RANK_CHARS[r] + RANK_CHARS[r]);
    } else if ((m = token.match(/^([2-9TJQKA])\1-([2-9TJQKA])\2$/i))) {
      let a = R(m[1]), b = R(m[2]);
      if (a > b) [a, b] = [b, a];
      for (let r = a; r <= b; r++) add(RANK_CHARS[r] + RANK_CHARS[r]);
    } else if ((m = token.match(/^([2-9TJQKA])([2-9TJQKA])(s|o)(\+)?$/i))) {
      let hiR = R(m[1]), loR = R(m[2]);
      if (hiR < loR) [hiR, loR] = [loR, hiR];
      const suf = m[3].toLowerCase();
      const top = m[4] ? hiR - 1 : loR;
      for (let r = loR; r <= top; r++) add(RANK_CHARS[hiR] + RANK_CHARS[r] + suf);
    } else if ((m = token.match(/^([2-9TJQKA])([2-9TJQKA])(s|o)-([2-9TJQKA])([2-9TJQKA])(s|o)$/i))) {
      const hi1 = R(m[1]), lo1 = R(m[2]), hi2 = R(m[4]), lo2 = R(m[5]);
      if (hi1 !== hi2 || m[3].toLowerCase() !== m[6].toLowerCase())
        throw new Error('bad range token: ' + token);
      const a = Math.min(lo1, lo2), b = Math.max(lo1, lo2);
      for (let r = a; r <= b; r++) add(RANK_CHARS[hi1] + RANK_CHARS[r] + m[3].toLowerCase());
    } else {
      throw new Error('bad range token: ' + token);
    }
  }
  return set;
}

const comboCount = cls => (cls.length === 2 ? 6 : cls[2] === 's' ? 4 : 12);

export function rangeCombosCount(set) {
  let n = 0;
  for (const cls of set) n += comboCount(cls);
  return n;
}
export const rangePercent = set => rangeCombosCount(set) / 1326;

// Expand to concrete combos for equity sampling. weightsByClass: optional Map cls->weight.
export function expandRange(set, deadCards = [], weightsByClass = null) {
  const dead = new Set(deadCards);
  const combos = [], weights = [];
  for (const cls of set) {
    const w = weightsByClass ? (weightsByClass.get(cls) ?? 1) : 1;
    if (w <= 0) continue;
    for (const [a, b] of classCombos(cls)) {
      if (dead.has(a) || dead.has(b)) continue;
      combos.push([a, b]);
      weights.push(w);
    }
  }
  return { combos, weights };
}

export function unionRanges(...sets) {
  const out = new Set();
  for (const s of sets) if (s) for (const c of s) out.add(c);
  return out;
}

// ---------- preflop charts ----------
// Baseline ≈ GTO open ranges, 100bb, 9-max, lightly simplified. Mixed-frequency
// border hands live in `mix` and are graded "fine either way".
// 6-max tables use the LJ/HJ/CO/BTN/SB charts (an LJ open ≈ 6-max UTG).

const C = parseRange; // shorthand

export const RFI = {
  UTG:  { open: C('66+, ATs+, KTs+, QTs+, JTs, T9s, 98s, A5s, A4s, AJo+, KQo'),
          mix: C('55, 44, A9s, A8s, A3s, 87s, ATo') },
  UTG1: { open: C('55+, A9s+, KTs+, QTs+, JTs, T9s, 98s, 87s, A5s-A3s, AJo+, KQo'),
          mix: C('44, 33, A8s, K9s, Q9s, 76s, ATo') },
  MP:   { open: C('44+, A8s+, A5s-A2s, K9s+, Q9s+, J9s+, T9s, 98s, 87s, 76s, ATo+, KJo+'),
          mix: C('33, 22, A7s, A6s, K8s, T8s, 65s, A9o, QJo') },
  LJ:   { open: C('33+, A2s+, K9s+, Q9s+, J9s+, T8s+, 98s, 87s, 76s, 65s, ATo+, KTo+, QJo'),
          mix: C('22, K8s, Q8s, J8s, T7s, 54s, A9o, A8o, QTo') },
  HJ:   { open: C('22+, A2s+, K8s+, Q9s+, J9s+, T8s+, 97s+, 87s, 76s, 65s, 54s, A9o+, KTo+, QTo+, JTo'),
          mix: C('K7s, Q8s, J8s, T7s, 96s, 86s, A8o, T9o') },
  CO:   { open: C('22+, A2s+, K5s+, Q8s+, J8s+, T7s+, 97s+, 86s+, 76s, 65s, 54s, A8o+, KTo+, QTo+, JTo, T9o'),
          mix: C('K4s, K3s, Q7s, J7s, T6s, 96s, 85s, 75s, 64s, A7o, A6o, K9o, Q9o, J9o') },
  BTN:  { open: C('22+, A2s+, K2s+, Q4s+, J6s+, T6s+, 96s+, 85s+, 75s+, 64s+, 54s, 43s, A2o+, K9o+, Q9o+, J8o+, T8o+, 98o, 87o'),
          mix: C('Q3s, Q2s, J5s, J4s, T5s, 95s, 84s, 74s, 63s, 53s, K8o, Q8o, J7o, T7o, 97o, 86o, 76o') },
  SB:   { open: C('22+, A2s+, K4s+, Q6s+, J7s+, T7s+, 96s+, 86s+, 75s+, 65s, 54s, A2o+, K9o+, Q9o+, J9o+, T9o, 98o'),
          mix: C('K3s, K2s, Q5s, Q4s, J6s, T6s, 95s, 85s, 74s, 64s, 53s, 43s, K8o, Q8o, J8o, T8o, 87o') },
};

// Facing a single raise (hero in position behind the opener, not in the blinds).
export const VS_OPEN = {
  EP: { v3: C('QQ+, AKs, AKo'), b3: C('A5s, A4s'),
        call: C('JJ-55, AQs-ATs, KQs, KJs, QJs, JTs, T9s, 98s, AQo'),
        mix: C('44, 33, KTs, QTs, 87s, AJo, KQo') },
  MP: { v3: C('JJ+, AQs+, AKo'), b3: C('A5s, A4s, 76s'),
        call: C('TT-44, AJs-ATs, KQs-KTs, QJs, QTs, JTs, T9s, 98s, 87s, AQo'),
        mix: C('33, 22, A9s, J9s, 65s, KQo, AJo') },
  CO: { v3: C('TT+, AQs+, AQo+'), b3: C('A5s-A3s, 76s, 65s'),
        call: C('99-22, AJs-A9s, KQs-KTs, QJs, QTs, JTs, T9s, 98s, 87s, AJo, KQo'),
        mix: C('A8s, K9s, J9s, T8s, 54s, ATo, KJo, QJo') },
  // used when hero is SB facing a BTN/CO steal — 3-bet or fold
  BTN: { v3: C('99+, ATs+, AJo+, KQs, KQo'), b3: C('A5s-A2s, K9s, 87s, 76s'),
        call: C(''),
        mix: C('88, 77, KJs, KTs, QJs, JTs, T9s, ATo') },
};

// BB 3-betting vs opens (calls are decided by price + playability, not a chart).
export const BB_3BET = {
  EP: { v3: C('QQ+, AKs, AKo'), b3: C('A5s') },
  MP: { v3: C('JJ+, AQs+, AKo'), b3: C('A5s, A4s') },
  LP: { v3: C('99+, ATs+, AJo+, KQs'), b3: C('A5s-A2s, K8s, K7s, Q9s, J9s, 87s, 76s, 65s') },
  SB: { v3: C('88+, A9s+, ATo+, KJs+, KQo'), b3: C('A5s-A2s, K7s, Q8s, J8s, T8s, 76s, 65s, 54s') },
};

// Everything the BB can profitably see a flop with vs a normal open, price permitting.
export const BB_PLAYABLE = C(
  '22+, A2s+, K2s+, Q2s+, J4s+, T6s+, 96s+, 86s+, 75s+, 64s+, 53s+, 43s, ' +
  'A2o+, K9o+, Q8o+, J8o+, T8o+, 97o+, 87o, 76o');

// We opened and got 3-bet.
export const VS_3BET = {
  EP: { v4: C('QQ+, AKs, AKo'), b4: C('A5s'),
        call: C('JJ-88, AQs, AJs, KQs, QJs, JTs'),
        mix: C('77, 66, ATs, KJs, T9s, 98s, AQo') },
  LP: { v4: C('QQ+, AKs, AKo'), b4: C('A5s, A4s'),
        call: C('JJ-44, AQs-ATs, KQs, KJs, QJs, JTs, T9s, 98s, 87s, 76s, AQo'),
        mix: C('33, 22, A9s, KTs, QTs, 65s, AJo, KQo') },
};

// Over-limping behind limpers is fine with these (position + multiway playability).
export const OVERLIMP_OK = C('66-22, A5s-A2s, 87s, 76s, 65s, 54s, T9s, 98s, QJs, JTs');

// Map a table position label to the opener bucket used by VS_OPEN / BB_3BET.
export function openerBucket(posLabel) {
  if (['UTG', 'UTG1', 'MP'].includes(posLabel)) return 'EP';
  if (['LJ', 'HJ'].includes(posLabel)) return 'MP';
  if (posLabel === 'CO') return 'CO';
  return posLabel === 'SB' ? 'SB' : 'BTN';
}

export function rfiChartFor(posLabel) {
  return RFI[posLabel] || null; // BB never opens; missing labels handled by caller
}

// Iso-raising limpers uses a TIGHTER range than opening first-in: a limper has
// shown they want to play and (at loose tables) will call, so the fold equity
// that justifies thin opens disappears. One seat tighter than your own chart.
export const ISO_MAP = {
  BTN: 'CO', CO: 'HJ', HJ: 'LJ', LJ: 'MP', MP: 'UTG1', UTG1: 'UTG', UTG: 'UTG', SB: 'HJ',
};
export function isoChartFor(posLabel) {
  return RFI[ISO_MAP[posLabel] || posLabel] || RFI.UTG;
}
