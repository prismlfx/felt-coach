import { freshDeck, shuffle } from './cards.js';
import { evaluate, describe } from './evaluator.js';

export const STREETS = ['preflop', 'flop', 'turn', 'river'];

// Position labels from the small blind clockwise, by table size.
const POS_ORDERS = {
  2: ['SB', 'BB'],
  3: ['SB', 'BB', 'BTN'],
  4: ['SB', 'BB', 'CO', 'BTN'],
  5: ['SB', 'BB', 'HJ', 'CO', 'BTN'],
  6: ['SB', 'BB', 'LJ', 'HJ', 'CO', 'BTN'],
  // Short tables drop the EARLIEST seats: a position is defined by its distance
  // from the button, so first-to-act 7-handed sits where 9-max MP sits and plays
  // that (wider) range — not UTG's.
  7: ['SB', 'BB', 'MP', 'LJ', 'HJ', 'CO', 'BTN'],
  8: ['SB', 'BB', 'UTG', 'MP', 'LJ', 'HJ', 'CO', 'BTN'],
  9: ['SB', 'BB', 'UTG', 'UTG1', 'LJ', 'HJ', 'CO', 'BTN'], // 9th inserted below
};

export class Table {
  // cfg: { players: [{name, stack, isHero, archetype}], sb, bb, ante=0, button=0, rng, deck }
  constructor(cfg) {
    this.sb = cfg.sb; this.bb = cfg.bb; this.ante = cfg.ante || 0;
    this.anteAll = !!cfg.anteAll; // true: every player antes (GG-style); false: BB ante
    this.rng = cfg.rng || Math.random;
    this.button = cfg.button ?? 0;
    this.fixedDeck = cfg.deck || null; // tests: prearranged, dealt from the end
    this.players = cfg.players.map((p, i) => ({
      seat: i, name: p.name, isHero: !!p.isHero, archetype: p.archetype || null,
      stack: p.stack, cards: [], inHand: false, folded: false, allIn: false,
      betRound: 0, totalPut: 0, hasActed: false, cantRaise: false, sittingOut: false,
    }));
    this.handNo = 0;
    this.events = [];
    this.handOver = true;
    this.results = null;
  }

  emit(e) { this.events.push(e); return e; }

  alivePlayers() { return this.players.filter(p => p.stack > 0 && !p.sittingOut); }
  inHandPlayers() { return this.players.filter(p => p.inHand); }
  contenders() { return this.players.filter(p => p.inHand && !p.folded); }

  nextSeatFrom(seat, pred) {
    const n = this.players.length;
    for (let i = 1; i <= n; i++) {
      const p = this.players[(seat + i) % n];
      if (pred(p)) return p.seat;
    }
    return -1;
  }

  moveButton() {
    // simplified button movement: next player with chips (no dead-button rule)
    this.button = this.nextSeatFrom(this.button, p => p.stack > 0 && !p.sittingOut);
  }

  potSize() { return this.players.reduce((a, p) => a + p.totalPut, 0); }
  toCall(p) { return Math.max(0, this.currentBet - p.betRound); }

  pay(p, amt, kind) {
    const actual = Math.min(amt, p.stack);
    p.stack -= actual;
    p.totalPut += actual;
    if (kind !== 'ante') p.betRound += actual;
    if (p.stack === 0) p.allIn = true;
    return actual;
  }

  positionLabel(seat) {
    const inHand = this.players.filter(p => p.inHand);
    const n = inHand.length;
    const order = POS_ORDERS[Math.min(n, 9)] ||
      ['SB', 'BB', 'UTG', 'UTG1', 'UTG2', 'LJ', 'HJ', 'CO', 'BTN'];
    let labels = order;
    if (n === 9) labels = ['SB', 'BB', 'UTG', 'UTG1', 'MP', 'LJ', 'HJ', 'CO', 'BTN'];
    // walk clockwise from SB
    const sbSeat = this.sbSeat;
    let idx = 0;
    let seatCursor = sbSeat;
    for (let i = 0; i < n; i++) {
      if (seatCursor === seat) return labels[idx];
      seatCursor = this.nextSeatFrom(seatCursor, p => p.inHand);
      idx++;
    }
    return '?';
  }

