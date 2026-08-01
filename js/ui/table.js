import { el, cardEl, cardBack, fmtChips } from './components.js';
import { ARCHETYPES } from '../strategy/bots.js';
import { sfx } from './sfx.js';
import { POS_INFO, posName } from './posmap.js';
import { describeEs } from '../engine/evaluator.js';
import { voice } from './voice.js';

// Seat display coordinates: hero pinned bottom-center, others clockwise to hero's left.
function seatPos(i, n) {
  const th = (i / n) * Math.PI * 2;
  return [50 - 45 * Math.sin(th), 48 + 41 * Math.cos(th)];
}
const lerp = (a, b, t) => a + (b - a) * t;

export class TableView {
  // opts: { currency, showBotStyles, revealBots }
  constructor(container, opts = {}) {
    this.opts = opts;
    this.cur = opts.currency ?? '$';
    this.es = !!opts.spanish; // Mérida mode: table talk en español
    this.lastAct = {};
    this.root = el('div.table-zone', {},
      this.oval = el('div.table-oval'),
      this.bar = el('div.action-bar', {}, el('div.bar-note', {}, 'Dealing…')),
      el('div.spacer'),
      this.logPanel = el('div.panel', {},
        el('h3', {}, 'Hand log'),
        this.logEl = el('div.hand-log')),
    );
    container.append(this.root);
    this.pending = null;
  }

  destroy() {
    if (this.pending) { this.pending.reject?.(new Error('view-destroyed')); this.pending = null; }
    voice.stop();
    this.root.remove();
  }

  log(msg) {
    this.logEl.prepend(el('div', {}, msg));
    while (this.logEl.children.length > 120) this.logEl.lastChild.remove();
  }

  banner(text, ms = 1500) {
    this.bannerEl?.remove();
    this.bannerEl = el('div.table-banner', {}, text);
    this.oval.append(this.bannerEl);
    if (ms) setTimeout(() => { this.bannerEl?.remove(); this.bannerEl = null; }, ms);
  }

  playerName(table, seat) { return table.players[seat].name; }

  // consume new events for log + last-action labels; returns them
  consume(table, from) {
    const evs = table.events.slice(from);
    for (const ev of evs) {
      const nm = ev.seat !== undefined ? this.playerName(table, ev.seat) : '';
      const es = this.es;
      switch (ev.t) {
        case 'post': sfx.post(); this.log(es ? `${nm} pone la ciega ${fmtChips(ev.amount, this.cur)}` : `${nm} posts ${fmtChips(ev.amount, this.cur)}`); break;
        case 'ante': this.log(es ? `${nm} pone el ante ${fmtChips(ev.amount, this.cur)}` : `${nm} posts ante ${fmtChips(ev.amount, this.cur)}`); break;
        case 'deal': this.lastAct = {}; sfx.deal(); break;
        case 'street': {
          this.lastAct = {};
          const names = { flop: 'FLOP', turn: 'TURN', river: 'RIVER' };
          sfx.flip(ev.street === 'flop' ? 3 : 1);
          voice.dealer((names[ev.street] || '').toLowerCase());
          this.banner(names[ev.street] || ev.street);
          this.log(`— ${names[ev.street]} —`);
          break;
        }
        case 'action': {
          if (ev.action === 'fold') sfx.fold();
          else if (ev.action === 'check') sfx.check();
          else if (ev.allIn) sfx.allIn();
          else if (ev.action === 'call') sfx.chips(2);
          else if (ev.action === 'bet') sfx.chips(3);
          else if (ev.action === 'raise') sfx.chips(4);
          voice.action(ev.seat, ev.allIn ? 'allin' : ev.action,
            ev.action === 'call' ? ev.amount : ev.to, es);
          let txt;
          if (ev.action === 'call') txt = es ? `paga ${fmtChips(ev.amount, this.cur)}` : `calls ${fmtChips(ev.amount, this.cur)}`;
          else if (ev.action === 'bet') txt = es ? `apuesta ${fmtChips(ev.to, this.cur)}` : `bets ${fmtChips(ev.to, this.cur)}`;
          else if (ev.action === 'raise') txt = es ? `sube a ${fmtChips(ev.to, this.cur)}` : `raises to ${fmtChips(ev.to, this.cur)}`;
          else if (ev.action === 'check') txt = es ? 'pasa' : 'checks';
          else txt = es ? 'se retira' : 'folds';
          if (ev.allIn) txt += ' — ALL IN';
          this.lastAct[ev.seat] = ev.action === 'fold' ? (es ? 'RETIRA' : 'FOLD')
            : ev.action === 'check' ? (es ? 'PASA' : 'CHECK')
            : ev.action === 'call' ? `${es ? 'PAGA' : 'CALL'} ${fmtChips(ev.amount, this.cur)}`
            : `${ev.action === 'bet' ? (es ? 'APUESTA' : 'BET') : (es ? 'SUBE' : 'RAISE')} ${fmtChips(ev.to, this.cur)}${ev.allIn ? ' 🔺' : ''}`;
          this.log(`${nm} ${txt}`);
          break;
        }
        case 'refund': this.log(es ? `${nm} recupera ${fmtChips(ev.amount, this.cur)} (sin pagar)` : `${nm} gets back ${fmtChips(ev.amount, this.cur)} (uncalled)`); break;
        case 'runout': this.log(es ? 'All-in — se reparte el resto' : 'All in — running it out'); break;
        case 'win':
          if (ev.seat === (this.opts.heroSeat ?? 0)) sfx.winHero(); else sfx.winPot();
          voice.dealer(es ? `gana ${nm}` : `${nm} wins`);
          this.log(es ? `${nm} gana ${fmtChips(ev.amount, this.cur)}` : `${nm} wins ${fmtChips(ev.amount, this.cur)}`);
          break;
        case 'showdown': {
          const heroWon = ev.pots.some(p => p.winners.some(w => w.seat === (this.opts.heroSeat ?? 0)));
          if (heroWon) sfx.winHero(); else sfx.winPot();
          const firstWin = ev.pots[0]?.winners[0];
          if (firstWin !== undefined) {
            const wn = this.playerName(table, firstWin.seat);
            voice.dealer(es ? `gana ${wn}` : `${wn} wins`);
          }
          for (const s of ev.shown) this.log(es
            ? `${this.playerName(table, s.seat)} muestra ${describeEs(s.score)}`
            : `${this.playerName(table, s.seat)} shows ${s.desc}`);
          for (const pot of ev.pots)
            for (const w of pot.winners)
              this.log(`${this.playerName(table, w.seat)} ${es ? 'gana' : 'wins'} ${fmtChips(w.share, this.cur)}`);
          break;
        }
      }
    }
    return evs;
  }

