// Replay parsed hands through the real engine with the coach grading every hero decision.
import { freshDeck } from '../engine/cards.js';
import { Table } from '../engine/game.js';
import { Coach } from '../strategy/coach.js';
import { makeRecord } from '../strategy/review.js';

// Deck arranged so pops produce: each seat's 2 cards (hero's real ones), then the board.
function riggedDeck(hand, playerCount, heroIdx) {
  const used = new Set([...(hand.heroCards || []), ...hand.board]);
  const filler = freshDeck().filter(c => !used.has(c));
  let f = 0;
  const pops = [];
  for (let i = 0; i < playerCount; i++) {
    if (i === heroIdx && hand.heroCards) pops.push(hand.heroCards[0], hand.heroCards[1]);
    else pops.push(filler[f++], filler[f++]);
  }
  for (const c of hand.board) pops.push(c);
  const rest = filler.slice(f);
  return [...rest, ...pops.slice().reverse()];
}

// Hero's total chips put in, from the history itself (call amounts are incremental,
// raise amounts are street totals, blinds count toward the preflop street).
function heroInvested(hand) {
  const n = hand.heroName;
  let put = 0;
  for (const p of hand.posts) if (p.name === n) put += p.amount;
  if (hand.anteAll) put += hand.ante;
  let committed = hand.posts.find(p => p.name === n && (p.kind === 'sb' || p.kind === 'bb'))?.amount || 0;
  let cur = 'preflop';
  for (const a of hand.actions) {
    if (a.street !== cur) { cur = a.street; committed = 0; }
    if (a.name !== n) continue;
    if (a.type === 'call') { put += a.amount || 0; committed += a.amount || 0; }
    else if (a.type === 'bet' || a.type === 'raise') { put += a.to - committed; committed = a.to; }
  }
  return put;
}

// Replay one hand. Returns { decisions, heroNet, vpip, pfr } or { skip: reason }.
// Pass a persistent seatStats Map per session so the coach builds opponent reads.
export function replayHand(hand, { seatStats } = {}) {
  if (!hand.heroCards) return { skip: 'no hero cards' };
  const heroIdx = hand.seats.findIndex(s => s.name === hand.heroName);
  if (heroIdx < 0) return { skip: 'hero seat missing' };
  const btnIdx = hand.seats.findIndex(s => s.seat === hand.buttonSeat);
  if (btnIdx < 0) return { skip: 'button seat missing' };

  const players = hand.seats.map(s => ({ name: s.name, stack: s.stack, isHero: s.name === hand.heroName }));
  const table = new Table({
    players, sb: hand.sb, bb: hand.bb, ante: hand.ante, anteAll: hand.anteAll,
    button: btnIdx, deck: riggedDeck(hand, players.length, heroIdx),
  });
  const coach = new Coach({ mode: 'cash', seatStats });
  table.startHand();
  if (table.handOver) return { skip: 'hand never started' };

  // sanity: engine blind assignment must match the history
  const sbPost = hand.posts.find(p => p.kind === 'sb');
  const bbPost = hand.posts.find(p => p.kind === 'bb');
  if (sbPost && table.players[table.sbSeat].name !== sbPost.name) return { skip: 'blind mismatch' };
  if (bbPost && table.players[table.bbSeat].name !== bbPost.name) return { skip: 'blind mismatch' };

  coach.startHand(table, heroIdx);
  const decisions = [];
  let vpip = false, pfr = false;

  for (const a of hand.actions) {
    const actor = table.currentPlayer();
    if (!actor || actor.name !== a.name) return { skip: 'action order mismatch', decisions };
    if (table.street !== a.street) return { skip: 'street mismatch', decisions };
    const engineAction =
      a.type === 'fold' ? { type: 'fold' } :
      a.type === 'check' ? { type: 'check' } :
      a.type === 'call' ? { type: 'call' } :
      { type: 'raise', to: a.to };

    if (actor.seat === heroIdx) {
      const advice = coach.advise(table);
      const g = coach.grade(table, advice, engineAction);
      decisions.push({
        handId: hand.id, ts: hand.ts, street: table.street, cls: advice.cls,
        hero: hand.heroCards.slice(), board: table.board.slice(), bb: hand.bb, pos: advice.pos,
        action: a, advice, grade: g.grade, text: g.text, tags: g.tags, evLoss: g.evLoss || 0,
        rec: makeRecord(advice, g, 'import', hand.bb),
      });
      if (table.street === 'preflop' && a.type !== 'fold' && a.type !== 'check') {
        vpip = true;
        if (a.type === 'raise' || a.type === 'bet') pfr = true;
      }
    }
    try { table.act(engineAction); } catch (e) { return { skip: 'illegal action: ' + e.message, decisions }; }
    coach.sync(table);
  }

  const refund = table.events.filter(ev => ev.t === 'refund' && table.players[ev.seat]?.name === hand.heroName)
    .reduce((s, ev) => s + ev.amount, 0);
  const heroNet = (hand.collected[hand.heroName] || 0) - (heroInvested(hand) - refund);

  return { decisions, heroNet, vpip, pfr };
}

// Replay a batch, grouped by table so opponent reads persist within a session.
export function replayAll(hands) {
  const bySession = new Map();
  for (const h of hands) {
    if (!bySession.has(h.table)) bySession.set(h.table, []);
    bySession.get(h.table).push(h);
  }
  const out = {
    decisions: [], records: [], skipped: 0, played: 0, heroNet: 0,
    vpip: 0, pfr: 0, skipReasons: {}, stakes: new Set(),
  };
  for (const [, sess] of bySession) {
    const seatStats = new Map();
    for (const hand of sess.sort((a, b) => a.ts - b.ts)) {
      const r = replayHand(hand, { seatStats });
      if (r.skip && !(r.decisions || []).length) {
        out.skipped++;
        out.skipReasons[r.skip] = (out.skipReasons[r.skip] || 0) + 1;
        continue;
      }
      out.played++;
      out.stakes.add(hand.sb / 100 + '/' + hand.bb / 100);
      if (r.skip) out.skipReasons['partial: ' + r.skip] = (out.skipReasons['partial: ' + r.skip] || 0) + 1;
      out.decisions.push(...r.decisions);
      out.records.push(...r.decisions.map(d => d.rec));
      out.heroNet += r.heroNet || 0;
      if (r.vpip) out.vpip++;
      if (r.pfr) out.pfr++;
    }
  }
  return out;
}
