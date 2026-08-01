import { evaluate } from './evaluator.js';

// Monte Carlo equity of hero's exact hand vs one or more villain ranges.
// villains: array of { combos: [[c1,c2],...], weights?: [..] } (weights default 1).
// Returns { equity, win, tie, samples } with equity as pot share in [0,1].
export function equityVsRanges(heroCards, board, villains, iters = 4000, rng = Math.random) {
  const used = new Uint8Array(52);
  for (const c of heroCards) used[c] = 1;
  for (const c of board) used[c] = 1;

  const vs = villains.map(v => {
    const cum = new Float64Array(v.combos.length);
    let acc = 0;
    for (let i = 0; i < v.combos.length; i++) {
      acc += v.weights ? v.weights[i] : 1;
      cum[i] = acc;
    }
    return { combos: v.combos, cum, total: acc };
  });

  const baseRemaining = [];
  for (let c = 0; c < 52; c++) if (!used[c]) baseRemaining.push(c);
  const need = 5 - board.length;

  let share = 0, wins = 0, ties = 0, valid = 0;
  const picked = new Array(vs.length);
  const taken = new Uint8Array(52);

  outer:
  for (let it = 0; it < iters; it++) {
    taken.set(used);
    for (let vi = 0; vi < vs.length; vi++) {
      const v = vs[vi];
      if (v.total <= 0 || v.combos.length === 0) continue outer;
      let ok = false;
      for (let attempt = 0; attempt < 80; attempt++) {
        const target = rng() * v.total;
        // binary search cumulative weights
        let lo = 0, hi = v.cum.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (v.cum[mid] < target) lo = mid + 1; else hi = mid;
        }
        const combo = v.combos[lo];
        if (!taken[combo[0]] && !taken[combo[1]]) {
          taken[combo[0]] = 1; taken[combo[1]] = 1;
          picked[vi] = combo;
          ok = true;
          break;
        }
      }
      if (!ok) continue outer; // couldn't fit this villain range; skip sample
    }

    // complete the board from unclaimed cards
    const runout = [];
    while (runout.length < need) {
      const c = baseRemaining[(rng() * baseRemaining.length) | 0];
      if (!taken[c]) { taken[c] = 1; runout.push(c); }
    }
    const fullBoard = board.concat(runout);

    const heroScore = evaluate(heroCards.concat(fullBoard));
    let best = heroScore, nBest = 1, heroBest = true;
    for (let vi = 0; vi < vs.length; vi++) {
      const s = evaluate(picked[vi].concat(fullBoard));
      if (s > best) { best = s; nBest = 1; heroBest = false; }
      else if (s === best) nBest++;
    }
    valid++;
    if (heroBest) {
      if (nBest === 1) { wins++; share += 1; }
      else { ties++; share += 1 / nBest; }
    }
  }

  if (valid === 0) return { equity: 0.5, win: 0.5, tie: 0, samples: 0 };
  return { equity: share / valid, win: wins / valid, tie: ties / valid, samples: valid };
}

// Convenience: equity vs specific known hands (used for all-in runouts display).
export function equityVsHands(heroCards, board, hands, iters = 4000, rng = Math.random) {
  return equityVsRanges(heroCards, board, hands.map(h => ({ combos: [h] })), iters, rng);
}