  render(table, { showdown = false, heroSeat = 0 } = {}) {
    this.oval.querySelectorAll('.seat, .seat-bet, .dealer-chip, .table-center').forEach(n => n.remove());
    const players = table.players;
    const n = players.length;
    const actor = table.currentPlayer();

    // center: board + pot
    const board = el('div.board', {}, table.board.map(c => cardEl(c)));
    const potTotal = table.potSize();
    this.oval.append(el('div.table-center', {},
      board,
      el('div.pot-disp.num', {}, potTotal > 0 ? `${this.es ? 'Bote' : 'Pot'}: ${fmtChips(potTotal, this.cur)}` : ' ')));

    const shownSeats = new Map();
    if (showdown && table.results?.showdown) {
      for (const s of table.results.showdown) shownSeats.set(s.seat, s);
    }

    for (const p of players) {
      const disp = (p.seat - heroSeat + n) % n;
      const [x, y] = seatPos(disp, n);
      const isHero = p.seat === heroSeat;
      let cardsEl;
      if (!p.inHand || p.folded) cardsEl = el('div.cards');
      else if (isHero) cardsEl = el('div.cards', {}, p.cards.map(c => cardEl(c, disp === 0 ? '' : 'sm')));
      else if (shownSeats.has(p.seat)) cardsEl = el('div.cards', {}, p.cards.map(c => cardEl(c, 'sm')));
      else cardsEl = el('div.cards', {}, [cardBack('sm'), cardBack('sm')]);

      const archLabel = !isHero && this.opts.showBotStyles && p.archetype
        ? ARCHETYPES[p.archetype].label : '';
      const posLbl = p.inHand ? table.positionLabel(p.seat) : null;
      const seatEl = el(`div.seat${p.folded || !p.inHand ? '.folded' : ''}${actor?.seat === p.seat ? '.acting' : ''}`,
        { style: `left:${x}%; top:${y}%` },
        cardsEl,
        el('div.plate', {},
          posLbl ? el(`div.ppos${isHero ? '.me' : ''}`, {
            title: `${posName(posLbl)}${POS_INFO[posLbl] ? ' — ' + POS_INFO[posLbl][1] : ''}`,
          }, posLbl) : null,
          el('div.pname', {}, p.name + (p.allIn && p.inHand && !p.folded ? ' 🔺' : '')),
          el('div.pstack.num', {}, p.stack > 0 ? fmtChips(p.stack, this.cur) : (p.inHand ? 'ALL IN' : 'BUST')),
          archLabel ? el('div.ptype', {}, archLabel) : null),
        el(`div.last-act${/^(RAISE|BET|SUBE|APUESTA)/.test(this.lastAct[p.seat] || '') ? '.hot' : ''}`,
          {}, this.lastAct[p.seat] || ''),
      );
      this.oval.append(seatEl);

      if (p.betRound > 0) {
        const bx = lerp(x, 50, 0.38), by = lerp(y, 44, 0.38);
        this.oval.append(el('div.seat-bet.num', { style: `left:${bx}%; top:${by}%` },
          fmtChips(p.betRound, this.cur)));
      }
      if (table.button === p.seat) {
        const dx = lerp(x, 50, 0.16) + 5, dy = lerp(y, 44, 0.16) - 3;
        this.oval.append(el('div.dealer-chip', { style: `left:${dx}%; top:${dy}%` }, 'D'));
      }
    }
  }

