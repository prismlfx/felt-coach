// Engine + strategy test suite: node tests/run.mjs
import { parseCards, parseCard, freshDeck, handClass } from '../js/engine/cards.js';
import { evaluate, catOf, CAT, describe, describeEs } from '../js/engine/evaluator.js';
import { equityVsRanges, equityVsHands } from '../js/engine/equity.js';
import { analyzeHand, boardTexture, boardDraws, MADE } from '../js/engine/analysis.js';
import { Table } from '../js/engine/game.js';
import { parseRange, rangeCombosCount, rangePercent, RFI, VS_OPEN, VS_3BET, BB_3BET, BB_PLAYABLE, expandRange } from '../js/strategy/ranges.js';
import { PUSH, pushRange } from '../js/strategy/pushfold.js';
import { icmEV, icmCallThreshold } from '../js/strategy/icm.js';
import { HAND_RANKING, percentileOf, topRange } from '../js/strategy/ranking.js';
import { categorize, analyzePlay, makeRecord } from '../js/strategy/review.js';
import { parseGG } from '../js/import/gghh.js';
import { replayHand } from '../js/import/replay.js';

let passed = 0, failed = 0;
function ok(cond, msg) {
  if (cond) { passed++; }
  else { failed++; console.error('  FAIL:', msg); }
}
function eq(a, b, msg) { ok(a === b, `${msg} (got ${a}, want ${b})`); }
function near(a, b, tol, msg) { ok(Math.abs(a - b) <= tol, `${msg} (got ${a}, want ${b}±${tol})`); }

let seed = 42;
const rng = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

// ---------- evaluator ----------
console.log('evaluator');
const ev = s => evaluate(parseCards(s));
ok(ev('As Ks Qs Js Ts 2c 3d') > ev('9c 9d 9h 9s Ac 2c 3d'), 'royal flush beats quads');
ok(ev('9s 8s 7s 6s 5s Ac Ad') > ev('Ac Ad Ah As Kc 2c 3d'), 'straight flush beats quads');
eq(catOf(ev('Ah 2c 3d 4s 5c Kd Qd')), CAT.STRAIGHT, 'wheel is a straight');
ok(ev('2h 3c 4d 5s 6c Kd Qd') > ev('Ah 2c 3d 4s 5c Kd Qd'), '6-high straight beats wheel');
ok(ev('Ah Ad 9c 9s Kc 2d 3h') > ev('Ac As 8c 8s Qd 2h 3d'), 'two pair kicker order');
ok(ev('Kh 2h 7h 9h Jh Ac Ad') > ev('Ah Kc Qd Js Tc 2c 2d'), 'flush beats straight');
ok(ev('Ah Ad Ac Ks Kc 2d 3h') > ev('Kh Kd Kc As Qc Qd 3h'), 'aces full beats kings full');
ok(ev('Ah Kc Qd Js 9c 2c 3d') > ev('Ah Kc Qd Js 8c 2c 3d'), 'high card kicker');
eq(ev('Ah Kh 2c 7d 9s Qc Jc'), ev('Ad Kd 2c 7d 9s Qc Jc'), 'same hand ties');
eq(catOf(ev('7h 7c 7d Ks Qc 2d 3h')), CAT.TRIPS, 'trips detected');
eq(catOf(ev('Ah Kh Qh 2h 8c 9c 5c')), CAT.HIGH, 'no flush with 4 hearts');
eq(describe(ev('Ah Ad 9c 9s Kc 2d 3h')), 'two pair, aces and 9s', 'describe two pair');
eq(describe(ev('Kh Kd Kc As Qc Qd 3h')), 'a full house, kings full of queens', 'describe boat');
eq(describeEs(ev('Kh Kd Kc As Qc Qd 3h')), 'full de reyes con damas', 'describeEs boat');
eq(describeEs(ev('Ah Ad 9c 9s Kc 2d 3h')), 'doble par, ases y nueves', 'describeEs two pair');
eq(describeEs(ev('7h 7c 7d Ks Qc 2d 3h')), 'tercia de sietes', 'describeEs trips');
eq(describeEs(ev('Kh 2h 7h 9h Jh Ac Ad')), 'color al rey', 'describeEs flush');
// best-5-of-7: pair + better kicker set
ok(ev('Ac Ad Kh Qc Jd 9s 2c') === ev('Ac Ad Kh Qc Jd 9s 3c'), '6th/7th cards do not matter');

