// Shared reading of the current hand context (used by both coach and bots).

// Summarize the preflop action so far from the event log.
export function preflopContext(table) {
  const ctx = {
    raises: 0, openerSeat: -1, openerPos: null, openTo: 0,
    lastRaiserSeat: -1, lastRaiseTo: 0, lastRaiseAllIn: false,
    limperSeats: [], callersSinceRaise: 0,
  };
  for (const ev of table.events) {
    if (ev.t !== 'action' || ev.street !== 'preflop') continue;
    if (ev.action === 'raise' || ev.action === 'bet') {
      ctx.raises++;
      if (ctx.raises === 1) {
        ctx.openerSeat = ev.seat; ctx.openerPos = ev.pos; ctx.openTo = ev.to;
      }
      ctx.lastRaiserSeat = ev.seat; ctx.lastRaiseTo = ev.to;
      ctx.lastRaiseAllIn = !!ev.allIn;
      ctx.callersSinceRaise = 0;
    } else if (ev.action === 'call') {
      if (ctx.raises === 0) ctx.limperSeats.push(ev.seat);
      else ctx.callersSinceRaise++;
    }
  }
  return ctx;
}

// What is the hero facing right now?
export function facingFor(table, seat) {
  const p = table.players[seat];
  const ctx = preflopContext(table);
  const toCall = table.toCall(p);
  if (table.street !== 'preflop') {
    if (toCall === 0) return { kind: 'checkedTo', ctx };
    const allInCall = toCall >= p.stack;
    return { kind: allInCall ? 'betAllIn' : 'bet', ctx };
  }
  if (ctx.raises === 0) return { kind: ctx.limperSeats.length ? 'limps' : 'unopened', ctx };
  const allInCall = toCall >= p.stack ||
    (ctx.lastRaiseAllIn && table.players[ctx.lastRaiserSeat]?.allIn);
  if (ctx.raises === 1) return { kind: allInCall ? 'shove' : 'open', ctx };
  if (ctx.raises === 2) return { kind: allInCall ? 'shove' : '3bet', ctx };
  return { kind: allInCall ? 'shove' : '4bet', ctx };
}

// Is `seat` last to act (in position) among active contenders postflop?
export function isInPosition(table, seat) {
  const live = table.contenders().filter(p => !p.allIn);
  if (live.length <= 1) return true;
  // postflop order starts left of button; the button-most live seat acts last
  let s = table.nextSeatFrom(table.button, q => live.includes(q));
  let lastSeat = s;
  for (let i = 0; i < live.length - 1; i++) {
    s = table.nextSeatFrom(s, q => live.includes(q));
    lastSeat = s;
  }
  return lastSeat === seat;
}

// Effective stack (in chips) between hero and the biggest live opponent stack.
export function effectiveStack(table, seat) {
  const hero = table.players[seat];
  const opps = table.contenders().filter(p => p.seat !== seat);
  if (!opps.length) return hero.stack + hero.betRound;
  const biggest = Math.max(...opps.map(p => p.stack + p.betRound));
  return Math.min(hero.stack + hero.betRound, biggest);
}