  startHand() {
    this.handNo++;
    this.events = [];
    this.results = null;
    this.board = [];
    this.street = 'preflop';
    this.handOver = false;
    for (const p of this.players) {
      p.cards = []; p.folded = false; p.allIn = false;
      p.betRound = 0; p.totalPut = 0; p.hasActed = false; p.cantRaise = false;
      p.inHand = p.stack > 0 && !p.sittingOut;
    }
    const inHand = this.inHandPlayers();
    if (inHand.length < 2) { this.handOver = true; return; }

    const hu = inHand.length === 2;
    this.sbSeat = hu ? this.button : this.nextSeatFrom(this.button, p => p.inHand);
    this.bbSeat = this.nextSeatFrom(this.sbSeat, p => p.inHand);
    const sbP = this.players[this.sbSeat], bbP = this.players[this.bbSeat];

    if (this.ante > 0) {
      for (const p of (this.anteAll ? inHand : [bbP])) {
        const a = this.pay(p, this.ante, 'ante');
        this.emit({ t: 'ante', seat: p.seat, amount: a });
      }
    }
    this.emit({ t: 'post', seat: sbP.seat, amount: this.pay(sbP, this.sb) });
    this.emit({ t: 'post', seat: bbP.seat, amount: this.pay(bbP, this.bb) });
    this.currentBet = this.bb;
    this.minRaiseSize = this.bb;

    this.deck = this.fixedDeck ? this.fixedDeck.slice() : shuffle(freshDeck(), this.rng);
    for (const p of inHand) p.cards = [this.deck.pop(), this.deck.pop()];
    this.emit({ t: 'deal', hand: this.handNo });

    this.actorSeat = this.nextEligibleFrom(this.bbSeat);
    if (this.actorSeat < 0) this.finishStreetOrHand();
  }

  eligible(p) {
    return p.inHand && !p.folded && !p.allIn && (p.betRound < this.currentBet || !p.hasActed);
  }

  nextEligibleFrom(seat) { return this.nextSeatFrom(seat, p => this.eligible(p)); }

  currentPlayer() {
    return this.handOver || this.actorSeat < 0 ? null : this.players[this.actorSeat];
  }

  legalActions() {
    const p = this.currentPlayer();
    if (!p) return null;
    const toCall = this.toCall(p);
    const maxTo = p.betRound + p.stack;
    const minTo = Math.min(this.currentBet + this.minRaiseSize, maxTo);
    return {
      seat: p.seat, toCall: Math.min(toCall, p.stack),
      canCheck: toCall === 0,
      canCall: toCall > 0,
      canRaise: !p.cantRaise && maxTo > this.currentBet,
      minTo, maxTo,
      pot: this.potSize(),
    };
  }

  act(action) {
    const p = this.currentPlayer();
    if (!p) throw new Error('no actor');
    const la = this.legalActions();
    const potBefore = this.potSize();
    const toCallBefore = la.toCall;
    let ev;

    if (action.type === 'fold') {
      p.folded = true; p.hasActed = true;
      ev = { t: 'action', action: 'fold' };
    } else if (action.type === 'check') {
      if (!la.canCheck) throw new Error('cannot check');
      p.hasActed = true;
      ev = { t: 'action', action: 'check' };
    } else if (action.type === 'call') {
      if (!la.canCall) throw new Error('cannot call');
      const amt = this.pay(p, this.toCall(p));
      p.hasActed = true;
      ev = { t: 'action', action: 'call', amount: amt };
    } else if (action.type === 'raise') {
      if (!la.canRaise) throw new Error('cannot raise');
      let to = Math.min(Math.round(action.to), la.maxTo);
      if (to <= this.currentBet) throw new Error('raise must exceed current bet');
      const isFullRaise = (to - this.currentBet) >= this.minRaiseSize;
      if (to < la.minTo && to !== la.maxTo) throw new Error('below min raise');
      this.pay(p, to - p.betRound);
      const wasBet = this.currentBet === 0;
      if (isFullRaise) {
        this.minRaiseSize = to - this.currentBet;
        for (const q of this.players) {
          if (q !== p && q.inHand && !q.folded && !q.allIn) { q.hasActed = false; q.cantRaise = false; }
        }
      } else {
        // short all-in: players who already acted keep the right to call/fold but not re-raise
        for (const q of this.players) if (q !== p && q.hasActed) q.cantRaise = true;
      }
      this.currentBet = to;
      p.hasActed = true;
      this.lastAggressorSeat = p.seat;
      ev = { t: 'action', action: wasBet ? 'bet' : 'raise', to, allIn: p.allIn };
    } else {
      throw new Error('unknown action ' + action.type);
    }

    Object.assign(ev, {
      seat: p.seat, street: this.street, potBefore, toCallBefore,
      pos: this.positionLabel(p.seat),
    });
    this.emit(ev);

    if (this.contenders().length === 1) { this.awardUncontested(); return ev; }

    const next = this.nextEligibleFrom(p.seat);
    if (next >= 0) this.actorSeat = next;
    else this.finishStreetOrHand();
    return ev;
  }