// ---------- range parser ----------
console.log('ranges');
eq(rangeCombosCount(parseRange('22+')), 78, 'all pairs = 78 combos');
eq(rangeCombosCount(parseRange('A2s+')), 48, 'A2s+ = 48');
eq(rangeCombosCount(parseRange('AKo')), 12, 'AKo = 12');
eq(rangeCombosCount(parseRange('A5s-A2s')), 16, 'A5s-A2s = 16');
eq(rangeCombosCount(parseRange('77-33')), 30, '77-33 = 30');
eq(rangeCombosCount(parseRange('ATs+')), 16, 'ATs+ = 16');
eq(rangeCombosCount(parseRange('JJ-88')), 24, 'JJ-88 = 24');
ok(parseRange('KQs, KJs').has('KJs'), 'list parse');
ok(parseRange('86s+').has('87s') && parseRange('86s+').has('86s') && !parseRange('86s+').has('88'), 'gapper plus');
near(rangePercent(RFI.BTN.open), 0.45, 0.05, 'BTN RFI ~45%');
near(rangePercent(RFI.UTG.open), 0.12, 0.03, 'UTG RFI ~12%');
ok(rangePercent(RFI.UTG.open) < rangePercent(RFI.MP.open) &&
   rangePercent(RFI.MP.open) < rangePercent(RFI.CO.open) &&
   rangePercent(RFI.CO.open) < rangePercent(RFI.BTN.open), 'RFI widens by position');
for (const pos of Object.keys(RFI)) ok(RFI[pos].open.size > 0, 'RFI parses ' + pos);
for (const b of Object.keys(VS_OPEN)) ok(VS_OPEN[b].v3.size > 0, 'VS_OPEN parses ' + b);
ok(rangeCombosCount(BB_PLAYABLE) > 600, 'BB playable is wide (~half of hands)');
const { combos } = expandRange(parseRange('AA'), [parseCard('As')]);
eq(combos.length, 3, 'dead card removes AA combos');

// ---------- equity ----------
console.log('equity (Monte Carlo, seeded)');
const AA = parseCards('Ah Ad'), KK = parseCards('Kh Kd');
near(equityVsHands(AA, [], [KK], 20000, rng).equity, 0.819, 0.025, 'AA vs KK ~82%');
near(equityVsHands(parseCards('Ah Kh'), [], [parseCards('Qc Qd')], 20000, rng).equity, 0.46, 0.03, 'AKs vs QQ ~46%');
near(equityVsHands(parseCards('7h 2c'), [], [AA], 20000, rng).equity, 0.115, 0.03, '72o vs AA ~12%');
// flush draw vs top pair on flop
near(equityVsHands(parseCards('9h 8h'), parseCards('Ah 7h 2c'), [parseCards('As Kd')], 20000, rng).equity, 0.34, 0.045, 'FD vs TPTK ~34%');
const vsRange = equityVsRanges(AA, [], [{ ...expandRange(parseRange('22+, A2s+, K9s+, AJo+'), AA) }], 20000, rng);
ok(vsRange.equity > 0.75 && vsRange.equity < 0.92, 'AA vs tight range dominates');

// ---------- analysis ----------
console.log('analysis');
const an = (h, b) => analyzeHand(parseCards(h), parseCards(b));
eq(an('Ah Kh', 'Ad 7c 2s').made, MADE.TOP_PAIR_GK, 'TPTK');
eq(an('Ah 3h', '7d 7c 2s').made, MADE.ACE_HIGH, 'ace high on paired board');
eq(an('Qs Qd', 'Kh 7c 2s').made, MADE.UNDERPAIR, 'QQ under K');
ok(an('Qs Qd', 'Kh 7c 2s').strongUnderpair, 'QQ on K72 is a strong underpair');
eq(an('Qs Qd', '8h 7c 2s').made, MADE.OVERPAIR, 'QQ overpair');
eq(an('7s 7d', '7h Kc 2s').made, MADE.SET, 'set');
eq(an('Ah 2c', '7h 7c 7d Kc Qs').made, MADE.ACE_HIGH, 'board trips is not our trips');
eq(an('Ah 7c', 'Kh Kc 7d').made, MADE.WEAK_PAIR, 'pair + board pair plays as one pair');
const fdOesd = an('9h 8h', '7h 6c 2h');
ok(fdOesd.draws.fd && fdOesd.draws.oesd, 'combo draw detected');
near(fdOesd.outs, 15, 1, 'combo draw ~15 outs');
ok(an('Ah Qh', 'Kh 7h 2c').draws.nutFd, 'nut flush draw');
ok(an('Js Ts', '9c 8d 2h').draws.oesd, 'OESD');
ok(an('Js Ts', 'Qc 8d 2h').draws.gutshot, 'gutshot');
eq(an('As Ks', 'Qc Jd 2h').draws.gutshot, true, 'broadway gutshot');
ok(!an('9s 8s', '9c 8d 2h').draws.oesd, 'two pair is not a draw');
const tex1 = boardTexture(parseCards('Ah 7d 2c'));
ok(tex1.dry && tex1.aceHigh, 'A72r is dry ace-high');
const tex2 = boardTexture(parseCards('9h 8h 7c'));
ok(tex2.wet >= 3, '987tt is wet');
// villain-side board scan
const bd1 = boardDraws(parseCards('Kc 7h 2d'));
ok(!bd1.fd && !bd1.oesd && !bd1.gutshot && bd1.bestOuts === 0, 'K72r has no chasable draws');
const bd2 = boardDraws(parseCards('Kh 7h 2d'));
ok(bd2.fd && bd2.bestOuts >= 9, 'two-tone K72 has flush draws');
const bd3 = boardDraws(parseCards('9h 8h 7c'));
ok(bd3.fd && bd3.oesd && bd3.bestOuts >= 12, '987tt has combo draws');
const bd4 = boardDraws(parseCards('Kc 4h Ts'));
ok(bd4.oesd && !bd4.fd && bd4.oesdHands.has('QJ'), 'K4T rainbow: QJ is the open-ender');

