import { handClass } from '../engine/cards.js';
import { analyzeHand, boardTexture, MADE } from '../engine/analysis.js';
import { RFI, rangePercent } from './ranges.js';
import { percentileOf } from './ranking.js';
import { pushRange } from './pushfold.js';
import { facingFor } from './context.js';

// Live-pool archetypes. Numbers are percentile gates (0 = nuts only, 1 = anything).
export const ARCHETYPES = {
  station: {
    label: 'Calling Station', desc: 'Plays half the deck, folds nothing with a pair or a draw. Value bet relentlessly; never bluff.',
    limpTop: 0.55, openMult: 0.45, threeBetTop: 0.02, callOpenTop: 0.42, callThreeBetTop: 0.2,
    cbet: 0.35, aggression: 0.15, bluff: 0.04, stationness: 1.0, callShoveMult: 1.5,
  },
  rock: {
    label: 'Rock', desc: 'Waits for premiums. Their raises mean it — fold good hands to their aggression, steal their blinds.',
    limpTop: 0.16, openMult: 0.65, threeBetTop: 0.022, callOpenTop: 0.07, callThreeBetTop: 0.03,
    cbet: 0.5, aggression: 0.25, bluff: 0.02, stationness: 0.15, callShoveMult: 0.6,
  },
  tag: {
    label: 'TAG Reg', desc: 'Tight-aggressive regular. Solid ranges, c-bets, folds when beaten. Respect their raises.',
    limpTop: 0, openMult: 1.0, threeBetTop: 0.045, callOpenTop: 0.13, callThreeBetTop: 0.06,
    cbet: 0.65, aggression: 0.5, bluff: 0.12, stationness: 0.35, callShoveMult: 1.0,
  },
  lag: {
    label: 'LAG', desc: 'Loose-aggressive: opens wide, 3-bets light, barrels. Call down lighter, let them bluff into you.',
    limpTop: 0, openMult: 1.45, threeBetTop: 0.09, callOpenTop: 0.16, callThreeBetTop: 0.08,
    cbet: 0.75, aggression: 0.7, bluff: 0.22, stationness: 0.45, callShoveMult: 1.25,
  },
  maniac: {
    label: 'Maniac', desc: 'Raises everything, overbets, never slows down. Tighten up, then stack them with big value hands.',
    limpTop: 0, openMult: 3.0, openTopFixed: 0.5, threeBetTop: 0.16, callOpenTop: 0.3, callThreeBetTop: 0.14,
    cbet: 0.85, aggression: 0.9, bluff: 0.32, stationness: 0.7, callShoveMult: 1.7,
  },
};

export const LINEUPS = {
  soft:     ['station', 'rock', 'station', 'tag', 'station', 'rock', 'lag', 'station'],
  standard: ['station', 'tag', 'rock', 'lag', 'station', 'tag', 'rock', 'station'],
  aggro:    ['lag', 'tag', 'maniac', 'station', 'tag', 'lag', 'rock', 'tag'],
};
export const BOT_NAMES = ['Beto', 'Lupita', 'El Profe', 'Doña Mary', 'Paco', 'Güero',
  'La Jefa', 'Toño', 'Karla', 'Memo', 'Xime', 'Chuy'];

// who was the aggressor entering the current street?
function prevStreetAggressor(table) {
  let lastAgg = -1, snapshot = -1;
  for (const ev of table.events) {
    if (ev.t === 'street') snapshot = lastAgg;
    if (ev.t === 'action' && (ev.action === 'bet' || ev.action === 'raise')) lastAgg = ev.seat;
  }
  return snapshot;
}

const roundTo = (x, step) => Math.max(step, Math.round(x / step) * step);

