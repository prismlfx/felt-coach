import { parseRange } from './ranges.js';

// Nash-approximate unexploitable jam ranges (no antes), lightly simplified from
// published push/fold equilibria. Border hands are near-neutral EV — graded
// leniently. With antes in play, callers should treat their stack as ~20%
// shorter when choosing a bucket (jams widen).
const C = parseRange;

export const PUSH = {
  6: { // ≤6bb
    EP:  C('22+, A2s+, A7o+, K9s+, KJo+, Q9s+, QJo, J9s+, T9s, 98s'),
    MP:  C('22+, A2s+, A4o+, K7s+, KTo+, Q8s+, QJo, J8s+, JTo, T8s+, 98s, 87s'),
    CO:  C('22+, A2s+, A2o+, K4s+, K9o+, Q6s+, QTo+, J7s+, JTo, T7s+, T9o, 97s+, 87s, 76s'),
    BTN: C('22+, A2s+, A2o+, K2s+, K7o+, Q4s+, Q9o+, J6s+, J9o+, T6s+, T8o+, 96s+, 98o, 86s+, 76s, 65s, 54s'),
    SB:  C('22+, A2s+, A2o+, K2s+, K2o+, Q2s+, Q5o+, J3s+, J7o+, T5s+, T7o+, 95s+, 97o+, 85s+, 86o+, 75s+, 76o, 64s+, 54s, 53s'),
  },
  10: { // 7–10bb
    EP:  C('55+, A9s+, A5s, AJo+, KQs'),
    MP:  C('44+, A7s+, A5s-A4s, ATo+, KJs+, KQo'),
    CO:  C('22+, A2s+, A8o+, K9s+, KQo, QTs+, JTs, T9s'),
    BTN: C('22+, A2s+, A3o+, K6s+, KTo+, Q8s+, QJo, J8s+, T8s+, 98s, 87s'),
    SB:  C('22+, A2s+, A2o+, K4s+, K9o+, Q7s+, QTo+, J7s+, JTo, T7s+, T9o, 97s+, 86s+, 76s, 65s'),
  },
  14: { // 11–14bb
    EP:  C('77+, ATs+, AQo+'),
    MP:  C('66+, A9s+, A5s, AJo+, KQs'),
    CO:  C('44+, A7s+, A5s-A4s, ATo+, KTs+, KQo, QJs, JTs'),
    BTN: C('22+, A2s+, A8o+, K8s+, KJo+, Q9s+, QJo, J9s+, T9s, 98s'),
    SB:  C('22+, A2s+, A5o+, K7s+, KTo+, Q8s+, QJo, J8s+, JTo, T8s+, 98s, 87s'),
  },
};

export function pushBucket(effBB, anteInPlay) {
  const adj = anteInPlay ? effBB * 0.8 : effBB;
  if (adj <= 6) return 6;
  if (adj <= 10) return 10;
  if (adj <= 14) return 14;
  return null; // too deep for pure push/fold
}

export function pushPositionBucket(posLabel) {
  if (['UTG', 'UTG1', 'MP'].includes(posLabel)) return 'EP';
  if (['LJ', 'HJ'].includes(posLabel)) return 'MP';
  if (posLabel === 'CO') return 'CO';
  if (posLabel === 'BTN') return 'BTN';
  return 'SB';
}

export function pushRange(effBB, posLabel, anteInPlay) {
  const b = pushBucket(effBB, anteInPlay);
  if (!b) return null;
  return PUSH[b][pushPositionBucket(posLabel)];
}