// ---------- game engine ----------
console.log('game engine');
// helper: build a deck where `pops` come off the end in order
function riggedDeck(popsStr) {
  const pops = parseCards(popsStr);
  const used = new Set(pops);
  const filler = freshDeck().filter(c => !used.has(c));
  return [...filler, ...pops.slice().reverse()];
}

// 1) fold to BB
{
  const t = new Table({ players: [{ name: 'A', stack: 1000 }, { name: 'B', stack: 1000 }, { name: 'C', stack: 1000 }], sb: 5, bb: 10, button: 0 });
  t.startHand();
  eq(t.currentPlayer().seat, 0, 'UTG=button acts first 3-handed');
  t.act({ type: 'fold' });
  t.act({ type: 'fold' });
  ok(t.handOver, 'hand over when folded to BB');
  eq(t.players[2].stack, 1005, 'BB wins SB');
  eq(t.players.reduce((a, p) => a + p.stack, 0), 3000, 'chips conserved');
}
// 2) BB gets option after limps
{
  const t = new Table({ players: [{ name: 'A', stack: 1000 }, { name: 'B', stack: 1000 }, { name: 'C', stack: 1000 }], sb: 5, bb: 10, button: 0 });
  t.startHand();
  t.act({ type: 'call' }); t.act({ type: 'call' });
  eq(t.currentPlayer().seat, 2, 'BB has option');
  ok(t.legalActions().canCheck, 'BB can check option');
  t.act({ type: 'raise', to: 40 });
  eq(t.currentPlayer().seat, 0, 'action reopens after BB raise');
}
// 3) short all-in does not reopen raising
{
  const t = new Table({
    players: [{ name: 'A', stack: 1000 }, { name: 'B', stack: 150 }, { name: 'C', stack: 1000 }],
    sb: 5, bb: 10, button: 0,
    deck: riggedDeck('As Ad Ks Kd Qs Qd 2c 7d 8h 3s 4c'),
  });
  t.startHand(); // A=BTN gets As Ad, B=SB Ks Kd, C=BB Qs Qd
  t.act({ type: 'raise', to: 100 });       // A opens
  t.act({ type: 'raise', to: 150 });       // B all-in, raise of 50 < min-raise 90
  t.act({ type: 'fold' });                 // C folds
  const la = t.legalActions();
  eq(la.seat, 0, 'back on A');
  ok(la.canCall && !la.canRaise, 'A may call but not re-raise short all-in');
  t.act({ type: 'call' });
  ok(t.handOver, 'runout to showdown');
  eq(t.players[0].stack, 1000 - 150 + 310, 'A wins pot of 310');
  eq(t.players.reduce((a, p) => a + p.stack, 0), 2150, 'chips conserved');
}
// 4) side pots
{
  const t = new Table({
    players: [{ name: 'A', stack: 1000 }, { name: 'B', stack: 300 }, { name: 'C', stack: 100 }, { name: 'D', stack: 1000 }],
    sb: 5, bb: 10, button: 0,
    deck: riggedDeck('7s 2d Ks Kd As Ad Qs Qd 3c 4d 9h Jd 8s'),
  });
  // seats: A(btn)=7s2d, B(sb)=KsKd, C(bb)=AsAd, D(utg)=QsQd
  t.startHand();
  t.act({ type: 'raise', to: 1000 });  // D shoves
  t.act({ type: 'call' });             // A calls 1000
  t.act({ type: 'call' });             // B all-in 300
  t.act({ type: 'call' });             // C all-in 100
  ok(t.handOver, 'all-in runout');
  eq(t.players[2].stack, 400, 'AA wins main pot 4x100');
  eq(t.players[1].stack, 600, 'KK wins side pot 3x200');
  eq(t.players[3].stack, 1400, 'QQ wins top side pot 2x700');
  eq(t.players[0].stack, 0, 'A busts');
  eq(t.players.reduce((a, p) => a + p.stack, 0), 2400, 'chips conserved');
}
// 5) uncalled bet refunded (HU all-in over short stack)
{
  const t = new Table({
    players: [{ name: 'A', stack: 500 }, { name: 'B', stack: 100 }],
    sb: 5, bb: 10, button: 0,
    deck: riggedDeck('7c 2d As Ad 3c 4d 9h Jd 8s'),
  });
  // HU: button A = SB acts first preflop; A=7c2d, B=AsAd
  t.startHand();
  eq(t.currentPlayer().seat, 0, 'HU: button acts first preflop');
  t.act({ type: 'raise', to: 500 }); // shove 500 over a 100 stack
  t.act({ type: 'call' });
  ok(t.handOver, 'runout');
  eq(t.players[1].stack, 200, 'B doubles through');
  eq(t.players[0].stack, 400, 'A gets 400 refund back');
}
// 6) HU postflop order: BB acts first
{
  const t = new Table({ players: [{ name: 'A', stack: 500 }, { name: 'B', stack: 500 }], sb: 5, bb: 10, button: 0 });
  t.startHand();
  t.act({ type: 'call' });   // A completes SB
  t.act({ type: 'check' });  // B checks option
  eq(t.street, 'flop', 'flop dealt');
  eq(t.currentPlayer().seat, 1, 'HU: non-button acts first postflop');
}
// 7) full raise re-opens action
{
  const t = new Table({ players: [{ name: 'A', stack: 2000 }, { name: 'B', stack: 2000 }, { name: 'C', stack: 2000 }], sb: 5, bb: 10, button: 0 });
  t.startHand();
  t.act({ type: 'raise', to: 30 });
  t.act({ type: 'raise', to: 100 });  // SB 3-bets
  t.act({ type: 'fold' });            // BB folds
  const la = t.legalActions();
  ok(la.canRaise && la.minTo === 170, 'min 4-bet = 100 + 70');
  t.act({ type: 'call' });
  eq(t.street, 'flop', 'to flop');
  eq(t.currentPlayer().seat, 1, 'SB first postflop');
}