  setBarNote(text) {
    this.bar.replaceChildren(el('div.bar-note', {}, text));
  }

  // Promise of hero action; UI enforces legality.
  requestHeroAction(table, la) {
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      const done = a => { this.pending = null; this.setBarNote('…'); resolve(a); };
      const hero = table.players[la.seat];
      const bb = table.bb, sb = table.sb;
      const potAfterCall = la.pot + la.toCall;
      let raiseTo = Math.min(la.maxTo, Math.max(la.minTo,
        la.toCall > 0 ? la.toCall + hero.betRound + Math.round(potAfterCall * 0.66)
          : table.street === 'preflop' ? Math.round(bb * 3) : Math.round(la.pot * 0.66)));

      const amtLabel = el('div.size-amt.num');
      const slider = el('input', {
        type: 'range', min: la.minTo, max: la.maxTo, step: sb, value: raiseTo,
        oninput: e => { raiseTo = +e.target.value; sync(); },
      });
      const sync = () => {
        raiseTo = Math.max(la.minTo, Math.min(la.maxTo, raiseTo));
        slider.value = raiseTo;
        amtLabel.textContent = `${fmtChips(raiseTo, this.cur)} (${(raiseTo / bb).toFixed(1)}bb)`;
        raiseBtn.textContent = raiseTo >= la.maxTo ? '🔺 All-in'
          : this.es
            ? (la.toCall > 0 ? `Subo a ${fmtChips(raiseTo, this.cur)}` : `Apuesto ${fmtChips(raiseTo, this.cur)}`)
            : (la.toCall > 0 ? `Raise to ${fmtChips(raiseTo, this.cur)}` : `Bet ${fmtChips(raiseTo, this.cur)}`);
      };
      const preset = (label, f) => el('span.pill.size', {
        onclick: () => {
          raiseTo = la.toCall + hero.betRound + Math.round(potAfterCall * f);
          sync();
        },
      }, label);
      const raiseBtn = el('button.btn.act-raise', { onclick: () => done({ type: 'raise', to: raiseTo }) }, 'Raise');

      const main = el('div.action-main', {},
        el('button.btn.act-fold', { onclick: () => done({ type: 'fold' }) }, this.es ? 'Me retiro' : 'Fold'),
        la.canCheck ? el('button.btn.act-check', { onclick: () => done({ type: 'check' }) }, this.es ? 'Paso' : 'Check') : null,
        la.canCall ? el('button.btn.act-call', { onclick: () => done({ type: 'call' }) },
          `${this.es ? 'Pago' : 'Call'} ${fmtChips(la.toCall, this.cur)}`) : null,
        la.canRaise ? raiseBtn : null,
      );
      const sizeRow = la.canRaise ? el('div.size-row', {},
        preset('⅓ pot', 1 / 3), preset('½ pot', 0.5), preset('⅔ pot', 2 / 3), preset('Pot', 1),
        el('span.pill.size', { onclick: () => { raiseTo = la.maxTo; sync(); } }, 'All-in'),
        slider, amtLabel) : null;

      this.bar.replaceChildren(main, sizeRow || '');
      sync();
    });
  }
}
