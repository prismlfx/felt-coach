import { handClass } from '../engine/cards.js';
import { analyzeHand, boardTexture, MADE } from '../engine/analysis.js';
import { evaluate } from '../engine/evaluator.js';
import { equityVsRanges } from '../engine/equity.js';
import {
  parseRange, rangePercent, unionRanges, expandRange,
  RFI, VS_OPEN, VS_3BET, BB_3BET, BB_PLAYABLE, OVERLIMP_OK, openerBucket, rfiChartFor,
  isoChartFor, ISO_MAP,
} from './ranges.js';
import { pushRange } from './pushfold.js';
import { icmCallThreshold } from './icm.js';
import { percentileOf, topRange } from './ranking.js';
import { preflopContext, facingFor, isInPosition, effectiveStack } from './context.js';
import { RangeTracker } from './rangemodel.js';

export const GRADE_META = {
  best:       { icon: '✅', label: 'Best play',  order: 0 },
  fine:       { icon: '👍', label: 'Fine',       order: 1 },
  inaccuracy: { icon: '⚠️', label: 'Inaccuracy', order: 2 },
  mistake:    { icon: '❌', label: 'Mistake',    order: 3 },
  blunder:    { icon: '💀', label: 'Blunder',    order: 4 },
};

export const TAG_INFO = {
  'tight-fold-pre':  'Folded a hand that belongs in your range — the #1 leak you are training away.',
  'tight-fold-draw': 'Folded a draw that had the right price. Draws are weapons, not quitting points.',
  'tight-fold':      'Folded with enough equity to continue.',
  'fit-or-fold':     'Gave up without betting in a spot that rewards aggression.',
  'missed-value':    'Checked a hand that wanted chips in the pot.',
  'station-call':    'Called with too little equity — looseness without a plan.',
  'passive':         'Called/limped where raising is stronger.',
  'loose':           'Played a hand outside a sound range.',
  'limp':            'Open-limped — raise or fold keeps your range strong.',
  'size':            'Right idea, wrong amount.',
  'shove-error':     'Push/fold chart deviation.',
  'icm':             'Tournament equity (ICM) changes this spot.',
  'bluff-spew':      'Bluffed a spot with poor success odds (wrong player type / multiway).',
};

const SB_FLAT = parseRange('JJ-66, AQs, AJs, ATs, KQs, KJs, QJs, JTs');
const REJAM_EXTRA = parseRange('99+, ATs+, AJo+, KQs');
const JAM_VS_3BET = parseRange('99+, AQs+, AQo+');
const VS_4BET_JAM = parseRange('QQ+, AKs, AKo');
const VS_4BET_CALL = parseRange('JJ, TT, AQs');

const pct = x => Math.round(x * 100);

export class Coach {
  // opts: { mode: 'cash'|'tourney', liveSizing: true, tourneyProvider: fn -> {stacks, payouts, heroIdx, nearBubble} }
  constructor(opts = {}) {
    this.mode = opts.mode || 'cash';
    this.liveSizing = opts.liveSizing !== false;
    this.tourneyProvider = opts.tourneyProvider || null;
    this.tracker = new RangeTracker(opts.seatStats);
    this.rng = opts.rng || Math.random;
    this.handDecisions = [];
  }

  startHand(table, heroSeat) {
    this.heroSeat = heroSeat;
    this.cursor = 0;
    this.handDecisions = [];
    this.prevStreetAggressor = -1;
    this.currentAggressor = -1;
    this.tracker.startHand(table);
    this.sync(table);
  }

  sync(table) {
    const evs = table.events;
    while (this.cursor < evs.length) {
      const ev = evs[this.cursor];
      if (ev.t === 'action') {
        const ctxBefore = preflopContext({ events: evs.slice(0, this.cursor) });
        if (ev.seat !== this.heroSeat) this.tracker.onAction(table, ev, ctxBefore);
        else {
          // still update hero's session stats line (vpip etc. handled by modes)
        }
        if (ev.action === 'bet' || ev.action === 'raise') this.currentAggressor = ev.seat;
      } else if (ev.t === 'street') {
        this.prevStreetAggressor = this.currentAggressor;
      }
      this.cursor++;
    }
  }

  heroCards(table) { return table.players[this.heroSeat].cards; }

  opponentModels(table, maxOpp = 3) {
    const hero = table.players[this.heroSeat];
    let opps = table.contenders().filter(p => p.seat !== hero.seat);
    // cap for speed; keep the current aggressor and largest stacks
    opps.sort((a, b) =>
      (b.seat === this.currentAggressor) - (a.seat === this.currentAggressor) ||
      (b.stack + b.betRound) - (a.stack + a.betRound));
    opps = opps.slice(0, maxOpp);
    const dead = this.heroCards(table).concat(table.board);
    return opps.map(p => ({
      seat: p.seat,
      ...this.tracker.modelFor(p.seat).expand(dead),
    }));
  }

  heroEquity(table, iters = 2200) {
    const models = this.opponentModels(table);
    if (!models.length) return { equity: 1, samples: 0 };
    return equityVsRanges(this.heroCards(table), table.board, models, iters, this.rng);
  }

  advise(table) {
    this.sync(table);
    if (table.street === 'preflop') return this.advisePreflop(table);
    const A = this.advisePostflop(table);
    const note = this.shapeNote(table, A);
    if (note) A.why.push(note);
    return A;
  }