// ---------- raising over an all-in is just a call ----------
console.log('range shape (ahead/behind)');
{
  const { Coach } = await import('../js/strategy/coach.js');
  // hero K-high on 2d 6s 8h vs a cutoff opener who bets: mostly missed high cards
  const t = new Table({
    players: [{ name: 'V', stack: 4000, archetype: 'tag' }, { name: 'Hero', stack: 4000, isHero: true }],
    sb: 25, bb: 50, button: 0,
    deck: riggedDeck('Ac Qc Kd Td 2d 6s 8h 3c 4h'),
  });
  t.startHand();
  const coach = new Coach({ mode: 'cash' });
  coach.startHand(t, 1);
  t.act({ type: 'raise', to: 125 }); // V opens (button/SB heads-up)
  t.act({ type: 'call' });           // hero defends
  eq(t.street, 'flop', 'on the flop');
  t.act({ type: 'check' });          // hero (BB) checks first HU
  t.act({ type: 'raise', to: 150 }); // V c-bets
  coach.sync(t);
  const shape = coach.rangeShape(t);
  ok(shape, 'range shape computed');
  near(shape.beat + shape.lose + shape.tie, 1, 0.001, 'shape fractions sum to 1');
  ok(shape.beat > 0.25, `K-high beats a real slice of a c-betting range on 2-6-8 (got ${(shape.beat * 100).toFixed(0)}%)`);

  // the same hand should beat FAR less of a c-betting range on an ace-high board:
  // that board hits the raiser's range, so their bet is much more often real
  const t2 = new Table({
    players: [{ name: 'V', stack: 4000, archetype: 'tag' }, { name: 'Hero', stack: 4000, isHero: true }],
    sb: 25, bb: 50, button: 0,
    deck: riggedDeck('Qc Jc Kd Td Ah 9s 4c 3h 5h'),
  });
  t2.startHand();
  const coach2 = new Coach({ mode: 'cash' });
  coach2.startHand(t2, 1);
  t2.act({ type: 'raise', to: 125 });
  t2.act({ type: 'call' });
  t2.act({ type: 'check' });
  t2.act({ type: 'raise', to: 150 });
  coach2.sync(t2);
  const shapeAce = coach2.rangeShape(t2);
  ok(shapeAce, 'range shape computed on the ace-high board');
  const eqLow = coach.heroEquity(t, 4000).equity;
  const eqAce = coach2.heroEquity(t2, 4000).equity;
  ok(eqAce < eqLow,
    `K-high floats better on 2-6-8 than on A-9-4 (${(eqLow * 100).toFixed(0)}% vs ${(eqAce * 100).toFixed(0)}%) — ace-high boards hit the raiser's range`);
  const adv = coach.advise(t);
  ok(adv.nums.beatNow !== undefined, 'advice carries the beat/lose split');
  ok(adv.why.some(w => /Where that equity comes from/.test(w)), 'coach explains where the equity comes from');
  ok(adv.why.some(w => /missed high cards/.test(w)), 'coach names the missed-high-cards bucket for a no-made-hand spot');
}