export function botDecide(table, seat, rng = Math.random) {
  const p = table.players[seat];
  const arch = ARCHETYPES[p.archetype] || ARCHETYPES.tag;
  const la = table.legalActions();
  const facing = facingFor(table, seat);
  const cls = handClass(...p.cards);
  const h = percentileOf(cls);
  const bb = table.bb;
  const step = table.sb;
  const pot = la.pot;
  const noise = () => 0.85 + rng() * 0.35;

  const fold = () => (la.canCheck ? { type: 'check' } : { type: 'fold' });
  const call = () => (la.canCall ? { type: 'call' } : { type: 'check' });
  const raiseTo = x => la.canRaise
    ? { type: 'raise', to: Math.max(la.minTo, Math.min(la.maxTo, roundTo(x, step))) }
    : call();
  const jam = () => la.canRaise ? { type: 'raise', to: la.maxTo } : call();

  if (table.street === 'preflop') {
    const pos = table.positionLabel(seat);
    const ctx = facing.ctx;
    const nLimp = ctx.limperSeats.length;
    const effBB = (p.stack + p.betRound) / bb;
    const posPct = RFI[pos] ? rangePercent(RFI[pos].open) : 0.18;
    const short = table.ante > 0 || effBB <= 12; // tourney-ish shortstack behavior

    if (facing.kind === 'unopened' || facing.kind === 'limps') {
      if (pos === 'BB' && la.canCheck) {
        if (h <= 0.05 && la.canRaise) return raiseTo((3 + nLimp) * bb * noise());
        return { type: 'check' };
      }
      if (short && effBB <= 10) {
        const pr = pushRange(effBB, pos, table.ante > 0);
        if (pr && pr.has(cls) && !(arch === ARCHETYPES.rock && h > rangePercent(pr) * 0.7)) return jam();
        if (h > (arch.limpTop || 0)) return fold();
      }
      const openTop = arch.openTopFixed ?? Math.min(0.55, posPct * arch.openMult);
      if (h <= openTop) {
        const size = (2.5 + (rng() < 0.4 ? 0.5 : 0) + nLimp + (arch === ARCHETYPES.maniac && rng() < 0.3 ? 1.5 : 0)) * bb;
        return raiseTo(size * noise());
      }
      if (h <= arch.limpTop && facing.kind === 'limps') return call();
      if (h <= arch.limpTop && ['LJ', 'HJ', 'CO', 'BTN', 'SB'].includes(pos)) return call();
      return fold();
    }

    if (facing.kind === 'open') {
      const openTo = ctx.lastRaiseTo;
      if (h <= arch.threeBetTop) return raiseTo(openTo * 3.2 * noise());
      // occasional light 3-bet from the aggressive types
      if (arch.bluff > 0.1 && h < arch.callOpenTop && rng() < arch.bluff * 0.35) {
        return raiseTo(openTo * 3.2 * noise());
      }
      const priceOk = la.toCall <= 4.5 * bb || h < arch.callOpenTop * 0.6;
      if (h <= arch.callOpenTop && priceOk) return call();
      return fold();
    }

    if (facing.kind === '3bet') {
      if (h <= arch.threeBetTop * 0.45) {
        return la.maxTo <= ctx.lastRaiseTo * 3 ? jam() : raiseTo(ctx.lastRaiseTo * 2.3 * noise());
      }
      if (h <= arch.callThreeBetTop) return call();
      return fold();
    }

    if (facing.kind === '4bet') {
      if (h <= 0.02) return jam();
      if (h <= 0.035 * (1 + arch.stationness)) return call();
      return fold();
    }

    // facing a shove
    const price = la.toCall / (pot + la.toCall);
    const base = price < 0.3 ? 0.22 : price < 0.42 ? 0.12 : 0.075;
    if (h <= base * arch.callShoveMult) return call();
    return fold();
  }

  // ---------------- postflop ----------------
  const an = analyzeHand(p.cards, table.board);
  const tex = boardTexture(table.board);
  const street = table.street;
  const wasAgg = prevStreetAggressor(table) === seat;
  const draws = an.draws;
  const isDraw = street !== 'river' && (draws.fd || draws.oesd || (draws.gutshot && draws.overcards >= 1));

  let tier;
  if (an.made >= MADE.SET || (an.made === MADE.TWO_PAIR && !tex.paired && !(tex.monotone))) tier = 'monster';
  else if (an.made >= MADE.TWO_PAIR || an.made === MADE.OVERPAIR || an.made === MADE.TOP_PAIR_GK) tier = 'strong';
  else if (an.made >= MADE.WEAK_PAIR || an.strongUnderpair ||
    (an.made === MADE.ACE_HIGH && draws.overcards >= 1)) tier = 'marginal';
  else if (isDraw) tier = 'draw';
  else tier = 'air';
  if (tier === 'marginal' && isDraw) tier = 'draw';

  if (la.toCall > 0) {
    const priceFrac = la.toCall / Math.max(1, pot - la.toCall);
    const potOdds = la.toCall / (pot + la.toCall);

    if (tier === 'monster') {
      const raiseP = (street === 'river' ? 0.3 : 0.5) + arch.aggression * 0.35;
      if (rng() < raiseP && la.canRaise) {
        const target = table.currentBet * 3 * noise();
        return target > 0.55 * (p.betRound + p.stack) ? jam() : raiseTo(target);
      }
      return call();
    }
    if (tier === 'strong') {
      if (street === 'flop' && rng() < arch.aggression * 0.25 && la.canRaise) return raiseTo(table.currentBet * 2.8);
      if (arch.stationness < 0.25 && street === 'river' && priceFrac > 0.85 && rng() < 0.45) return fold();
      return call();
    }
    if (tier === 'marginal') {
      const cap = 0.3 + arch.stationness * 0.75;
      return priceFrac <= cap ? call() : fold();
    }
    if (tier === 'draw') {
      if (rng() < arch.aggression * 0.3 && la.canRaise && street === 'flop') return raiseTo(table.currentBet * 3);
      const outsEq = Math.min(0.9, an.outs * (street === 'flop' ? 0.04 : 0.022));
      return potOdds <= outsEq + 0.04 + arch.stationness * 0.08 ? call() : fold();
    }
    if (rng() < arch.bluff * (street === 'river' ? 0.12 : 0.25) && la.canRaise) return raiseTo(table.currentBet * 3);
    return fold();
  }

  // no bet to face
  const size = f => pot * f * noise();
  if (tier === 'monster' || tier === 'strong') {
    const betP = arch === ARCHETYPES.station ? 0.45 : 0.78;
    if (rng() < betP) {
      const f = street === 'river' ? 0.65 : tex.wet >= 3 ? 0.7 : 0.55;
      return raiseTo(size(f));
    }
    return { type: 'check' };
  }
  if (tier === 'draw') {
    if (rng() < arch.aggression * 0.65) return raiseTo(size(0.55));
    return { type: 'check' };
  }
  if (tier === 'marginal') {
    if (rng() < arch.aggression * 0.22) return raiseTo(size(0.35));
    return { type: 'check' };
  }
  // air
  if (wasAgg && street === 'flop' && rng() < arch.cbet) return raiseTo(size(0.42));
  if (wasAgg && street !== 'flop' && rng() < arch.bluff * 0.8) return raiseTo(size(0.6));
  if (!wasAgg && rng() < arch.bluff * 0.35) return raiseTo(size(0.5));
  if (arch === ARCHETYPES.maniac && rng() < 0.13) return raiseTo(size(1.15));
  return { type: 'check' };
}
