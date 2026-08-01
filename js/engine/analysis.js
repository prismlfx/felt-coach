import { rankOf, suitOf, RANK_CHARS } from './cards.js';
import { evaluate, catOf, CAT } from './evaluator.js';

// Made-hand classes ordered by strength for coach logic.
export const MADE = {
  AIR: 0, ACE_HIGH: 1, UNDERPAIR: 2, WEAK_PAIR: 3, MID_PAIR: 4,
  TOP_PAIR: 5, TOP_PAIR_GK: 6, OVERPAIR: 7, TWO_PAIR: 8, TRIPS: 9,
  SET: 10, STRAIGHT: 11, FLUSH: 12, FULL_HOUSE: 13, QUADS: 14, STRAIGHT_FLUSH: 15,
};
export const MADE_NAMES = [
  'no made hand', 'ace high', 'a pocket pair below the board', 'bottom pair', 'middle pair',
  'top pair', 'top pair, good kicker', 'an overpair', 'two pair', 'trips',
  'a set', 'a straight', 'a flush', 'a full house', 'quads', 'a straight flush',
];

function straightComplete(mask) {
  for (let hi = 12; hi >= 4; hi--) {
    const need = 0b11111 << (hi - 4);
    if ((mask & need) === need) return true;
  }
  return (mask & ((1 << 12) | 0b1111)) === ((1 << 12) | 0b1111);
}

// Analyze hero's hand relative to the board: made class + draws + outs estimate.
export function analyzeHand(hole, board) {
  const [h1, h2] = hole;
  const hr = [rankOf(h1), rankOf(h2)].sort((a, b) => b - a);
  const boardRanks = board.map(rankOf).sort((a, b) => b - a);
  const topBoard = boardRanks[0];
  const score = evaluate(hole.concat(board));
  const cat = catOf(score);
  const isPocketPair = hr[0] === hr[1];
  const boardPaired = new Set(boardRanks).size < boardRanks.length;
  const boardTripsRank = boardRanks.find(r => boardRanks.filter(x => x === r).length >= 3);
  const holeMatches = [...new Set(hr.filter(r => boardRanks.includes(r)))];
  const noMade = () => (hr[0] === 12 ? MADE.ACE_HIGH : MADE.AIR);

  const pairClassOf = (pairRank, kicker) => {
    const distinct = [...new Set(boardRanks)];
    if (pairRank === topBoard) return kicker >= 8 ? MADE.TOP_PAIR_GK : MADE.TOP_PAIR; // kicker T+
    if (pairRank === distinct[distinct.length - 1]) return MADE.WEAK_PAIR;
    return MADE.MID_PAIR;
  };

  let made = MADE.AIR;
  if (cat >= CAT.STRAIGHT) {
    made = {
      [CAT.STRAIGHT]: MADE.STRAIGHT, [CAT.FLUSH]: MADE.FLUSH,
      [CAT.FULL_HOUSE]: MADE.FULL_HOUSE, [CAT.QUADS]: MADE.QUADS,
      [CAT.STRAIGHT_FLUSH]: MADE.STRAIGHT_FLUSH,
    }[cat];
  } else if (cat === CAT.TRIPS) {
    if (isPocketPair) made = MADE.SET;
    else if (boardTripsRank !== undefined && !holeMatches.length) made = noMade(); // playing board trips
    else made = MADE.TRIPS;
  } else if (cat === CAT.TWO_PAIR) {
    if (isPocketPair && !boardRanks.includes(hr[0])) {
      // pocket pair + board pair is really an overpair/underpair situation
      made = hr[0] > topBoard ? MADE.OVERPAIR : MADE.UNDERPAIR;
    } else if (boardPaired && holeMatches.length === 1) {
      // one real pair + a pair on the board — plays like one pair
      const pairRank = holeMatches[0];
      made = pairClassOf(pairRank, pairRank === hr[0] ? hr[1] : hr[0]);
    } else if (boardPaired && holeMatches.length === 0) {
      made = noMade(); // both pairs on the board
    } else made = MADE.TWO_PAIR;
  } else if (cat === CAT.PAIR) {
    if (isPocketPair) {
      made = hr[0] > topBoard ? MADE.OVERPAIR : MADE.UNDERPAIR;
    } else if (holeMatches.length) {
      const pairRank = holeMatches[0];
      made = pairClassOf(pairRank, pairRank === hr[0] ? hr[1] : hr[0]);
    } else made = noMade(); // the pair is on the board
  } else {
    made = noMade();
  }

  // Draws (meaningful on flop/turn only)
  const draws = { fd: false, nutFd: false, bdfd: false, oesd: false, gutshot: false, overcards: 0 };
  let outs = 0;
  if (board.length >= 3 && board.length < 5 && made < MADE.STRAIGHT) {
    // flush draw: 4 of a suit using at least one hole card
    const suitCounts = [0, 0, 0, 0], holeSuitCount = [0, 0, 0, 0];
    for (const c of board) suitCounts[suitOf(c)]++;
    for (const c of hole) { suitCounts[suitOf(c)]++; holeSuitCount[suitOf(c)]++; }
    for (let s = 0; s < 4; s++) {
      if (suitCounts[s] === 4 && holeSuitCount[s] >= 1) {
        draws.fd = true;
        draws.nutFd = hole.some(c => suitOf(c) === s && rankOf(c) === 12);
        outs += 9;
      }
      if (board.length === 3 && suitCounts[s] === 3 && holeSuitCount[s] === 2) draws.bdfd = true;
    }
    // straight draws: count distinct ranks that complete a straight using >=1 hole card
    let mask = 0;
    for (const c of hole.concat(board)) mask |= 1 << rankOf(c);
    let boardMask = 0;
    for (const c of board) boardMask |= 1 << rankOf(c);
    if (!straightComplete(mask)) {
      let completing = 0;
      for (let r = 0; r < 13; r++) {
        if (mask & (1 << r)) continue;
        if (straightComplete(mask | (1 << r)) && !straightComplete(boardMask | (1 << r))) {
          completing++;
        }
      }
      if (completing >= 2) { draws.oesd = true; outs += 8; }
      else if (completing === 1) { draws.gutshot = true; outs += 4; }
    }
    // overcards to the board (only when unpaired; not stacked on top of big draws)
    if (made <= MADE.ACE_HIGH) {
      draws.overcards = (hr[0] > topBoard ? 1 : 0) + (hr[1] > topBoard ? 1 : 0);
      if (!draws.fd && !draws.oesd) outs += draws.overcards * 3;
    }
    // avoid double-counting fd+oesd overlap (2 cards complete both)
    if (draws.fd && draws.oesd) outs -= 2;
    if (draws.fd && draws.gutshot) outs -= 1;
  }

  // rank of the pair we hold (pocket or paired with board), for finer coach logic
  let pairRank = null;
  if (made >= MADE.UNDERPAIR && made <= MADE.OVERPAIR) {
    pairRank = isPocketPair ? hr[0] : (holeMatches[0] ?? null);
  }
  const secondBoard = [...new Set(boardRanks)][1] ?? null;

  return {
    made, madeName: MADE_NAMES[made], score, cat, draws, outs, isPocketPair,
    pairRank, topBoard, secondBoard,
    // e.g. QQ on K72 — an underpair that still beats every second pair
    strongUnderpair: made === MADE.UNDERPAIR && secondBoard !== null && hr[0] > secondBoard,
  };
}

