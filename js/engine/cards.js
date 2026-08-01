// Card = integer 0..51. rank = card >> 2 (0='2' .. 12='A'), suit = card & 3.
export const RANK_CHARS = '23456789TJQKA';
export const SUIT_CHARS = 'shdc';
export const SUIT_GLYPHS = ['♠', '♥', '♦', '♣']; // ♠ ♥ ♦ ♣

export const rankOf = c => c >> 2;
export const suitOf = c => c & 3;
export const makeCard = (rank, suit) => rank * 4 + suit;

export function parseCard(str) {
  const r = RANK_CHARS.indexOf(str[0].toUpperCase());
  const s = SUIT_CHARS.indexOf(str[1].toLowerCase());
  if (r < 0 || s < 0) throw new Error('bad card: ' + str);
  return makeCard(r, s);
}
export const parseCards = str => str.trim().split(/\s+/).map(parseCard);

export const cardCode = c => RANK_CHARS[rankOf(c)] + SUIT_CHARS[suitOf(c)];
export const cardText = c => RANK_CHARS[rankOf(c)] + SUIT_GLYPHS[suitOf(c)];

export function freshDeck() {
  const d = new Array(52);
  for (let i = 0; i < 52; i++) d[i] = i;
  return d;
}

export function shuffle(deck, rng = Math.random) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

// Hand-class label for two hole cards: 'AKs', 'AKo', 'TT'
export function handClass(c1, c2) {
  let r1 = rankOf(c1), r2 = rankOf(c2);
  if (r1 < r2) [r1, r2] = [r2, r1];
  if (r1 === r2) return RANK_CHARS[r1] + RANK_CHARS[r2];
  const suited = suitOf(c1) === suitOf(c2);
  return RANK_CHARS[r1] + RANK_CHARS[r2] + (suited ? 's' : 'o');
}

// All 169 class labels.
export function allClasses() {
  const out = [];
  for (let a = 12; a >= 0; a--) {
    for (let b = a; b >= 0; b--) {
      if (a === b) out.push(RANK_CHARS[a] + RANK_CHARS[b]);
      else {
        out.push(RANK_CHARS[a] + RANK_CHARS[b] + 's');
        out.push(RANK_CHARS[a] + RANK_CHARS[b] + 'o');
      }
    }
  }
  return out;
}

// Expand a class label to its concrete combos.
export function classCombos(cls) {
  const r1 = RANK_CHARS.indexOf(cls[0]);
  const r2 = RANK_CHARS.indexOf(cls[1]);
  const combos = [];
  if (r1 === r2) {
    for (let s1 = 0; s1 < 4; s1++)
      for (let s2 = s1 + 1; s2 < 4; s2++)
        combos.push([makeCard(r1, s1), makeCard(r2, s2)]);
  } else if (cls[2] === 's') {
    for (let s = 0; s < 4; s++) combos.push([makeCard(r1, s), makeCard(r2, s)]);
  } else {
    for (let s1 = 0; s1 < 4; s1++)
      for (let s2 = 0; s2 < 4; s2++)
        if (s1 !== s2) combos.push([makeCard(r1, s1), makeCard(r2, s2)]);
  }
  return combos;
}
