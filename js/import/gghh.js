// GGPoker hand-history parser. Text in → structured hands out (amounts in cents).
import { parseCard } from '../engine/cards.js';

const cents = s => Math.round(parseFloat(s) * 100);

export function parseGG(text) {
  const blocks = text.split(/(?=Poker Hand #)/).map(b => b.trim()).filter(b => b.startsWith('Poker Hand #'));
  const hands = [];
  let skipped = 0;
  for (const block of blocks) {
    try {
      const h = parseHand(block);
      if (h) hands.push(h); else skipped++;
    } catch { skipped++; }
  }
  hands.sort((a, b) => a.ts - b.ts);
  return { hands, skipped };
}

function parseHand(block) {
  const lines = block.split('\n').map(l => l.trim());
  const head = lines[0].match(/^Poker Hand #(\S+): Hold'em No Limit \(\$([\d.]+)\/\$([\d.]+)\) - (.+)$/);
  if (!head) return null;
  const tableLine = lines[1]?.match(/^Table '(.+)' (\d+)-max Seat #(\d+) is the button$/);
  if (!tableLine) return null;

  const hand = {
    id: head[1], sb: cents(head[2]), bb: cents(head[3]),
    ts: Date.parse(head[4].replace(/\//g, '-')) || 0,
    table: tableLine[1], tableSize: +tableLine[2], buttonSeat: +tableLine[3],
    seats: [], posts: [], heroName: null, heroCards: null,
    board: [], actions: [], collected: {}, shows: [],
    ante: 0, anteAll: false,
  };

  let street = 'preflop';
  let m;
  for (const line of lines.slice(2)) {
    if ((m = line.match(/^Seat (\d+): (.+?) \(\$([\d.]+) in chips\)/))) {
      hand.seats.push({ seat: +m[1], name: m[2], stack: cents(m[3]) });
    } else if ((m = line.match(/^(.+?): posts small blind \$([\d.]+)/))) {
      hand.posts.push({ name: m[1], kind: 'sb', amount: cents(m[2]) });
    } else if ((m = line.match(/^(.+?): posts big blind \$([\d.]+)/))) {
      hand.posts.push({ name: m[1], kind: 'bb', amount: cents(m[2]) });
    } else if ((m = line.match(/^(.+?): posts (?:the )?ante \$([\d.]+)/))) {
      hand.ante = cents(m[2]); hand.anteAll = true;
    } else if ((m = line.match(/^Dealt to (.+?) \[(\w\w) (\w\w)\]/))) {
      hand.heroName = m[1];
      hand.heroCards = [parseCard(m[2]), parseCard(m[3])];
    } else if (line.startsWith('*** FLOP ***')) {
      street = 'flop';
      const c = line.match(/\[(\w\w) (\w\w) (\w\w)\]/);
      hand.board = [parseCard(c[1]), parseCard(c[2]), parseCard(c[3])];
    } else if (line.startsWith('*** TURN ***') || line.startsWith('*** RIVER ***')) {
      street = line.startsWith('*** TURN') ? 'turn' : 'river';
      const c = line.match(/\]\s*\[(\w\w)\]/);
      if (c) hand.board.push(parseCard(c[1]));
    } else if (line.startsWith('*** SHOWDOWN ***') || line.startsWith('*** SUMMARY ***')) {
      street = 'done';
    } else if ((m = line.match(/^(.+?): (folds|checks)( and is all-in)?$/))) {
      if (street !== 'done') hand.actions.push({ name: m[1], type: m[2] === 'folds' ? 'fold' : 'check', street });
    } else if ((m = line.match(/^(.+?): calls \$([\d.]+)( and is all-in)?$/))) {
      if (street !== 'done') hand.actions.push({ name: m[1], type: 'call', amount: cents(m[2]), allIn: !!m[3], street });
    } else if ((m = line.match(/^(.+?): bets \$([\d.]+)( and is all-in)?$/))) {
      if (street !== 'done') hand.actions.push({ name: m[1], type: 'bet', to: cents(m[2]), allIn: !!m[3], street });
    } else if ((m = line.match(/^(.+?): raises \$[\d.]+ to \$([\d.]+)( and is all-in)?$/))) {
      if (street !== 'done') hand.actions.push({ name: m[1], type: 'raise', to: cents(m[2]), allIn: !!m[3], street });
    } else if ((m = line.match(/^(.+?) collected \$([\d.]+) from pot/))) {
      hand.collected[m[1]] = (hand.collected[m[1]] || 0) + cents(m[2]);
    } else if ((m = line.match(/^(.+?): shows \[(\w\w) (\w\w)\]/))) {
      hand.shows.push({ name: m[1], cards: [parseCard(m[2]), parseCard(m[3])] });
    }
    // everything else (uncalled-bet returns, summary seats, jackpot lines) is ignorable
  }
  if (!hand.seats.length || !hand.posts.some(p => p.kind === 'bb')) return null;
  return hand;
}
