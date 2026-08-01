// Malmuth–Harville ICM: expected prize money for each stack.
// P(i first) = stack_i / total; P(i takes place k) recurses over who finishes above.
export function icmEV(stacks, payouts) {
  const n = stacks.length;
  const total = stacks.reduce((a, b) => a + b, 0);
  if (total <= 0) return stacks.map(() => 0);
  const memo = new Map();

  function placeProb(i, k, mask, remTotal) {
    if (stacks[i] <= 0) return k === n - 1 ? 1 : 0; // busted stacks take last
    if (k === 0) return stacks[i] / remTotal;
    const key = i + ':' + k + ':' + mask;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let p = 0;
    for (let j = 0; j < n; j++) {
      if (j === i || !(mask & (1 << j)) || stacks[j] <= 0) continue;
      p += (stacks[j] / remTotal) *
        placeProb(i, k - 1, mask & ~(1 << j), remTotal - stacks[j]);
    }
    memo.set(key, p);
    return p;
  }

  const full = (1 << n) - 1;
  return stacks.map((s, i) => {
    if (s <= 0) return 0;
    let ev = 0;
    for (let k = 0; k < Math.min(payouts.length, n); k++) {
      ev += payouts[k] * placeProb(i, k, full, total);
    }
    return ev;
  });
}

// Required equity to call an all-in under ICM: call is right when
// eq * EVwin + (1-eq) * EVlose > EVfold  =>  eq > (EVfold - EVlose) / (EVwin - EVlose)
export function icmCallThreshold(stacksIfFold, stacksIfWin, stacksIfLose, heroIdx, payouts) {
  const evFold = icmEV(stacksIfFold, payouts)[heroIdx];
  const evWin = icmEV(stacksIfWin, payouts)[heroIdx];
  const evLose = icmEV(stacksIfLose, payouts)[heroIdx];
  if (evWin - evLose <= 0) return { threshold: 1, evFold, evWin, evLose };
  return { threshold: (evFold - evLose) / (evWin - evLose), evFold, evWin, evLose };
}