  // Return the uncalled portion of the biggest wager to its owner (end of street).
  refundUncalled() {
    let max1 = 0, max2 = 0, maxP = null;
    for (const p of this.players) {
      if (!p.inHand) continue;
      if (p.betRound > max1) { max2 = max1; max1 = p.betRound; maxP = p; }
      else if (p.betRound > max2) max2 = p.betRound;
    }
    if (maxP && max1 > max2) {
      const refund = max1 - max2;
      maxP.stack += refund;
      maxP.betRound -= refund;
      maxP.totalPut -= refund;
      if (maxP.stack > 0) maxP.allIn = false;
      this.emit({ t: 'refund', seat: maxP.seat, amount: refund });
    }
  }

  endStreetBookkeeping() {
    this.refundUncalled();
    for (const p of this.players) { p.betRound = 0; p.hasActed = false; p.cantRaise = false; }
    this.currentBet = 0;
    this.minRaiseSize = this.bb;
    this.actorSeat = -1;
  }

  dealStreet() {
    const n = this.street === 'flop' ? 3 : 1;
    for (let i = 0; i < n; i++) this.board.push(this.deck.pop());
    this.emit({ t: 'street', street: this.street, board: this.board.slice() });
  }

  finishStreetOrHand() {
    this.endStreetBookkeeping();
    const canStillBet = this.contenders().filter(p => !p.allIn);

    if (this.street === 'river') { this.showdown(); return; }

    if (canStillBet.length <= 1) {
      // everyone (effectively) all-in: run out the remaining board
      this.emit({ t: 'runout' });
      while (this.street !== 'river') {
        this.street = STREETS[STREETS.indexOf(this.street) + 1];
        this.dealStreet();
      }
      this.showdown();
      return;
    }

    this.street = STREETS[STREETS.indexOf(this.street) + 1];
    this.dealStreet();
    this.actorSeat = this.nextEligibleFrom(this.button);
    if (this.actorSeat < 0) this.finishStreetOrHand();
  }

  awardUncontested() {
    this.refundUncalled();
    const winner = this.contenders()[0];
    const total = this.potSize();
    winner.stack += total;
    for (const p of this.players) p.totalPut = 0;
    this.results = {
      uncontested: true,
      pots: [{ amount: total, winners: [{ seat: winner.seat, share: total }] }],
      showdown: [],
    };
    this.emit({ t: 'win', seat: winner.seat, amount: total, uncontested: true });
    this.handOver = true;
    this.actorSeat = -1;
  }

  buildPots() {
    const contribs = this.players.map(p => ({ p, amt: p.totalPut }));
    const pots = [];
    for (;;) {
      const live = contribs.filter(c => c.amt > 0);
      if (!live.length) break;
      const contestants = live.filter(c => c.p.inHand && !c.p.folded);
      if (!contestants.length) {
        // only folded chips left (can't normally happen after refunds) — sweep into last pot
        const extra = live.reduce((a, c) => a + c.amt, 0);
        live.forEach(c => c.amt = 0);
        if (pots.length) pots[pots.length - 1].amount += extra;
        break;
      }
      const L = Math.min(...contestants.map(c => c.amt));
      let amount = 0;
      for (const c of contribs) { const take = Math.min(c.amt, L); amount += take; c.amt -= take; }
      const eligible = contestants.map(c => c.p);
      const prev = pots[pots.length - 1];
      if (prev && prev.eligible.length === eligible.length) prev.amount += amount;
      else pots.push({ amount, eligible });
    }
    return pots;
  }

  showdown() {
    const pots = this.buildPots();
    const contenders = this.contenders();
    const shown = contenders.map(p => ({
      seat: p.seat, cards: p.cards.slice(),
      score: evaluate(p.cards.concat(this.board)),
    }));
    shown.forEach(s => s.desc = describe(s.score));
    const scoreBySeat = new Map(shown.map(s => [s.seat, s.score]));

    const potResults = [];
    for (const pot of pots) {
      const best = Math.max(...pot.eligible.map(p => scoreBySeat.get(p.seat)));
      const winners = pot.eligible.filter(p => scoreBySeat.get(p.seat) === best);
      // odd chips: first winner clockwise from the small blind gets the remainder
      const ordered = [];
      let cursor = this.sbSeat;
      for (let i = 0; i < this.players.length; i++) {
        const w = winners.find(p => p.seat === cursor);
        if (w) ordered.push(w);
        cursor = (cursor + 1) % this.players.length;
      }
      const base = Math.floor(pot.amount / winners.length);
      let remainder = pot.amount - base * winners.length;
      const shares = ordered.map(w => {
        const extra = remainder > 0 ? 1 : 0;
        remainder -= extra;
        w.stack += base + extra;
        return { seat: w.seat, share: base + extra };
      });
      potResults.push({ amount: pot.amount, winners: shares });
    }
    for (const p of this.players) p.totalPut = 0;
    this.results = { uncontested: false, pots: potResults, showdown: shown };
    this.emit({ t: 'showdown', pots: potResults, shown });
    this.handOver = true;
    this.actorSeat = -1;
  }
}