  // What does the opponent's range look like against us RIGHT NOW (no runouts)?
  // This is the "why" behind an equity number: how much of their range you already
  // beat, versus how much beats you.
  rangeShape(table) {
    const board = table.board;
    if (board.length < 3) return null;
    const models = this.opponentModels(table, 1);
    if (!models.length) return null;
    const hero = this.heroCards(table);
    const heroScore = evaluate(hero.concat(board));
    const { combos, weights } = models[0];
    let beat = 0, lose = 0, tie = 0, total = 0, drawsBehind = 0;
    for (let i = 0; i < combos.length; i++) {
      const w = weights ? weights[i] : 1;
      total += w;
      const s = evaluate(combos[i].concat(board));
      if (s > heroScore) lose += w;
      else if (s < heroScore) {
        beat += w;
        const d = analyzeHand(combos[i], board).draws;
        if (d.fd || d.oesd) drawsBehind += w;
      } else tie += w;
    }
    if (!total) return null;
    return { beat: beat / total, lose: lose / total, tie: tie / total, drawsBehind: drawsBehind / total };
  }

  // One sentence explaining where the equity number came from.
  shapeNote(table, A) {
    const shape = this.rangeShape(table);
    if (!shape) return null;
    A.nums.beatNow = shape.beat;
    A.nums.loseNow = shape.lose;
    A.nums.drawsBehind = shape.drawsBehind;
    const b = pct(shape.beat), l = pct(shape.lose);
    const made = A.an?.made ?? 0;
    let s = `Where that equity comes from: right now you beat about ${b}% of the hands they can hold here and lose to ${l}%`;
    if (shape.tie > 0.02) s += ` (${pct(shape.tie)}% ties)`;
    s += '. ';
    if (made <= MADE.ACE_HIGH) {
      s += `Most of that ${b}% is their missed high cards — you don't have to improve to beat those, you just have to reach showdown. Equity is "how often do I win," not "how often do I hit."`;
    } else if (shape.lose > shape.beat) {
      s += 'You are behind more of their range than you beat — a bluff-catcher, so the price and how often they bluff decide it.';
    } else {
      s += 'You are ahead of most of what they can hold — that is what makes this a value spot.';
    }
    if (shape.drawsBehind > 0.18) {
      s += ` Note ${pct(shape.drawsBehind)}% of their range is drawing at you — charge it.`;
    }
    return s;
  }

  // ---------------- PREFLOP ----------------