// Enumerate every possible villain holding on a board and summarize what's chasing:
// which draw types exist, the biggest single-hand draw, and example hands for each.
export function boardDraws(board) {
  const dead = new Set(board);
  const cards = [];
  for (let c = 0; c < 52; c++) if (!dead.has(c)) cards.push(c);
  const boardSuits = [0, 0, 0, 0];
  for (const c of board) boardSuits[c & 3]++;
  const out = {
    fd: false, oesd: false, gutshot: false, bestOuts: 0,
    fdSuit: null, fdBoardCount: 0,
    oesdHands: new Set(), gutshotHands: new Set(), comboHands: new Set(),
  };
  const rankPair = (a, b) => {
    const R = '23456789TJQKA';
    const hi = Math.max(a >> 2, b >> 2), lo = Math.min(a >> 2, b >> 2);
    return hi === lo ? R[hi] + R[lo] : R[hi] + R[lo];
  };
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      const an = analyzeHand([cards[i], cards[j]], board);
      const d = an.draws;
      if (!d.fd && !d.oesd && !d.gutshot) continue;
      let outs = 0;
      if (d.fd) {
        outs += 9; out.fd = true;
        for (let s = 0; s < 4; s++) {
          const holeOfS = ((cards[i] & 3) === s ? 1 : 0) + ((cards[j] & 3) === s ? 1 : 0);
          if (holeOfS >= 1 && boardSuits[s] + holeOfS === 4) { out.fdSuit = s; out.fdBoardCount = boardSuits[s]; }
        }
      }
      if (d.oesd) { outs += d.fd ? 6 : 8; out.oesd = true; out.oesdHands.add(rankPair(cards[i], cards[j])); }
      else if (d.gutshot) { outs += d.fd ? 3 : 4; out.gutshot = true; out.gutshotHands.add(rankPair(cards[i], cards[j])); }
      if (d.fd && (d.oesd || d.gutshot)) out.comboHands.add(rankPair(cards[i], cards[j]));
      out.bestOuts = Math.max(out.bestOuts, outs);
    }
  }
  return out;
}

// Board texture summary for c-bet logic and explanations.
export function boardTexture(board) {
  const ranks = board.map(rankOf).sort((a, b) => b - a);
  const suits = board.map(suitOf);
  const suitCounts = [0, 0, 0, 0];
  for (const s of suits) suitCounts[s]++;
  const maxSuit = Math.max(...suitCounts);
  const paired = new Set(ranks).size < ranks.length;
  const monotone = board.length >= 3 && maxSuit === board.length;
  const twoTone = maxSuit === 2 && board.length === 3;

  // connectedness: how many 5-rank windows contain 3+ board ranks (straighty)
  let mask = 0;
  for (const r of ranks) mask |= 1 << r;
  let straighty = 0;
  for (let hi = 12; hi >= 4; hi--) {
    let cnt = 0;
    for (let r = hi - 4; r <= hi; r++) if (mask & (1 << r)) cnt++;
    straighty = Math.max(straighty, cnt);
  }
  if (mask & (1 << 12)) { // ace plays low in the wheel window A-2-3-4-5
    let cnt = 1;
    for (let r = 0; r <= 3; r++) if (mask & (1 << r)) cnt++;
    straighty = Math.max(straighty, cnt);
  }
  let wet = 0;
  if (monotone) wet += 5; else if (twoTone) wet += 2;
  if (straighty >= 3) wet += 3; else if (straighty === 2 && ranks[0] - ranks[ranks.length - 1] <= 4) wet += 1;
  if (paired) wet -= 1;
  const high = ranks[0] >= 10; // Q or higher
  const aceHigh = ranks[0] === 12;

  return {
    ranks, paired, monotone, twoTone, straighty, wet: Math.max(0, wet),
    dry: wet <= 1, high, aceHigh,
    topRankChar: RANK_CHARS[ranks[0]],
  };
}