console.log('iso vs limpers');
{
  const { isoChartFor, ISO_MAP } = await import('../js/strategy/ranges.js');
  const { Coach } = await import('../js/strategy/coach.js');
  for (const pos of ['BTN', 'CO', 'HJ', 'LJ']) {
    ok(rangePercent(isoChartFor(pos).open) < rangePercent(RFI[pos].open),
      `${pos} iso range is tighter than its opening range`);
  }
  eq(ISO_MAP.BTN, 'CO', 'BTN isos with the CO chart');
  ok(RFI.BTN.open.has('A5o'), 'A5o IS a standard BTN open when folded to');
  ok(!isoChartFor('BTN').open.has('A5o') && !isoChartFor('BTN').mix.has('A5o'),
    'A5o is NOT an iso-raise from the BTN');

  // end to end: limper in front, hero on the button with A5o -> coach folds
  const t = new Table({
    players: [
      { name: 'Limper', stack: 5000 }, { name: 'Hero', stack: 5000, isHero: true },
      { name: 'SBp', stack: 5000 }, { name: 'BBp', stack: 5000 },
    ],
    sb: 25, bb: 25, button: 1,
    deck: riggedDeck('7c 2d Ah 5c Kd Qs 3c 4d 9h Jd 6s'),
  });
  t.startHand();
  const coach = new Coach({ mode: 'cash' });
  coach.startHand(t, 1);
  eq(t.currentPlayer().name, 'Limper', 'limper acts first');
  t.act({ type: 'call' }); // limp
  coach.sync(t);
  eq(t.currentPlayer().name, 'Hero', 'hero to act on the button');
  const adv = coach.advise(t);
  eq(adv.facing, 'limps', 'coach sees the limp');
  eq(adv.cls, 'A5o', 'hero holds A5o');
  eq(adv.best.type, 'fold', 'A5o folds to a limp from the button');
  const g = coach.grade(t, adv, { type: 'raise', to: 150 });
  ok(/iso-raise/.test(g.text), 'grading explains the iso-raise range is tighter');
  ok(/folded to you/.test(g.text), 'grading distinguishes it from the opening chart');
}

console.log('raise over all-in');
{
  const { Coach } = await import('../js/strategy/coach.js');
  // HU: V (seat 0, SB/button) jams for less; Hero (seat 1, BB) covers with AKs
  const t = new Table({
    players: [{ name: 'V', stack: 1000 }, { name: 'Hero', stack: 3000, isHero: true }],
    sb: 25, bb: 25, button: 0,
    deck: riggedDeck('7c 2d Ah Kh 3c 4d 9h Jd 6s'),
  });
  t.startHand();
  const coach = new Coach({ mode: 'cash' });
  coach.startHand(t, 1);
  t.act({ type: 'raise', to: 1000 }); // V jams
  coach.sync(t);
  const la = t.legalActions();
  eq(la.seat, 1, 'hero to act facing the jam');
  ok(la.canRaise, 'hero can technically raise over the jam');
  const adv = coach.advise(t);
  eq(adv.best.type, 'call', 'coach calls the jam with AKs');
  // shoving over an already-all-in opponent is mechanically a call
  const g = coach.grade(t, adv, { type: 'raise', to: la.maxTo });
  eq(g.grade, 'best', 'raising over an all-in opponent grades as best, not an inaccuracy');
  ok(/already all-in/.test(g.text), 'explains the chips come back');
  eq(coach.grade(t, adv, { type: 'call' }).grade, 'best', 'calling is best too');
  eq(coach.grade(t, adv, { type: 'fold' }).grade !== 'best', true, 'folding is still graded down');
}