  advisePreflop(table) {
    const hero = table.players[this.heroSeat];
    const la = table.legalActions();
    const facing = facingFor(table, this.heroSeat);
    const ctx = facing.ctx;
    const pos = table.positionLabel(this.heroSeat);
    const cls = handClass(...hero.cards);
    const bb = table.bb;
    const effBB = effectiveStack(table, this.heroSeat) / bb;
    const anteInPlay = table.ante > 0;
    const short = this.mode === 'tourney' && effBB <= 14;
    const nLimp = ctx.limperSeats.length;
    // equal-blind games (MX 25/25) have double the dead money — open a size bigger
    const openBB = (this.mode === 'tourney' ? (effBB > 25 ? 2.5 : 2.2) : (this.liveSizing ? 3 : 2.5))
      + (table.sb === table.bb ? 1 : 0);
    const A = {
      street: 'preflop', pos, cls, facing: facing.kind,
      nums: { effBB, handPct: percentileOf(cls), pot: la.pot, toCall: la.toCall },
      why: [], tags: [], alsoFine: [],
    };
    const to = x => Math.max(la.minTo, Math.min(la.maxTo, Math.round(x)));
    const raise = x => ({ type: 'raise', to: to(x) });
    const jam = () => ({ type: 'raise', to: la.maxTo });

    // ---- unopened pot (maybe limpers) ----
    if (facing.kind === 'unopened' || facing.kind === 'limps') {
      // at equal blinds the SB sees the flop for free — play it like a BB option
      if (pos === 'BB' || (pos === 'SB' && la.canCheck)) {
        const isoChart = RFI.LJ.open;
        if (nLimp > 0 && isoChart.has(cls)) {
          A.best = raise((openBB + 1 + nLimp) * bb);
          A.alsoFine.push('check');
          A.why.push(`Limpers rarely have strong hands — punish them: raise big with your ${cls} and take it down or play a bloated pot in position of strength.`);
        } else if (nLimp === 0 && (pos === 'SB' ? RFI.SB.open.has(cls) : topRange(0.13).has(cls))) {
          A.best = raise((openBB + (pos === 'SB' ? 0 : 1)) * bb);
          A.alsoFine.push('check');
          A.why.push(pos === 'SB'
            ? `Blind vs blind with a free check available — but ${cls} wants to attack the BB, not split a free flop. Raise it.`
            : `Free flop available, but ${cls} is strong enough to raise the SB limp/complete for value.`);
        } else {
          A.best = { type: 'check' };
          A.why.push('Take your free flop. No need to build a pot out of position with a marginal hand.');
        }
        return this.finishPre(A, table);
      }

      if (short && facing.kind !== 'limps') {
        const pr = pushRange(effBB, pos, anteInPlay);
        A.nums.chartPct = pr ? rangePercent(pr) : 0;
        if (pr && pr.has(cls)) {
          A.best = jam();
          if (topRange(0.05).has(cls) && effBB > 10) A.alsoFine.push('raise-small');
          A.why.push(`At ${effBB.toFixed(0)}bb this is push/fold territory. ${cls} is a profitable all-in from ${pos} (Nash-approx chart).`);
          A.tags.push('shove-chart');
        } else {
          A.best = { type: 'fold' };
          A.why.push(`${cls} is below the ${effBB.toFixed(0)}bb jamming range from ${pos}. Folding preserves your fold equity for a better spot.`);
        }
        return this.finishPre(A, table);
      }

      const chart = rfiChartFor(pos);
      if (!chart) { A.best = { type: 'check' }; return this.finishPre(A, table); }
      A.nums.chartPct = rangePercent(chart.open);

      if (nLimp > 0) {
        const isoChart = isoChartFor(pos);
        const isoTo = (openBB + 1 + nLimp) * bb;
        if (isoChart.open.has(cls) || isoChart.mix.has(cls)) {
          A.best = raise(isoTo);
          if (OVERLIMP_OK.has(cls)) A.alsoFine.push('call');
          A.why.push(`Iso-raise the ${nLimp} limper${nLimp > 1 ? 's' : ''} — bigger than a normal open (${Math.round(isoTo / bb)}bb) so you don't invite a 5-way flop. Limpers pay off strong hands; make them pay to see cards.`);
        } else if (OVERLIMP_OK.has(cls)) {
          A.best = { type: 'call' };
          A.alsoFine.push('fold');
          A.why.push(`${cls} plays well multiway but isn't strong enough to iso-raise — over-limp and try to hit big (sets, straights, flushes get paid at limpy tables).`);
        } else {
          A.best = { type: 'fold' };
          A.why.push(`${cls} doesn't iso-raise or over-limp profitably from ${pos}. Loose limping along is how limpy tables get your stack.`);
        }
        return this.finishPre(A, table);
      }

      if (chart.open.has(cls)) {
        A.best = raise(openBB * bb);
        A.why.push(`${cls} is a standard open from ${pos} (top ${pct(rangePercent(chart.open))}% region). Playing more hands profitably means opening these — in position, with the initiative — not calling more.`);
      } else if (chart.mix.has(cls)) {
        A.best = raise(openBB * bb);
        A.alsoFine.push('fold');
        A.why.push(`${cls} from ${pos} is a borderline open — raise or fold are both fine. Never limp it.`);
      } else {
        A.best = { type: 'fold' };
        A.why.push(`${cls} is below the ${pos} opening range (top ${pct(rangePercent(chart.open))}%). Folding trash is not "too tight" — tight-fold discipline preflop is what funds your aggression elsewhere.`);
      }
      return this.finishPre(A, table);
    }

    // ---- facing an open ----
    if (facing.kind === 'open') {
      const bucket = openerBucket(ctx.openerPos || 'CO');
      const vo = VS_OPEN[bucket] || VS_OPEN.CO;
      const openTo = ctx.lastRaiseTo;
      const nCall = ctx.callersSinceRaise;
      const squeeze = nCall > 0;
      const threeBetTo = (pos === 'SB' || pos === 'BB' ? 4 : 3) * openTo + nCall * openTo;
      A.nums.openerPos = ctx.openerPos;

      // equal-blind SB has near-BB odds (a full blind already posted) — defend by price,
      // with an extra discount for the BB still live behind
      const sbAsBB = pos === 'SB' && table.sb === table.bb;
      if (pos === 'BB' || sbAsBB) {
        const bbKey = bucket === 'CO' || bucket === 'BTN' ? 'LP' : bucket;
        const b3 = BB_3BET[bbKey] || BB_3BET.LP;
        if (b3.v3.has(cls)) {
          A.best = raise(threeBetTo);
          A.why.push(`3-bet ${cls} for value from the ${pos} vs a ${ctx.openerPos} open — don't let them see a cheap flop in position against you.${sbAsBB ? ' At equal blinds your SB already has a full blind in, so play it like a big blind.' : ''}`);
        } else if (b3.b3.has(cls) && !squeeze) {
          A.best = raise(threeBetTo);
          A.alsoFine.push('call');
          A.why.push(`${cls} is a classic BB 3-bet bluff candidate (blockers/playability). Mixing in these is exactly how you stop being readable.`);
        } else {
          // price-based defense
          const price = la.toCall / (la.pot + la.toCall);
          const eq = this.heroEquity(table, 1500).equity;
          const realization = (bucket === 'SB' ? 0.95 : squeeze ? 0.8 : 0.85) - (sbAsBB ? 0.05 : 0);
          const realizable = eq * realization;
          A.nums.equity = eq; A.nums.price = price; A.nums.realizable = realizable;
          if (BB_PLAYABLE.has(cls) && realizable > price + 0.01) {
            A.best = { type: 'call' };
            if (realizable < price + 0.04) A.alsoFine.push('fold');
            A.why.push(`Getting ${pct(price)}% pot odds with ~${pct(eq)}% equity vs the ${ctx.openerPos} opening range (~${pct(realizable)}% after playing it out of position) — with a full blind already in, the ${pos} defends this${sbAsBB ? ' (equal blinds give the SB near-BB odds)' : ''}.`);
          } else {
            A.best = { type: 'fold' };
            if (BB_PLAYABLE.has(cls) && realizable > price - 0.03) A.alsoFine.push('call');
            A.why.push(`~${pct(eq)}% raw equity doesn't cover the ${pct(price)}% price once you discount for playing ${cls} out of position. This fold is discipline, not weakness.`);
          }
        }
        return this.finishPre(A, table);
      }

      if (pos === 'SB') {
        if (vo.v3.has(cls) || (vo.b3.has(cls) && !squeeze)) {
          A.best = raise(threeBetTo);
          if (vo.b3.has(cls)) A.alsoFine.push('fold');
          A.why.push(`From the SB play 3-bet-or-fold: flatting out of position invites the BB in and caps your range. ${cls} 3-bets ${vo.v3.has(cls) ? 'for value' : 'as a semi-bluff'}.`);
        } else if (SB_FLAT.has(cls)) {
          A.best = raise(threeBetTo);
          A.alsoFine.push('call');
          A.why.push(`${cls} can flat the open, but a 3-bet keeps the initiative — SB flatting is the least profitable seat in poker.`);
        } else {
          A.best = { type: 'fold' };
          A.why.push(`${cls} vs a ${ctx.openerPos} open, out of position, with the BB still behind: an easy fold.`);
        }
        return this.finishPre(A, table);
      }

      // in position behind the opener
      if (short) {
        const jamR = unionRanges(vo.v3, REJAM_EXTRA);
        if (jamR.has(cls)) {
          A.best = jam();
          A.why.push(`At ${effBB.toFixed(0)}bb, re-jamming ${cls} over the open maximizes fold equity + pot equity. Calling just bleeds your stack.`);
        } else {
          A.best = { type: 'fold' };
          if (['22', '33', '44', '55', '66', '77', '88'].includes(cls) && effBB >= 12) A.alsoFine.push('call');
          A.why.push(`Short-stacked, ${cls} can't call profitably and isn't strong enough to jam over a ${ctx.openerPos} open.`);
        }
        return this.finishPre(A, table);
      }

      if (vo.v3.has(cls)) {
        A.best = raise(threeBetTo);
        if (!squeeze && vo.call.has(cls)) A.alsoFine.push('call');
        A.why.push(`3-bet ${cls} for value vs a ${ctx.openerPos} open${squeeze ? ` (squeeze bigger with ${nCall} caller${nCall > 1 ? 's' : ''} in)` : ''}. Building pots with strong hands is where your win-rate lives.`);
      } else if (vo.b3.has(cls) && !squeeze) {
        A.best = raise(threeBetTo);
        A.alsoFine.push('fold');
        if (['CO', 'BTN'].includes(bucket)) A.alsoFine.push('call');
        A.why.push(`${cls} is a 3-bet bluff here: blocks strong hands, plays fine when called, folds out their weak opens. This is controlled aggression, not spew.`);
      } else if (vo.call.has(cls) || (vo.mix.has(cls) && !squeeze)) {
        A.best = { type: 'call' };
        if (vo.mix.has(cls)) A.alsoFine.push('fold');
        if (squeeze) A.why.push(`With ${nCall} caller${nCall > 1 ? 's' : ''} already in, ${cls} gets a great multiway price in position.`);
        else A.why.push(`${cls} flats the ${ctx.openerPos} open in position — right price, good playability, and you keep their weak hands in.`);
      } else {
        A.best = { type: 'fold' };
        A.why.push(`${cls} vs a ${ctx.openerPos} open: outside the continue range. Position doesn't rescue dominated hands.`);
      }
      return this.finishPre(A, table);
    }

    // ---- we opened, facing a 3-bet ----
    if (facing.kind === '3bet') {
      const key = openerBucket(pos) === 'EP' ? 'EP' : 'LP';
      const v3 = VS_3BET[key];
      const theirTo = ctx.lastRaiseTo;
      const fourBetTo = Math.round(theirTo * 2.3);
      const heroOOP = !isInPosition(table, this.heroSeat);
      if (short) {
        if (unionRanges(v3.v4, JAM_VS_3BET).has(cls)) {
          A.best = jam();
          A.why.push(`Short stack + 3-bet: jam ${cls} — flatting 3-bets shallow torches your stack.`);
        } else {
          A.best = { type: 'fold' };
          A.why.push(`${cls} can't continue vs a 3-bet at ${effBB.toFixed(0)}bb.`);
        }
        return this.finishPre(A, table);
      }
      if (v3.v4.has(cls)) {
        A.best = raise(fourBetTo);
        A.alsoFine.push('call');
        A.why.push(`4-bet ${cls} for value (to ~${Math.round(fourBetTo / bb)}bb). Slow-playing premiums vs 3-bets lets suited junk realize equity cheaply.`);
      } else if (v3.b4.has(cls)) {
        A.best = raise(fourBetTo);
        A.alsoFine.push('fold');
        A.why.push(`${cls} is the classic 4-bet bluff (A-blocker). Fold is fine too — never call.`);
      } else if (v3.call.has(cls)) {
        A.best = { type: 'call' };
        if (heroOOP) A.alsoFine.push('fold');
        A.why.push(`${cls} defends vs the 3-bet by calling${heroOOP ? ' (out of position this is close — folding is acceptable)' : ' in position'}.`);
      } else if (v3.mix.has(cls)) {
        A.best = { type: 'call' };
        A.alsoFine.push('fold');
        A.why.push(`${cls} is borderline vs a 3-bet — call or fold both fine.`);
      } else {
        A.best = { type: 'fold' };
        A.why.push(`${cls} vs a 3-bet is a clear fold — opening a hand does not commit you to it.`);
      }
      return this.finishPre(A, table);
    }

    // ---- facing a 4-bet after we 3-bet ----
    if (facing.kind === '4bet') {
      if (VS_4BET_JAM.has(cls)) {
        A.best = jam();
        A.why.push(`${cls} vs a 4-bet: get it in. You're at the top of your range.`);
      } else if (VS_4BET_CALL.has(cls) && la.toCall <= 0.12 * (hero.stack + hero.betRound)) {
        A.best = { type: 'call' };
        A.alsoFine.push('fold');
        A.why.push(`${cls} can peel a small 4-bet; fold to a big one.`);
      } else {
        A.best = { type: 'fold' };
        A.why.push(`${cls} vs a 4-bet is done — good 3-bets still fold to more strength.`);
      }
      return this.finishPre(A, table);
    }

    // ---- facing an all-in ----
    return this.adviseVsShove(table, A, la, ctx, cls, pos, effBB);
  }

