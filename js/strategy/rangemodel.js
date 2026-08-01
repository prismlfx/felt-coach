import { classCombos, handClass } from '../engine/cards.js';
import { analyzeHand, boardTexture, MADE } from '../engine/analysis.js';
import { RFI, VS_OPEN, BB_PLAYABLE, unionRanges, openerBucket } from './ranges.js';
import { topRange } from './ranking.js';

// Estimated range for one opponent, built from their observed actions.
// Preflop actions set the base class set; postflop actions add per-combo
// weight filters evaluated against the board at that moment.
export class RangeModel {
  constructor() {
    this.base = null;           // Set of classes (null = no voluntary action yet)
    this.filters = [];          // [{ board: [...], kind: 'bet'|'call'|'check' }]
    this.label = 'unknown';
  }

  setBase(set, label) {
    this.base = set;
    this.label = label;
  }

  tightenTo(fraction, label) {
    // keep only the top `fraction` of current base by ranking
    if (!this.base) { this.setBase(topRange(fraction), label); return; }
    const keep = topRange(fraction);
    const next = new Set([...this.base].filter(c => keep.has(c)));
    this.setBase(next.size ? next : keep, label);
  }

  addFilter(board, kind) {
    this.filters.push({ board: board.slice(), kind, tex: boardTexture(board) });
  }

  static comboMultiplier(kind, an, tex) {
    const strong = an.made >= MADE.TWO_PAIR ||
      an.made === MADE.OVERPAIR || an.made === MADE.TOP_PAIR_GK;
    const decent = an.made >= MADE.MID_PAIR || an.strongUnderpair;
    const draw = an.draws.fd || an.draws.oesd ||
      (an.draws.gutshot && an.draws.overcards >= 1);
    if (kind === 'bet') {
      // How often does air actually bet? Dry, disconnected boards get c-bet with
      // almost anything; wet boards mean a bet is far more likely to be real.
      const airW = !tex ? 0.25 : tex.wet >= 3 ? 0.15 : tex.wet <= 1 ? 0.45 : 0.28;
      return strong ? 1 : draw ? 0.85 : decent ? 0.45 : airW;
    }
    if (kind === 'call') return strong ? 0.95 : draw ? 1 : decent ? 0.9 : 0.25;
    /* check */ return strong ? 0.6 : 1;
  }

  // Concrete weighted combos for equity sampling.
  expand(deadCards) {
    const base = this.base || topRange(0.85); // no info: nearly anything
    const dead = new Set(deadCards);
    const combos = [], weights = [];
    for (const cls of base) {
      for (const combo of classCombos(cls)) {
        if (dead.has(combo[0]) || dead.has(combo[1])) continue;
        let w = 1;
        for (const f of this.filters) {
          w *= RangeModel.comboMultiplier(f.kind, analyzeHand(combo, f.board), f.tex);
          if (w < 0.03) break;
        }
        if (w >= 0.03) { combos.push(combo); weights.push(w); }
      }
    }
    if (!combos.length) {
      // filters killed everything (rare) — fall back to base unweighted
      for (const cls of base) for (const combo of classCombos(cls)) {
        if (!dead.has(combo[0]) && !dead.has(combo[1])) { combos.push(combo); weights.push(1); }
      }
    }
    return { combos, weights };
  }
}

// Session-level per-seat stats: develop live reads over many hands.
export class SeatStats {
  constructor() { this.hands = 0; this.vpip = 0; this.pfr = 0; this.aggActs = 0; this.passActs = 0; }
  get vpipRate() { return this.hands ? this.vpip / this.hands : null; }
  get pfrRate() { return this.hands ? this.pfr / this.hands : null; }
  get aggression() {
    const t = this.aggActs + this.passActs;
    return t >= 6 ? this.aggActs / t : null;
  }
  readLabel() {
    if (this.hands < 8) return null;
    const v = this.vpipRate, pf = this.pfrRate;
    if (v > 0.45) return pf > 0.25 ? 'maniac' : 'calling station';
    if (v > 0.3) return pf > 0.18 ? 'loose-aggressive' : 'loose-passive';
    if (v < 0.16) return 'rock';
    return pf > 0.12 ? 'solid regular' : 'tight-passive';
  }
}

// Maintains RangeModels for every opponent through a hand.
export class RangeTracker {
  constructor(seatStats) {
    this.models = new Map();
    this.seatStats = seatStats || new Map();
  }

  modelFor(seat) {
    if (!this.models.has(seat)) this.models.set(seat, new RangeModel());
    return this.models.get(seat);
  }

  startHand(table) {
    this.models.clear();
    for (const p of table.inHandPlayers()) {
      this.models.set(p.seat, new RangeModel());
      const st = this.seatStats.get(p.seat);
      if (st) st.hands++;
    }
  }

  // widen/tighten default ranges using session reads
  observedWidth(seat, fallback) {
    const st = this.seatStats.get(seat);
    const v = st?.vpipRate;
    if (st && st.hands >= 10 && v !== null) return Math.min(0.75, Math.max(0.08, v));
    return fallback;
  }

  onAction(table, ev, ctxBefore) {
    if (ev.t !== 'action') return;
    const m = this.modelFor(ev.seat);
    const st = this.seatStats.get(ev.seat);
    const board = table.board.slice(0, ev.street === 'flop' ? 3 : ev.street === 'turn' ? 4 : 5);

    if (ev.street === 'preflop') {
      const ctx = ctxBefore;
      if (ev.action === 'call') {
        if (st) st.vpip += m.base ? 0 : 1;
        if (ctx.raises === 0) {
          m.setBase(topRange(this.observedWidth(ev.seat, 0.42)), 'limp');
        } else if (ctx.raises === 1) {
          if (m.base && m.label === 'limp') m.tightenTo(0.28, 'limp-call');
          else {
            const bucket = openerBucket(ctx.openerPos || 'CO');
            const isBB = ev.seat === table.bbSeat;
            m.setBase(isBB
              ? new Set([...BB_PLAYABLE].filter(c => topRange(this.observedWidth(ev.seat, 0.5)).has(c)))
              : unionRanges(VS_OPEN[bucket]?.call, VS_OPEN[bucket]?.mix), 'call-vs-open');
          }
        } else {
          m.tightenTo(0.08, 'call-vs-3bet');
        }
      } else if (ev.action === 'raise' || ev.action === 'bet') {
        if (st) { st.vpip += m.base ? 0 : 1; st.pfr++; }
        if (ctx.raises === 0) {
          const chart = RFI[ev.pos];
          const width = this.observedWidth(ev.seat, null);
          m.setBase(width !== null && width > 0.4
            ? topRange(Math.min(0.5, width))
            : chart ? unionRanges(chart.open, chart.mix) : topRange(0.2), 'open');
        } else if (ctx.raises === 1) {
          const bucket = openerBucket(ctx.openerPos || 'CO');
          const vo = VS_OPEN[bucket] || VS_OPEN.CO;
          m.setBase(unionRanges(vo.v3, vo.b3), '3bet');
        } else {
          m.setBase(topRange(0.035), '4bet+');
        }
      }
      // checks (BB option) leave the model as-is
    } else {
      if (ev.action === 'bet' || ev.action === 'raise') {
        m.addFilter(board, 'bet');
        if (st) st.aggActs++;
      } else if (ev.action === 'call') {
        m.addFilter(board, 'call');
        if (st) st.passActs++;
      } else if (ev.action === 'check') {
        m.addFilter(board, 'check');
      }
    }
  }
}

export { handClass };