// ---------- short-handed position labels ----------
console.log('short tables');
{
  // positions are defined by distance from the button; short tables drop the
  // earliest seats, so first-to-act never plays tighter than its distance implies
  const labelsFor = n => {
    const players = Array.from({ length: n }, (_, i) => ({ name: 'P' + i, stack: 2000 }));
    const t = new Table({ players, sb: 25, bb: 50, button: 0 });
    t.startHand();
    // walk clockwise from the SB
    const out = [];
    let seat = t.sbSeat;
    for (let i = 0; i < n; i++) {
      out.push(t.positionLabel(seat));
      seat = t.nextSeatFrom(seat, p => p.inHand);
    }
    return out;
  };
  const distFromButton = labels => {
    const btn = labels.indexOf('BTN');
    const d = {};
    labels.forEach((l, i) => { d[l] = (btn - i + labels.length) % labels.length; });
    return d;
  };
  const nine = labelsFor(9);
  eq(nine.join(' '), 'SB BB UTG UTG1 MP LJ HJ CO BTN', '9-handed labels');
  const d9 = distFromButton(nine);
  for (const n of [6, 7, 8]) {
    const labels = labelsFor(n);
    eq(labels.length, n, `${n}-handed has ${n} labels`);
    eq(labels[labels.length - 1], 'BTN', `${n}-handed ends at the button`);
    const d = distFromButton(labels);
    const first = labels[2]; // earliest non-blind seat
    for (const l of labels) {
      if (l === 'SB' || l === 'BB' || l === first) continue;
      eq(d[l], d9[l], `${n}-handed: ${l} sits the same distance from the button as 9-max`);
    }
    // the earliest seat keeps the natural "first to act" name; it may sit one step
    // closer to the button than its 9-max namesake, but must never play tighter
    ok(d9[first] - d[first] <= 1, `${n}-handed: ${first} is at most one step off 9-max`);
    ok(rangePercent(RFI[first].open) >= rangePercent(RFI.UTG.open),
      `${n}-handed: first-to-act is never tighter than 9-max UTG`);
  }
  eq(labelsFor(7)[2], 'MP', '7-handed first-to-act plays the MP seat, not UTG');
  ok(rangePercent(RFI[labelsFor(7)[2]].open) > rangePercent(RFI.UTG.open),
    '7-handed first-in range is wider than 9-max UTG');
}

// ---------- pot-committed sizing (SPR <= 1.6) ----------
console.log('commit sizing');
{
  const { Coach } = await import('../js/strategy/coach.js');
  // HU: seat0 = V (button/SB), seat1 = Hero (BB) with KK on 872-3
  const t = new Table({
    players: [{ name: 'V', stack: 3000 }, { name: 'Hero', stack: 3000, isHero: true }],
    sb: 25, bb: 25, button: 0,
    deck: riggedDeck('Ac Qd Kh Ks 8s 7d 2c 3h 5c'),
  });
  t.startHand();
  const coach = new Coach({ mode: 'cash' });
  coach.startHand(t, 1);
  t.act({ type: 'raise', to: 100 });   // V opens
  t.act({ type: 'raise', to: 350 });   // Hero 3-bets
  t.act({ type: 'call' });             // V calls
  eq(t.street, 'flop', 'reached flop');
  t.act({ type: 'raise', to: 500 });   // Hero bets flop (BB acts first HU)
  t.act({ type: 'call' });
  eq(t.street, 'turn', 'reached turn');
  coach.sync(t);
  const adv = coach.advise(t);
  const la = t.legalActions();
  eq(adv.best.type, 'raise', 'commit spot recommends betting');
  eq(adv.best.to, la.maxTo, 'recommendation is a jam');
  ok(adv.tags.includes('commit'), 'spot tagged as pot-committed');
  const pot = la.pot;
  ok(pot / (t.players[1].stack) > 0.6, 'SPR is low');
  // a big bet that sets up a river shove is FINE, not an inaccuracy
  const gBig = coach.grade(t, adv, { type: 'raise', to: Math.round(pot * 0.7) });
  eq(gBig.grade, 'fine', 'two-thirds pot in a commit spot grades fine');
  // a token bet is still flagged
  const gTiny = coach.grade(t, adv, { type: 'raise', to: Math.round(pot * 0.15) });
  eq(gTiny.grade, 'inaccuracy', 'token bet in a commit spot still flagged');
  ok(gTiny.tags.includes('size'), 'token bet tagged size');
  // jamming remains best
  eq(coach.grade(t, adv, { type: 'raise', to: la.maxTo }).grade, 'best', 'jam still best');
}