  adviseVsShove(table, A, la, ctx, cls, pos, effBB) {
    const bb = table.bb;
    const pusher = table.players[ctx.lastRaiserSeat];
    const pusherPos = pusher ? table.positionLabel(pusher.seat) : 'CO';
    const pusherBB = pusher ? (pusher.totalPut + pusher.stack) / bb : effBB;
    let range;
    if (ctx.raises === 1) {
      range = pushRange(Math.min(pusherBB, 14), pusherPos, table.ante > 0) || topRange(0.05);
    } else if (ctx.raises === 2) {
      range = topRange(0.055);
    } else {
      range = topRange(0.03);
    }
    const dead = this.heroCards(table).concat(table.board);
    const eq = equityVsRanges(this.heroCards(table), [], [expandRange(range, dead)], 3000, this.rng).equity;
    const price = la.toCall / (la.pot + la.toCall);
    const behind = table.contenders().filter(p =>
      p.seat !== this.heroSeat && !p.allIn && this.tracker.modelFor(p.seat).base === null).length;
    let required = price + 0.012 * behind;
    let icmNote = null;

    if (this.mode === 'tourney' && this.tourneyProvider) {
      const t = this.tourneyProvider();
      if (t && t.stacks.length > 2) {
        const callAmt = la.toCall;
        const potTotal = la.pot;
        const heroI = t.heroIdx, pushI = t.idxOfSeat?.(ctx.lastRaiserSeat) ?? -1;
        if (pushI >= 0) {
          // stacks[] are CURRENT stacks (already net of chips committed to the pot)
          const fold = t.stacks.slice(), win = t.stacks.slice(), lose = t.stacks.slice();
          fold[pushI] += potTotal;
          win[heroI] = t.stacks[heroI] + potTotal;
          lose[heroI] = t.stacks[heroI] - callAmt;
          lose[pushI] = t.stacks[pushI] + potTotal + callAmt;
          const thr = icmCallThreshold(fold, win, lose, heroI, t.payouts);
          if (thr.threshold > required) {
            icmNote = `ICM: you need ~${pct(thr.threshold)}% (not just ${pct(price)}%) because tournament chips you lose are worth more than chips you win${t.nearBubble ? ' — and you are near the bubble' : ''}.`;
            required = thr.threshold;
            A.tags.push('icm');
          }
        }
      }
    }

    A.nums.equity = eq; A.nums.price = price; A.nums.required = required;
    const margin = eq - required;
    if (margin > 0.015) {
      A.best = { type: 'call' };
      if (margin < 0.04) A.alsoFine.push('fold');
      A.why.push(`Call: ~${pct(eq)}% equity vs a ${pusherPos} ${ctx.raises === 1 ? 'jamming' : 're-jamming'} range, needing ${pct(required)}%. Don't let an all-in scare you off a profitable call.`);
    } else {
      A.best = { type: 'fold' };
      if (margin > -0.02) A.alsoFine.push('call');
      A.why.push(`Fold: ~${pct(eq)}% equity vs their jamming range but you need ${pct(required)}%. Hero-calling thin is how stacks die.`);
    }
    if (icmNote) A.why.push(icmNote);
    return this.finishPre(A, table);
  }

