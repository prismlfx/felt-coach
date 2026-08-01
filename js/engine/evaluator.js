// 5-7 card evaluator. Returns a comparable integer; higher wins.
// Score = category packed with five base-13 tiebreak ranks.
export const CAT = {
  HIGH: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4,
  FLUSH: 5, FULL_HOUSE: 6, QUADS: 7, STRAIGHT_FLUSH: 8,
};
export const CAT_NAMES = [
  'high card', 'a pair', 'two pair', 'three of a kind', 'a straight',
  'a flush', 'a full house', 'four of a kind', 'a straight flush',
];
const B = 13, B5 = B * B * B * B * B;
export const catOf = score => Math.floor(score / B5);

const WHEEL = (1 << 12) | 0b1111; // A,5,4,3,2

function straightHigh(mask) {
  for (let hi = 12; hi >= 4; hi--) {
    const need = 0b11111 << (hi - 4);
    if ((mask & need) === need) return hi;
  }
  if ((mask & WHEEL) === WHEEL) return 3; // 5-high
  return -1;
}

function pack(cat, t) {
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * B + (t[i] ?? 0);
  return v;
}

export function evaluate(cards) {
  const counts = new Array(13).fill(0);
  const suitCount = [0, 0, 0, 0];
  for (const c of cards) { counts[c >> 2]++; suitCount[c & 3]++; }

  let flushSuit = -1;
  for (let s = 0; s < 4; s++) if (suitCount[s] >= 5) flushSuit = s;
  if (flushSuit >= 0) {
    let fm = 0;
    for (const c of cards) if ((c & 3) === flushSuit) fm |= 1 << (c >> 2);
    const sh = straightHigh(fm);
    if (sh >= 0) return pack(CAT.STRAIGHT_FLUSH, [sh]);
    const fr = [];
    for (let r = 12; r >= 0 && fr.length < 5; r--) if (fm & (1 << r)) fr.push(r);
    // stash for below: flush beats straight/trips but not FH/quads
    var flushScore = pack(CAT.FLUSH, fr);
  }

  const quads = [], trips = [], pairs = [], singles = [];
  for (let r = 12; r >= 0; r--) {
    if (counts[r] === 4) quads.push(r);
    else if (counts[r] === 3) trips.push(r);
    else if (counts[r] === 2) pairs.push(r);
    else if (counts[r] === 1) singles.push(r);
  }

  if (quads.length) {
    const kickers = [...quads.slice(1), ...trips, ...pairs, ...singles];
    return pack(CAT.QUADS, [quads[0], Math.max(...kickers, 0)]);
  }
  if (trips.length && (trips.length > 1 || pairs.length)) {
    const pairRank = trips.length > 1 ? trips[1] : pairs[0];
    return pack(CAT.FULL_HOUSE, [trips[0], pairRank]);
  }
  if (flushSuit >= 0) return flushScore;

  let mask = 0;
  for (let r = 0; r < 13; r++) if (counts[r]) mask |= 1 << r;
  const sh = straightHigh(mask);
  if (sh >= 0) return pack(CAT.STRAIGHT, [sh]);

  if (trips.length) return pack(CAT.TRIPS, [trips[0], ...singles.slice(0, 2)]);
  if (pairs.length >= 2) {
    const kick = Math.max(...singles, ...(pairs.length > 2 ? [pairs[2]] : []));
    return pack(CAT.TWO_PAIR, [pairs[0], pairs[1], kick]);
  }
  if (pairs.length === 1) return pack(CAT.PAIR, [pairs[0], ...singles.slice(0, 3)]);
  return pack(CAT.HIGH, singles.slice(0, 5));
}

const RANK_PLURAL = ['2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', '10s', 'jacks', 'queens', 'kings', 'aces'];
const RANK_WORD = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king', 'ace'];
const RANK_PLURAL_ES = ['doses', 'treses', 'cuatros', 'cincos', 'seises', 'sietes', 'ochos', 'nueves', 'dieces', 'jotas', 'damas', 'reyes', 'ases'];
const RANK_WORD_ES = ['dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'jota', 'dama', 'rey', 'as'];

// Human description, e.g. "two pair, aces and 9s"
export function describe(score) {
  const cat = catOf(score);
  const t = [];
  let v = score - cat * B5;
  for (let i = 4; i >= 0; i--) { t[i] = v % B; v = Math.floor(v / B); }
  const R = i => RANK_PLURAL[t[i]];
  const W = i => RANK_WORD[t[i]];
  switch (cat) {
    case CAT.STRAIGHT_FLUSH: return t[0] === 12 ? 'a royal flush' : `a straight flush, ${W(0)} high`;
    case CAT.QUADS: return `quad ${R(0)}`;
    case CAT.FULL_HOUSE: return `a full house, ${R(0)} full of ${R(1)}`;
    case CAT.FLUSH: return `a flush, ${W(0)} high`;
    case CAT.STRAIGHT: return `a straight, ${t[0] === 3 ? '5' : W(0)} high`;
    case CAT.TRIPS: return `three ${R(0)}`;
    case CAT.TWO_PAIR: return `two pair, ${R(0)} and ${R(1)}`;
    case CAT.PAIR: return `a pair of ${R(0)}`;
    default: return `${W(0)} high`;
  }
}

// Spanish hand names as heard at Mexican tables.
export function describeEs(score) {
  const cat = catOf(score);
  const t = [];
  let v = score - cat * B5;
  for (let i = 4; i >= 0; i--) { t[i] = v % B; v = Math.floor(v / B); }
  const R = i => RANK_PLURAL_ES[t[i]];
  const W = i => RANK_WORD_ES[t[i]];
  switch (cat) {
    case CAT.STRAIGHT_FLUSH: return t[0] === 12 ? 'escalera real' : `escalera de color al ${W(0)}`;
    case CAT.QUADS: return `póker de ${R(0)}`;
    case CAT.FULL_HOUSE: return `full de ${R(0)} con ${R(1)}`;
    case CAT.FLUSH: return `color al ${W(0)}`;
    case CAT.STRAIGHT: return `escalera al ${t[0] === 3 ? 'cinco' : W(0)}`;
    case CAT.TRIPS: return `tercia de ${R(0)}`;
    case CAT.TWO_PAIR: return `doble par, ${R(0)} y ${R(1)}`;
    case CAT.PAIR: return `par de ${R(0)}`;
    default: return `carta alta: ${W(0)}`;
  }
}