// ---------- equal blinds (MX 25/25) ----------
console.log('equal blinds');
{
  const { Coach } = await import('../js/strategy/coach.js');
  const t = new Table({
    players: [{ name: 'A', stack: 2500 }, { name: 'B', stack: 2500 }, { name: 'Hero', stack: 2500, isHero: true }],
    sb: 25, bb: 25, button: 1,
    deck: riggedDeck('Ac Ad Ks Kd 7c 2d 3c 4d 9h Jd 6s'),
  });
  // button=1 → SB=Hero(seat 2, dealt third: 7c2d), BB=A(seat 0), first actor = B(seat 1)
  t.startHand();
  eq(t.players[t.sbSeat].name, 'Hero', 'hero posts equal SB');
  t.act({ type: 'fold' }); // B folds
  const la = t.legalActions();
  eq(la.seat, 2, 'action on SB hero');
  ok(la.canCheck, 'equal-blind SB can check unraised');
  const coach = new Coach({ mode: 'cash' });
  coach.startHand(t, 2);
  const adv = coach.advise(t); // hero holds 7c2d
  eq(adv.best.type, 'check', 'coach: junk SB checks free at equal blinds (never folds)');
}
{
  const { Coach } = await import('../js/strategy/coach.js');
  const t = new Table({
    players: [{ name: 'A', stack: 2500 }, { name: 'B', stack: 2500 }, { name: 'Hero', stack: 2500, isHero: true }],
    sb: 25, bb: 25, button: 1,
    deck: riggedDeck('7c 2d Ac Ad 8s 8d 3c 4d 9h Jd Ks'),
  });
  t.startHand();
  const coach = new Coach({ mode: 'cash' });
  coach.startHand(t, 1); // hero = B (button/BTN seat), holds 8s 8d? deal order: A gets 7c2d, B gets AcAd, Hero gets 8s8d
  const adv = coach.advise(t); // B holds AcAd on the button-ish seat
  eq(adv.best.type, 'raise', 'AA opens at equal blinds');
  eq(adv.best.to, 100, 'equal-blind open sized up to 4bb (pot raise)');
}
console.log('push/fold + ICM');
ok(pushRange(5, 'BTN', false).has('K7o'), '5bb BTN jams K7o');
ok(!pushRange(14, 'UTG', false).has('K7o'), '14bb UTG does not jam K7o');
ok(pushRange(9, 'SB', false).size > pushRange(9, 'UTG', false).size, 'SB jams wider than UTG');
for (const b of [6, 10, 14]) for (const p of ['EP', 'MP', 'CO', 'BTN', 'SB']) ok(PUSH[b][p].size > 0, `push chart ${b}/${p}`);
const evs = icmEV([3000, 3000, 3000], [50, 30, 20]);
near(evs[0], 33.33, 0.01, 'equal stacks equal ICM');
const ev2 = icmEV([6000, 4000], [60, 40]);
near(ev2[0], 52, 0.01, 'HU ICM by stack share');
ok(icmEV([5000, 3000, 1000], [50, 30, 20])[0] < 50 * (5000 / 9000) / (5000 / 9000), 'big stack EV < linear chip value');
const thr = icmCallThreshold([4000, 4000, 1000], [8010, 0, 1000], [0, 8010, 1000], 0, [50, 30, 20]);
ok(thr.threshold > 0.5, 'ICM call threshold exceeds chip-EV 50% when a short stack remains');

// ---------- ranking ----------
console.log('ranking');
eq(HAND_RANKING.length, 169, '169 classes ranked');
eq(HAND_RANKING[0], 'AA', 'AA on top');
ok(percentileOf('AA') < 0.01, 'AA percentile tiny');
ok(percentileOf('72o') > 0.9, '72o near bottom');
ok(topRange(0.05).has('QQ') && topRange(0.05).has('AKs'), 'top 5% has QQ/AKs');
ok(!topRange(0.05).has('T9s'), 'top 5% lacks T9s');
ok(topRange(0.45).has('T9s'), 'top 45% has T9s');
eq(handClass(parseCard('Ah'), parseCard('Kh')), 'AKs', 'handClass suited');
eq(handClass(parseCard('Kd'), parseCard('Ah')), 'AKo', 'handClass offsuit ordered');

// ---------- play review / coach's report ----------
console.log('review');
eq(categorize({ street: 'preflop', facing: 'unopened', pos: 'CO', nums: { effBB: 100 } }), 'open-spot', 'categorize open');
eq(categorize({ street: 'preflop', facing: 'unopened', pos: 'CO', nums: { effBB: 9 } }), 'push-fold', 'categorize short-stack unopened');
eq(categorize({ street: 'preflop', facing: 'open', pos: 'BB', nums: {} }), 'blind-defense', 'categorize BB defense');
eq(categorize({ street: 'preflop', facing: '3bet', pos: 'CO', nums: {} }), 'vs-3bet', 'categorize vs 3bet');
eq(categorize({ street: 'flop', wasAggressor: true, nums: { toCall: 0 } }), 'cbet-spot', 'categorize cbet');
eq(categorize({ street: 'turn', wasAggressor: false, nums: { toCall: 120 }, an: { draws: { fd: true } } }), 'facing-bet-draw', 'categorize draw defense');
eq(categorize({ street: 'river', wasAggressor: false, nums: { toCall: 120 }, an: { draws: {} } }), 'facing-bet-made', 'categorize made defense');