  finishPre(A, table) {
    A.heroSeat = this.heroSeat;
    return A;
  }

  // ---------------- POSTFLOP ----------------

  advisePostflop(table) {
    const hero = table.players[this.heroSeat];
    const la = table.legalActions();
    const hole = hero.cards;
    const board = table.board;
    const an = analyzeHand(hole, board);
    const tex = boardTexture(board);
    const pos = table.positionLabel(this.heroSeat);
    const street = table.street;
    const bb = table.bb;
    const n = table.contenders().length - 1;
    const IP = isInPosition(table, this.heroSeat);
    const eff = effectiveStack(table, this.heroSeat);
    const pot = la.pot;
    const spr = pot > 0 ? (hero.stack / pot) : 99;
    const wasAggressor = this.prevStreetAggressor === this.heroSeat;
    const { equity } = this.heroEquity(table);
    const toCall = la.toCall;

    const A = {
      street, pos, cls: handClass(...hole), facing: toCall > 0 ? 'bet' : 'checkedTo',
      nums: { equity, pot, toCall, spr, n }, why: [], tags: [], alsoFine: [],
      made: an.madeName, an, tex, ip: IP, wasAggressor,
    };
    const to = x => Math.max(la.minTo, Math.min(la.maxTo, Math.round(x)));
    const betFrac = f => ({ type: 'raise', to: to(hero.betRound + Math.min(hero.stack, Math.round(pot * f))) });
    const jam = () => ({ type: 'raise', to: la.maxTo });

    const draws = an.draws;
    const comboDraw = (draws.fd && (draws.oesd || draws.gutshot)) ||
      (draws.fd && an.made >= MADE.WEAK_PAIR && an.made <= MADE.MID_PAIR) ||
      (draws.oesd && an.made >= MADE.WEAK_PAIR && an.made <= MADE.MID_PAIR);
    const goodDraw = draws.fd || draws.oesd || (draws.gutshot && (draws.overcards >= 1 || wasAggressor));
    const strongMade = an.made >= MADE.TWO_PAIR || an.made === MADE.OVERPAIR || an.made === MADE.TOP_PAIR_GK;
    const someMade = an.made >= MADE.WEAK_PAIR;
    const drawText = [
      draws.fd ? (draws.nutFd ? 'the nut flush draw' : 'a flush draw') : null,
      draws.oesd ? 'an open-ended straight draw' : null,
      draws.gutshot ? 'a gutshot' : null,
      draws.overcards && !someMade ? `${draws.overcards} overcard${draws.overcards > 1 ? 's' : ''}` : null,
    ].filter(Boolean).join(' + ');

    // ---------- no bet to face ----------
    if (toCall === 0) {
      const valueThresh = n > 1 ? 0.68 : 0.62;
      const isRiver = street === 'river';

      if (spr <= 1.6 && an.made >= MADE.TOP_PAIR_GK && !isRiver) {
        A.best = jam();
        A.tags.push('commit');
        A.why.push(`SPR is ${spr.toFixed(1)} — with ${an.madeName} you are pot-committed. Jamming now denies draws a cheap card; a big bet that sets up a river shove gets the same stack in and earns more from worse hands, so either is fine.`);
        return A;
      }

      if (equity >= valueThresh && (strongMade || (isRiver && someMade && equity >= (n > 1 ? 0.62 : 0.55)))) {
        const f = isRiver ? 0.6 : (tex.wet >= 3 ? 0.7 : n > 1 ? 0.6 : 0.5);
        A.best = betFrac(f);
        A.why.push(`Value bet ${an.madeName} (~${pct(equity)}% vs their range). At live tables the money comes from betting good hands — don't slowplay, don't check it back.`);
        if (isRiver && equity < 0.62) A.why.push('This is a thin value bet — exactly the muscle you are building. Loose-passive players call with worse.');
        A.tags.push('value');
        return A;
      }

      if (!isRiver && (comboDraw || (goodDraw && (wasAggressor || IP)))) {
        const f = tex.wet >= 3 ? 0.66 : 0.5;
        A.best = betFrac(f);
        if (!wasAggressor && !IP) A.alsoFine.push('check');
        else A.alsoFine.push('check');
        A.why.push(`Semi-bluff with ${drawText || 'your draw'}: you win when they fold now AND when you hit (~${an.outs} outs ≈ ${pct(Math.min(0.95, an.outs * (street === 'flop' ? 0.04 : 0.022)))}% by the ${street === 'flop' ? 'river' : 'next card'}). Betting draws is the antidote to fit-or-fold.`);
        A.tags.push('semibluff');
        return A;
      }

      if (wasAggressor && street === 'flop' && n <= 2 && !tex.monotone &&
          (tex.aceHigh || (tex.high && tex.dry))) {
        A.best = betFrac(0.33);
        if (!someMade && !goodDraw) A.alsoFine.push('check');
        A.why.push(`C-bet small (~1/3 pot) on ${tex.topRankChar}-high — this board smashes your raising range, not their calling range. A cheap bet here prints: they fold everything that missed (which is most hands).`);
        A.tags.push('cbet');
        return A;
      }

      if (wasAggressor && street === 'turn' && equity >= 0.52 && someMade) {
        A.best = betFrac(0.66);
        A.alsoFine.push('check');
        A.why.push(`Keep betting ${an.madeName} for value/protection (~${pct(equity)}% equity).`);
        return A;
      }

      if (!wasAggressor && IP && n === 1 && isRiver && someMade && equity >= 0.6) {
        A.best = betFrac(0.5);
        A.alsoFine.push('check');
        A.why.push(`They checked twice — take the thin value with ${an.madeName}.`);
        A.tags.push('value');
        return A;
      }

      if (!wasAggressor && IP && n === 1 && street !== 'river' && tex.dry && equity >= 0.45) {
        A.best = betFrac(0.4);
        A.alsoFine.push('check');
        A.why.push(`Checked to you in position on a dry board — a small stab wins this pot a ton, and you have backup equity.`);
        A.tags.push('stab');
        return A;
      }

      A.best = { type: 'check' };
      if (isRiver && !someMade && wasAggressor && n === 1) {
        A.alsoFine.push('bluff');
        A.why.push(`No showdown value — a bluff is defensible heads-up, but at loose-passive live tables checking and losing small is usually better than bluffing a player who can't fold.`);
      } else {
        A.why.push(someMade
          ? `Check ${an.madeName} — too thin to bet ${n > 1 ? 'multiway' : 'here'}, too good to fold to nothing. Control the pot.`
          : `Check. No made hand, no real draw${wasAggressor ? ', bad board for a c-bet' : ''} — save the chips for better spots. That's not fit-or-fold, that's picking your battles.`);
      }
      return A;
    }

    // ---------- facing a bet ----------
    const price = toCall / (pot + toCall);
    const impliedBonus = (street !== 'river' && (draws.fd || draws.oesd) &&
      table.players.some(p => p.seat !== hero.seat && p.inHand && !p.folded && p.stack > 1.5 * pot)) ? 0.04 : 0;
    let required = price;
    let icmNote = null;

    if (this.mode === 'tourney' && this.tourneyProvider && toCall >= hero.stack * 0.9) {
      const t = this.tourneyProvider();
      if (t && t.stacks.length > 2 && this.currentAggressor >= 0 && t.idxOfSeat) {
        const pushI = t.idxOfSeat(this.currentAggressor);
        if (pushI >= 0 && pushI !== t.heroIdx) {
          const callAmt = Math.min(toCall, hero.stack);
          const fold = t.stacks.slice(), win = t.stacks.slice(), lose = t.stacks.slice();
          fold[pushI] += pot;
          win[t.heroIdx] += pot; lose[t.heroIdx] -= callAmt; lose[pushI] += pot + callAmt;
          const thr = icmCallThreshold(fold, win, lose, t.heroIdx, t.payouts);
          if (thr.threshold > required) {
            required = thr.threshold;
            icmNote = `ICM raises the bar: need ~${pct(required)}% to call off your stack here.`;
            A.tags.push('icm');
          }
        }
      }
    }

    A.nums.price = price; A.nums.required = required; A.nums.impliedBonus = impliedBonus;
    const margin = equity + impliedBonus - required;
    A.nums.margin = margin;
    // deep-stack discipline: at high SPR one pair stops being a stack-off hand
    const deepNote = spr > 6 && someMade && an.made <= MADE.OVERPAIR && toCall > 0.4 * pot
      ? 'Deep-stack note: at this SPR one pair is a pot-control hand — the big pots belong to two pair plus and big draws.'
      : null;

    if (street !== 'river' && an.made >= MADE.TWO_PAIR && !(tex.monotone && an.made < MADE.FLUSH) &&
        !(tex.paired && an.made === MADE.TWO_PAIR)) {
      A.best = { type: 'raise', to: to(Math.min(la.maxTo, table.currentBet * 3.2)) };
      A.alsoFine.push('call');
      A.why.push(`Raise ${an.madeName} for value — flat-calling keeps their worse hands in cheaply and lets bad cards kill your action.`);
      A.tags.push('value');
      return A;
    }

    if (street === 'flop' && comboDraw && toCall <= 0.2 * hero.stack && la.canRaise) {
      A.best = { type: 'raise', to: to(table.currentBet * 3) };
      A.alsoFine.push('call');
      A.why.push(`Semi-bluff raise your combo draw (${drawText}, ~${an.outs} outs): huge equity plus fold equity. This is the aggressive line that turns "mediocre" into money.`);
      A.tags.push('semibluff');
      return A;
    }

    if (spr <= 1.6 && an.made >= MADE.TOP_PAIR_GK && street !== 'river') {
      A.best = { type: 'raise', to: la.maxTo };
      A.alsoFine.push('call');
      A.tags.push('commit');
      A.why.push(`Pot-committed with ${an.madeName} at SPR ${spr.toFixed(1)} — get it in.`);
      return A;
    }

    if (margin > 0.015) {
      A.best = { type: 'call' };
      if (margin < 0.045) A.alsoFine.push('fold');
      const bits = [`~${pct(equity)}% equity vs their range`, `need ${pct(required)}%`];
      if (impliedBonus) bits.push('plus implied odds when you hit');
      A.why.push(`Call: ${bits.join(', ')}. ${goodDraw && !someMade ? `You have ${drawText} — this is priced in, folding it is burning money.` : `With ${an.madeName} this price is profitable.`}`);
      if (deepNote) A.why.push(deepNote);
      if (icmNote) A.why.push(icmNote);
      return A;
    }

    A.best = { type: 'fold' };
    if (margin > -0.025) A.alsoFine.push('call');
    A.why.push(`Fold: ~${pct(equity)}% equity vs the range that bets here, needing ${pct(required)}%. ${someMade ? `${an.madeName} is a bluff-catcher at best — against live players who don't bluff enough, folding is profit.` : 'No hand, no draw, no price.'}`);
    if (deepNote) A.why.push(deepNote);
    if (icmNote) A.why.push(icmNote);
    return A;
  }

  // ---------------- GRADING ----------------

  normalizeAction(la, action) {
    if (action.type === 'raise') {
      return { type: 'raise', to: Math.min(action.to, la.maxTo) };
    }
    return { type: action.type };
  }

  grade(table, A, rawAction) {
    const la = table.legalActions();
    const action = this.normalizeAction(la || { maxTo: rawAction.to || 0 }, rawAction);
    const best = A.best;
    const out = { grade: 'best', tags: [], evLoss: 0, advice: A, action };

    const finish = (grade, text, tags = []) => {
      out.grade = grade;
      out.text = text || '';
      out.tags = tags;
      out.headline = `${GRADE_META[grade].icon} ${GRADE_META[grade].label}`;
      return out;
    };

    // sizing check when both raise
    if (action.type === 'raise' && best.type === 'raise') {
      const rec = best.to;
      if (action.to === la?.maxTo && rec >= 0.55 * la.maxTo) return finish('best', 'Shipping it is fine here.');
      const ratio = action.to / rec;
      if (ratio >= 0.65 && ratio <= 1.6) return finish('best', '');
      if (ratio < 0.65) {
        // pot-committed spots: a big bet that leaves a river shove gets the same
        // stack in over two streets — and earns more from worse hands.
        const potNow = A.nums.pot || 0;
        if (A.tags.includes('commit') && ratio >= 0.4 && action.to >= 0.5 * potNow) {
          return finish('fine',
            `Fine — betting ${fmtBB(table, action.to)} now leaves a river shove, so the same stack goes in over two streets. Jamming is simpler and denies draws the cheap card; betting-then-shipping gets called by more worse hands. Both are right.`);
        }
        return finish('inaccuracy',
          `Right move, but too small: ${fmtBB(table, action.to)} vs a recommended ~${fmtBB(table, rec)}. ${(A.nums.n ?? 1) > 1
            ? 'Small bets give great odds to everyone behind — size up and make draws pay.'
            : 'Small bets let draws peel cheap and leave value on the table — size up.'}`,
          ['size']);
      }
      return finish('inaccuracy',
        `Right move, but oversized: ${fmtBB(table, action.to)} vs ~${fmtBB(table, rec)}. Giant sizes fold out worse hands and only get action from better ones.`,
        ['size']);
    }

    if (action.type === best.type) return finish('best', '');

    const alsoFineHit =
      A.alsoFine.includes(action.type) ||
      (action.type === 'raise' && A.alsoFine.includes('raise-small')) ||
      (action.type === 'raise' && A.alsoFine.includes('bluff'));
    if (alsoFineHit) return finish('fine', 'A reasonable alternative — the recommended line is slightly better on average.');

    // wrong action: severity
    const margin = A.nums.margin ?? (A.nums.equity !== undefined && A.nums.required !== undefined
      ? A.nums.equity - A.nums.required : null);
    const street = A.street;
    const preflop = street === 'preflop';

    // folded when we should continue
    if (action.type === 'fold') {
      const isDraw = A.an && (A.an.draws.fd || A.an.draws.oesd || A.an.draws.gutshot);
      const tag = preflop ? 'tight-fold-pre' : isDraw ? 'tight-fold-draw' : 'tight-fold';
      let sev = 'mistake';
      let evLoss = 0;
      if (margin !== null) {
        const m = Math.abs(margin);
        sev = m < 0.04 ? 'inaccuracy' : m < 0.11 ? 'mistake' : 'blunder';
        evLoss = Math.round(m * (A.nums.pot + (A.nums.toCall || 0)));
      } else if (preflop) {
        const d = (A.nums.chartPct ?? 0.2) - A.nums.handPct;
        sev = d > 0.15 ? 'blunder' : d > 0.05 ? 'mistake' : 'inaccuracy';
        if (A.nums.handPct < 0.06) sev = 'blunder';
      } else if (best.type === 'raise' && A.tags.includes('value')) {
        sev = 'blunder';
      }
      out.evLoss = evLoss;
      return finish(sev,
        preflop
          ? `This fold is the leak you're here to fix. ${A.why[0] || ''}`
          : `Too tight. ${A.why[0] || ''}${evLoss ? ` Folding here burns roughly ${fmtChips(table, evLoss)} on average.` : ''}`,
        [tag]);
    }

    // called/checked when we should bet/raise
    if ((action.type === 'call' || action.type === 'check') && best.type === 'raise') {
      {
        if (A.tags.includes('value')) {
          const sev = (A.nums.equity ?? 0) > 0.72 ? 'mistake' : 'inaccuracy';
          return finish(sev,
            `Passive. ${A.why[0] || ''} Every missed value bet is money left on the table — at soft games this is the biggest winrate difference.`,
            ['missed-value', 'passive']);
        }
        if (A.tags.includes('semibluff') || A.tags.includes('cbet') || A.tags.includes('stab')) {
          return finish('inaccuracy',
            `Fit-or-fold showing. ${A.why[0] || ''}`,
            ['fit-or-fold', 'passive']);
        }
        if (preflop) {
          const prem = A.nums.handPct < 0.06;
          return finish(prem ? 'mistake' : 'inaccuracy',
            `${prem ? 'Never slow-play this preflop — ' : ''}${A.why[0] || 'Raising is the stronger line.'}`,
            action.type === 'call' && A.facing === 'unopened' ? ['limp', 'passive'] : ['passive']);
        }
        return finish('inaccuracy', A.why[0] || 'Raising is better.', ['passive']);
      }
    }

    // raised/called when we should fold (or check)
    if ((action.type === 'raise' || action.type === 'call') &&
        (best.type === 'fold' || best.type === 'check')) {
      if (action.type === 'call' && margin !== null) {
        const m = Math.abs(Math.min(0, margin));
        const sev = m < 0.04 ? 'fine' : m < 0.1 ? 'inaccuracy' : m < 0.17 ? 'mistake' : 'blunder';
        out.evLoss = Math.round(m * (A.nums.pot + (A.nums.toCall || 0)));
        return finish(sev,
          `Loose call: ~${pct(A.nums.equity)}% equity vs ${pct(A.nums.required)}% needed. This is the flip side of your leak — deviating from tight by calling more is exactly what loses money. Add aggression, not calls.`,
          ['station-call']);
      }
      if (preflop) {
        const d = A.nums.handPct - (A.nums.chartPct ?? 0.15);
        let sev = d < 0.06 ? 'inaccuracy' : d < 0.2 ? 'mistake' : 'blunder';
        // a cheap out-of-range call (completing for under ~1.5bb) is bad, not catastrophic
        if (action.type === 'call' && sev === 'blunder' && (A.nums.toCall ?? Infinity) <= 1.5 * table.bb) sev = 'mistake';
        return finish(sev,
          A.facing === 'limps'
            ? `Too loose for an iso-raise: with a limper in the pot you raise a TIGHTER range than your ${A.pos} opening chart — one seat tighter (${A.pos} uses the ${ISO_MAP[A.pos] || A.pos} chart), because a limper who calls kills the fold equity that justifies thin opens. ${A.cls} opens fine when it's folded to you; it doesn't iso.`
            : `Too loose: ${A.cls} is outside a sound ${A.pos} ${A.facing === 'unopened' ? 'opening' : 'continuing'} range. Widen with the charts, not with hope.`,
          action.type === 'call' ? ['station-call', 'loose'] : ['loose']);
      }
      const eq = A.nums.equity ?? 0.3;
      const sev = eq > 0.42 ? 'fine' : eq > 0.3 ? 'inaccuracy' : 'mistake';
      return finish(sev,
        sev === 'fine'
          ? 'Aggressive line — thinner than recommended but defensible with your equity.'
          : `Spewy: betting ~${pct(eq)}% equity into ${A.nums.n > 1 ? 'multiple players' : 'this range'} with no plan. Aggression needs equity or fold equity; this has neither.`,
        sev === 'fine' ? [] : ['bluff-spew']);
    }

    // raise instead of call (not covered above)
    if (action.type === 'raise' && best.type === 'call') {
      // If every opponent left is already all-in, "raising" IS calling — the
      // excess is returned uncalled. No fold equity exists to misuse.
      const liveOpps = table.contenders()
        .filter(p => p.seat !== this.heroSeat && !p.allIn);
      if (!liveOpps.length) {
        return finish('best',
          'Same thing here — the only player left is already all-in, so anything above the call comes straight back to you. Calling and shoving are identical.');
      }
      const strong = A.an && (A.an.made >= MADE.TWO_PAIR ||
        (A.an.draws.fd && (A.an.draws.oesd || A.an.draws.gutshot)));
      return finish(strong ? 'fine' : 'inaccuracy',
        strong ? 'Raising is a fine aggressive alternative here.'
          : `Calling is better: raising folds out the worse hands you beat and isolates you against better. ${A.why[0] || ''}`,
        []);
    }

    // check instead of call/fold nuance & anything else
    if (action.type === 'check' && best.type === 'call') return finish('fine', '');
    return finish('inaccuracy', A.why[0] || '', []);
  }

  recordDecision(table, advice, action, gradeObj) {
    this.handDecisions.push({
      street: advice.street, advice, action, ...gradeObj,
      board: table.board.slice(), pot: advice.nums.pot,
    });
  }
}

function fmtBB(table, chips) {
  return (chips / table.bb).toFixed(1).replace(/\.0$/, '') + 'bb';
}
function fmtChips(table, chips) {
  return chips >= 1000 ? (chips / 1000).toFixed(1).replace(/\.0$/, '') + 'k' : String(chips);
}