const mkRec = (over = {}) => ({ t: 1, m: 'cash', s: 'flop', p: 'BB', c: 'facing-bet-draw', g: 'mistake', tg: ['tight-fold-draw'], ev: 2, a: 'fold', b: 'call', ...over });
{
  const log = [
    mkRec(), mkRec(), mkRec({ g: 'blunder', ev: 4 }),
    mkRec({ c: 'open-spot', g: 'best', tg: [], ev: 0, s: 'preflop' }),
    mkRec({ c: 'open-spot', g: 'best', tg: [], ev: 0, s: 'preflop' }),
  ];
  const R = analyzePlay(log);
  ok(R.findings.some(f => f.id === 'fold-draws'), 'fold-draws pattern detected');
  const f = R.findings.find(x => x.id === 'fold-draws');
  eq(f.count, 3, 'pattern count');
  near(f.evBB, 8, 0.01, 'pattern EV sum');
  eq(f.drill, 'potodds', 'pattern links a drill');
  const cat = R.categories.find(c => c.cat === 'facing-bet-draw');
  near(cat.acc, 0, 0.01, 'category accuracy 0 when all mistakes');
  const catOk = R.categories.find(c => c.cat === 'open-spot');
  near(catOk.acc, 1, 0.01, 'category accuracy 1 when all best');
  ok(R.mistakes === 3, 'mistake count');
}
{
  // trend: 60 bad then 60 good
  const log = [
    ...Array.from({ length: 60 }, () => mkRec({ g: 'mistake' })),
    ...Array.from({ length: 60 }, () => mkRec({ g: 'best', tg: [], ev: 0 })),
  ];
  const R = analyzePlay(log);
  ok(R.trend && R.trend.recent === 1 && R.trend.prior === 0, 'trend detects improvement');
}
{
  const advice = { street: 'flop', pos: 'BB', facing: 'bet', wasAggressor: false, best: { type: 'call' }, nums: { toCall: 60 }, an: { draws: { fd: true } }, tags: [] };
  const g = { grade: 'mistake', tags: ['tight-fold-draw'], evLoss: 80, action: { type: 'fold' } };
  const rec = makeRecord(advice, g, 'cash', 40);
  eq(rec.c, 'facing-bet-draw', 'makeRecord categorizes');
  eq(rec.ev, 2, 'makeRecord converts EV to bb');
  eq(rec.g, 'mistake', 'makeRecord keeps grade');
}

// ---------- GG hand-history import ----------
console.log('gg import');
const GG_SAMPLE = `Poker Hand #HD1: Hold'em No Limit ($0.01/$0.02) - 2026/07/28 16:02:36
Table 'NLHTest1' 6-max Seat #6 is the button
Seat 1: villainA ($2.01 in chips)
Seat 2: villainB ($2 in chips)
Seat 4: villainC ($2 in chips)
Seat 5: villainD ($1.46 in chips)
Seat 6: Hero ($2.93 in chips)
villainA: posts small blind $0.01
villainB: posts big blind $0.02
*** HOLE CARDS ***
Dealt to villainA
Dealt to Hero [4h Ah]
villainC: raises $0.02 to $0.04
villainD: folds
Hero: raises $0.02 to $0.06
villainA: folds
villainB: calls $0.04
villainC: calls $0.02
*** FLOP *** [Th Tc 6c]
villainB: checks
villainC: checks
Hero: checks
*** TURN *** [Th Tc 6c] [Kd]
villainB: checks
villainC: checks
Hero: checks
*** RIVER *** [Th Tc 6c Kd] [Qh]
villainB: bets $0.07
villainC: folds
Hero: folds
Uncalled bet ($0.07) returned to villainB
*** SHOWDOWN ***
villainB collected $0.18 from pot
*** SUMMARY ***
Total pot $0.19 | Rake $0.01 | Jackpot $0 | Bingo $0 | Fortune $0 | Tax $0
Board [Th Tc 6c Kd Qh]
`;
{
  const { hands, skipped } = parseGG(GG_SAMPLE);
  eq(hands.length, 1, 'parses one hand');
  eq(skipped, 0, 'nothing skipped');
  const h = hands[0];
  eq(h.sb, 1, 'sb in cents');
  eq(h.bb, 2, 'bb in cents');
  eq(h.heroName, 'Hero', 'hero detected by dealt cards');
  eq(handClass(...h.heroCards), 'A4s', 'hero cards parsed');
  eq(h.seats.length, 5, 'five seats (gap at 3)');
  eq(h.board.length, 5, 'full board parsed');
  eq(h.actions.length, 15, 'all actions captured, summary ignored');
  eq(h.actions[2].to, 6, 'raise-to amount in cents');
  eq(h.buttonSeat, 6, 'button seat');

  const r = replayHand(hands[0], {});
  ok(!r.skip, 'replay completes: ' + (r.skip || 'ok'));
  eq(r.decisions.length, 4, 'four hero decisions graded (pre, flop, turn, river)');
  ok(r.decisions.every(d => d.grade in { best: 1, fine: 1, inaccuracy: 1, mistake: 1, blunder: 1 }), 'grades valid');
  eq(r.decisions[0].street, 'preflop', 'first decision preflop');
  eq(r.heroNet, -6, 'hero net -6 cents');
  ok(r.vpip && r.pfr, 'vpip/pfr detected');
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
