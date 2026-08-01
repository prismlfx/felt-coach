import { el } from '../ui/components.js';
import { rangeGrid, chartAction } from '../ui/rangegrid.js';
import { positionGlossary } from '../ui/posmap.js';
import { potOddsCalculator } from '../ui/oddscalc.js';
import { RFI, VS_OPEN, VS_3BET, BB_3BET, BB_PLAYABLE, parseRange, expandRange, rangePercent, isoChartFor, ISO_MAP, OVERLIMP_OK } from '../strategy/ranges.js';
import { PUSH } from '../strategy/pushfold.js';
import { topRange } from '../strategy/ranking.js';
import { classCombos } from '../engine/cards.js';
import { equityVsRanges } from '../engine/equity.js';

// Drill mentions inside lesson text: <a data-drill="rfi">Preflop Opens</a>
const SECTIONS = [
  {
    id: 'leak', title: 'Why tight-passive loses', html: `
<p>Your self-diagnosis — <b>fold everything mediocre, give up when you miss</b> — is the most common live leak, and it loses for a precise reason: <b>you only win when you make a hand, but everyone folds enough that making hands doesn't pay for the blinds and the misses.</b> Unpaired hands miss the flop about <b>2 times in 3</b>. If both players miss and only one of them ever bets, the bettor wins the dead money over and over.</p>
<p>The equally important flip side: when you tried to "loosen up" and lost, it's because loosening up by <b>calling more</b> is the one adjustment that makes things worse. Calls have no fold equity — you must make the best hand to win. Sound loosening adds <b>raises, in position, with hands that have playability</b> (suited, connected, blockers), plus <b>continued aggression on good boards</b>.</p>
<div class="callout"><b>The rewiring, in one line:</b> fold slightly less preflop by <i>raising</i> chart hands; after the flop, keep betting when the board favors you or you have a draw — and keep folding when neither is true. Aggression with a plan, never calls with a prayer.</div>
<p>Every coach message in this app is pushing you toward that line. The leak counter on the Stats page tracks the two failure modes separately: <b>tight-fold</b> (old habit) and <b>station-call</b> (bad deviation).</p>` },
  {
    id: 'ranges', title: 'Preflop ranges & position', html: `
<p>Position is the biggest structural edge in hold'em: acting last means betting when checked to, checking behind for free cards, and realizing more of your equity. That's why the opening ranges below widen from ~12% under the gun to ~45% on the button. Play the charts and two things happen: you stop being the readable rock, and every hand you do play arrives with initiative.</p>
<p><b>Why suitedness and connectedness matter:</b> A5s makes flushes, wheel straights and bluffable draws; A5o makes a weak pair. The 3% raw equity gap between them understates a much larger <i>realized</i> equity gap. This is why charts look "weird" — Q9s opens on the button while A2o often doesn't.</p>
<p><b>Live sizing:</b> online baseline is 2.5bb; live games play bigger — open <b>3bb, add 1bb per limper</b>. At limpy Mérida tables, iso-raise limpers relentlessly with your strong hands: build pots in position against players who limp weak ranges and pay off.</p>
<p><b>Never open-limp.</b> Limping caps your range, invites multiway pots where your big pairs shrink, and announces weakness. Over-limping behind others is fine only with small pairs, suited aces and suited connectors — hands hunting a big flop multiway.</p>
<p>First, the map — every seat has a name, always measured from the dealer button:</p>`,
    embed: rangesEmbed },
  {
    id: 'potodds', title: 'Pot odds, outs & equity', html: `
<p>Every call is a price check. The formula:</p>
<div class="formula">required equity = call / (pot + bet + call)</div>
<p>Facing a ⅓-pot bet you need 20%; half-pot 25%; ⅔-pot ~28.6%; full pot 33%. Memorize those four anchors — smaller bet, cheaper price, which is why small bets are nearly impossible to fold against with any piece or draw.</p>
<p><b>Counting outs:</b> flush draw 9, open-ender 8, gutshot 4, two overcards ~6 (discount if the board is scary). <b>Rule of 2 and 4:</b> each out ≈ 2% per card to come. One card: outs × 2. Seeing BOTH cards (only true when you're all-in on the flop): outs × 4. The classic error is using ×4 on the flop when a turn bet is coming — you usually only buy one card at a time.</p>
<p><b>Implied odds</b> rescue near-miss calls when stacks are deep and your draw is hidden (sets, gutshots, non-obvious straights). Obvious draws (third flush card) get paid less — <i>reverse</i> implied odds. Rough rule: with 20x the call behind and a hidden draw, you can call ~5% short of the raw price.</p>
<div class="callout">A draw with the right price is not a "mediocre hand" — it's an investment at a discount. Folding it is the leak. Build the reflex in <a data-drill="potodds">Pot Odds & Outs</a>.</div>
<p>Play with the numbers until the anchors stick:</p>`,
    embed: () => el('div', {}, el('h3', {}, '🧮 Pot odds calculator'), el('div.spacer'), potOddsCalculator()) },
  {
    id: 'rangeequity', title: 'Equity vs a range (the beat list)', html: `
<p>Every equity number the coach shows you answers one question: <b>how often do I win this pot?</b> Not "how often do I improve." Those are different, and confusing them is the single most common way good players misread a spot.</p>
<div class="formula">equity  =  (how often you're already ahead)  +  (how often you get there)</div>
<p>Outs only measure the second half. Whenever a coach number looks bigger than your outs can explain, the missing piece is almost always: <b>you already beat a big chunk of what they can have.</b></p>
<h3>The beat list — the whole skill in one question</h3>
<p>When chips come at you, ask: <b>"what else does he do this with?"</b> Name the hands that beat you, then name the hands you beat. If you can't name three you beat, fold. If the list of hands you beat is long, you have real equity even holding nothing.</p>
<div class="callout"><b>Worked example.</b> You hold K♦T♦ on <b>2♦ 6♠ 8♥</b> facing a cutoff c-bet. King-high, no pair, no draw. Feels like a fold. But run the beat list: about a quarter of his range has a pair, another quarter is A-high, and <b>nearly half is Q/J/T-high that missed this board completely</b>. Against that half you're a 60%+ favorite <i>without improving a thing</i>. That's how a "nothing" hand carries ~33% equity — enough to call at a 27% price.</div>
<h3>Why low, disconnected boards are float heaven</h3>
<p>A preflop raiser's range is stuffed with big cards. Boards like 2-6-8, 7-4-2, 9-5-3 contain none of them, so his c-bet is mostly air — and your two overcards are literally ahead of it. That's the <b>float</b>: call once with the best "nothing" hand and take the pot when he gives up on the turn.</p>
<p>Flip it around and the same math explains why <b>A-high and K-high boards are terrible to float</b>: those boards hit his range hard, his betting range is full of real pairs, and your overcards are gone.</p>
<h3>The three buckets</h3>
<p>Any range facing you splits three ways. Learn to eyeball the split:</p>
<ul>
<li><b>Better than you</b> — you need outs against these</li>
<li><b>Worse made hands and air</b> — you win at showdown, no help needed</li>
<li><b>Draws</b> — behind now, live later; these are why you size up when you're ahead</li>
</ul>
<p>Bluff-catchers live where bucket one is big and bucket two is small: mid-range equity (25–40%) almost always means "bluff-catcher," and then the decision turns on price and how often this specific player bluffs.</p>
<div class="callout"><b>The adjustment that matters live:</b> the air bucket is only as big as the player. A loose-aggressive opponent c-bets everything — his air bucket is huge and floating is great. A rock who never bluffs has almost no air bucket, so the same hand is a fold. Same cards, same board, opposite answer.</div>
<p>Train the read in <a data-drill="aheadbehind">Ahead or Behind?</a>, then apply it in the <a data-drill="postflop">Postflop Gym</a>. The coach now shows this breakdown on every postflop decision — "you beat about X% of their range and lose to Y%".</p>` },
  {
    id: 'cbet', title: 'C-betting & board texture', html: `
<p>When you raise preflop and the flop comes down, ask one question: <b>whose range does this board smash?</b></p>
<ul>
<li><b>Your boards</b> (A-high, K-high, dry: A72r, K83r): the caller missed most of the time and can't fight back. Bet small (~⅓ pot) with almost everything — the price makes even your air profitable, because they fold two-thirds of their range.</li>
<li><b>Their boards</b> (middly, connected: 876tt, T98): a caller's range is full of pairs and draws here. Check most of your misses; bet your strong hands and good draws bigger (⅔–¾ pot).</li>
<li><b>Multiway:</b> someone usually has a piece — c-bet bluffs shrink drastically. Value bets stay.</li>
</ul>
<p><b>SPR</b> (stack-to-pot ratio) sets commitment: below ~2, top pair is happy to get it all-in; above ~6, one pair is a pot-control hand. Plan streets from the SPR, not from hope.</p>
<p>The <a data-drill="postflop">Postflop Gym</a> drill generates exactly these decisions and grades them with live equity.</p>` },
  {
    id: 'semibluff', title: 'Semi-bluffing: the fit-or-fold cure', html: `
<p>A semi-bluff is a bet with a hand that isn't best <i>yet</i> — flush draws, straight draws, overcards with backdoors. It's the strongest weapon in poker because it wins two ways:</p>
<div class="formula">EV = P(they fold) × pot  +  P(called) × (equity × new pot − cost)</div>
<p>Example: 6bb pot, you bet 4bb with a 9-out flush draw (~35% with two to come, ~19% one card). If they fold just a third of the time, the fold equity alone nearly pays for the bet — your 35% covers the rest with profit. The same hand played check-fold surrenders 100% of that.</p>
<ul>
<li><b>Bet/raise:</b> combo draws (FD+gutshot or better), open-enders and flush draws when you were the raiser or have position.</li>
<li><b>Call:</b> weaker draws with the right price (see pot odds).</li>
<li><b>Fold:</b> bad gutshots facing big bets. Discipline still applies.</li>
</ul>
<div class="callout">When you "play around with a mediocre hand," do it as the bettor holding equity — not as the caller holding hope. That single change converts your experiments from losing to winning. Rep it in the <a data-drill="postflop">Postflop Gym</a>.</div>` },
  {
    id: 'value', title: 'Value betting: where live money comes from', html: `
<p>At soft live tables, your profit engine is not bluffing — it's <b>betting good hands and getting called by worse</b>. Loose-passive players exist to pay off value bets; every check with top pair against them is a tip you didn't have to leave.</p>
<ul>
<li><b>Bet again.</b> Top pair good kicker usually wants two, often three streets against a station.</li>
<li><b>Bet thinner than feels comfortable.</b> Second pair on the river vs a station who checked? Small value bet. They call with worse constantly.</li>
<li><b>Size up on wet boards</b> (⅔–¾ pot) so draws pay wrong prices; small (⅓) on dry boards where their range is weak.</li>
<li><b>Don't slowplay.</b> Slowplaying is for nut hands vs aggressive players who'll bluff. Against callers it just shrinks the pot you win.</li>
</ul>
<p>The coach tags every missed value bet — watch that counter on the Stats page shrink as this becomes instinct.</p>` },
  {
    id: 'bluff', title: 'Bluffing discipline in live games', html: `
<p>Bluffing works when the target can fold. Live low-stakes pools <b>under-fold</b>, so your default is: <b>bluff less than theory says</b>, and pick spots:</p>
<ul>
<li><b>Semi-bluffs over pure bluffs</b> — equity backup pays for the times they don't fold.</li>
<li><b>Bluff players, not tables:</b> the reg who can lay down top pair, the nit who only continues with monsters. Never the station.</li>
<li><b>Tell a story:</b> your line has to represent something. Raiser on A72, barrel — credible. Random river bomb after passive calls — not.</li>
<li><b>Blockers matter:</b> holding the ace of the flush suit when the flush hits is the classic profitable bluff trigger.</li>
</ul>
<p>And the mirror rule: since <i>they</i> under-bluff, <b>big river raises from passive live players are almost never bluffs</b>. Folding one pair there isn't weak, it's printing.</p>` },
  {
    id: 'tourney', title: 'Tournaments: stack depth & push/fold', html: `
<p>Tournament poker is cash poker with a shrinking ruler. Your stack in <b>big blinds</b> dictates strategy:</p>
<ul>
<li><b>40bb+:</b> play your normal game, slightly tighter on speculative calls.</li>
<li><b>20–40bb:</b> 3-bets commit big fractions — flat less, re-shove more. Stop set-mining bad prices.</li>
<li><b>≤14bb:</b> <b>push/fold territory.</b> Open-raising then folding torches your stack; all-in first weaponizes fold equity. The charts below are Nash-approximate — unexploitable jams.</li>
</ul>
<p><b>Antes change everything:</b> they add ~40% more dead money per pot, widening profitable jams substantially (treat your stack as ~20% shorter when antes are on).</p>
<p><b>Calling all-ins is tighter than jamming</b> — the jammer has fold equity, the caller has none. Classic trap: calling 12bb with A9o "because they could be bluffing."</p>
<p>The jam charts by stack and seat (memorize in the <a data-drill="pushfold">Push/Fold</a> drill):</p>`,
    embed: pushBrowser },
  {
    id: 'icm', title: 'ICM: why tournament chips lie', html: `
<p>In cash, a peso is a peso. In tournaments, <b>chips convert to money non-linearly</b>: doubling your stack less than doubles your prize equity, because you can't cash the pieces. The Malmuth–Harville model (ICM) — which this app computes live — turns stacks into money equity.</p>
<p>Consequence: <b>chips you lose are worth more than chips you win</b>, so calls that flip need extra equity. The effect peaks at the <b>bubble</b> (4 left, 3 paid in our SNG):</p>
<ul>
<li>Big stack: raise relentlessly — nobody can fight back without risking their tournament life.</li>
<li>Medium stack: the squeeze — fold marginal spots, especially vs shorter stacks with a shorter stack still alive.</li>
<li>Short stack: pick a hand and jam before the blinds decide for you. Being blinded to death is worse than losing a race.</li>
</ul>
<div class="callout">In an all-in near the bubble, the coach shows two numbers: the chip-odds price and the ICM price. The gap between them is real money — respect it.</div>` },
  {
    id: 'live', title: 'Live craft: reads, selection, bankroll', html: `
<p><b>Table selection beats skill.</b> The seat with three limpers per hand is worth more than any move you'll ever learn. In a Mérida room, look for: multiway limped pots, players drinking/gambling for fun, big average pot. Avoid tables of quiet regs. Change tables without shame.</p>
<p><b>Profiling in 30 minutes:</b> who limps (station), who never plays a hand (rock — steal their blinds, fold to their raises), who raises constantly (LAG — call down lighter). Turn off "show opponent styles" in Settings and practice tagging the bots yourself.</p>
<p><b>Physical game basics:</b> act with the same tempo and motion always; decide before it's your turn. Most live tells are <b>bet-sizing tells</b> anyway — sudden big = usually strong, suspiciously small = usually weak or a curiosity bet.</p>
<p><b>Bankroll:</b> cash: 20–30 buy-ins for your stake (playing 20/40 MXN with 100bb buy-ins ≈ 80–120k MXN roll to be honestly safe; less is fine if you can reload from income). Tournaments: 50–100 buy-ins — variance is brutal even for great players. Move down without ego when the roll says so. Never play with money that changes your decisions — scared money plays tight-passive, and you know where that leads.</p>
<p><b>Quitting rules:</b> quit when tired, tilted, or the game got tough — never "when I get back to even". The table doesn't know you're stuck.</p>
<h3>Mexican room specifics</h3>
<p><b>Equal blinds (25/25 MXN):</b> the standard entry stake. Both blinds post the same, so the SB sees a free flop when nobody raises — <i>never fold the SB unraised, and attack blind-vs-blind with your normal SB opening range</i>. Facing a raise, your full blind gives you near-BB odds: defend much wider than a normal SB (the coach handles this automatically at 25/25). With 2bb of dead money preflop, standard opens go up a notch: ~4bb, plus one per limper.</p>
<p><b>Uncapped / deep tables:</b> many low-stakes MX games allow huge buy-ins — expect 200–400bb stacks. Deep-stack rules: <b>one pair never plays a huge pot</b> (stack-offs at 300bb want two pair+, sets, and nut draws); implied-odds hands (small pairs, suited connectors, suited aces) go UP in value; position matters even more; and you <i>never need to cover the bully</i> — you always play effective stacks, so buying 100–150bb keeps you in trained territory while the deep stacks fight each other. Practice at the "Uncapped" table depth in the Cash Game setup.</p>
<p><b>Check the cash-out terms:</b> some Mexican rooms take a % of your winnings at the cage (documented at 4.5% in CDMX) on top of rake. Ask before you play — it changes what "beating the game" requires.</p>
<p><b>Table Spanish</b> (turn on "Spanish table talk" in Settings to train it): <b>paso</b> = check (careful — not fold!) · <b>pago / igualo</b> = call · <b>apuesto</b> = bet · <b>subo</b> = raise · <b>me retiro</b> = fold · <b>bote</b> = pot · <b>ciegas</b> = blinds · <b>ficha</b> = chip · <b>par / doble par / tercia</b> = pair / two pair / trips · <b>escalera</b> = straight · <b>color</b> = flush · <b>full</b> = boat · <b>póker</b> = quads · <b>proyecto</b> = draw (proyecto de color = flush draw). English verbs and a table tap work everywhere — the win is understanding what's said around you.</p>` },
];

// ---- embeddable chart browsers (used inline in lessons and in the Chart browser tab) ----

function rangesEmbed() {
  return el('div', {},
    positionGlossary(),
    el('div.spacer'),
    el('div.callout', {
      html: '<b>Reading hand shorthand:</b> <b>s</b> = suited (both cards the same suit — AKs is A♠K♠, A♥K♥…), ' +
        '<b>o</b> = offsuit (different suits), pairs have no letter (AA, 77). Suited versions are much more ' +
        'playable: 4 combos each vs 12 offsuit, and they make flushes and better draws.',
    }),
    el('div.spacer'),
    el('h3', {}, 'The opening charts, seat by seat'),
    el('p.muted.small', {
      html: 'Drill them until automatic in <a data-drill="rfi">Preflop Opens</a> and <a data-drill="vsraise">Facing a Raise</a>.',
    }),
    el('div.spacer'),
    rfiBrowser());
}

function tabRow(items, initial, onPick) {
  const row = el('div.row');
  let current = initial;
  const draw = () => row.querySelectorAll('button').forEach(b =>
    b.classList.toggle('primary', b.dataset.v === String(current)));
  for (const [v, label] of items) {
    row.append(el('button.btn.small', {
      'data-v': String(v),
      onclick: () => { current = v; draw(); onPick(v); },
    }, label));
  }
  draw();
  return row;
}

// fixedSize (6|9) locks the table size (Chart browser's master toggle); null shows a local toggle.
function rfiBrowser(fixedSize = null) {
  const gridWrap = el('div');
  const posTabsWrap = el('div');
  let size = fixedSize ?? 9, pos = 'BTN';
  const seatsFor = n => n === 6 ? ['LJ', 'HJ', 'CO', 'BTN', 'SB'] : Object.keys(RFI);

  const draw = () => gridWrap.replaceChildren(
    el('p.muted.small', {},
      `Opening range from ${pos} (${size}-max, 100bb). Red = raise, split = raise-or-fold mix, everything else folds.`,
      size === 6 ? ' At 6-max the early seats simply don\'t exist — the first to act is the LJ (many rooms call this seat "UTG" at short tables; same seat, same ~21% chart).' : ''),
    rangeGrid(chartAction({ raise: RFI[pos].open, mix: RFI[pos].mix })));
  const rebuildPosTabs = () => {
    if (!seatsFor(size).includes(pos)) pos = 'LJ';
    posTabsWrap.replaceChildren(tabRow(seatsFor(size).map(p => [p, p]), pos, v => { pos = v; draw(); }));
  };
  const sizeTabs = fixedSize ? null : tabRow([[9, '9-max (full ring)'], [6, '6-max']], size, v => {
    size = v;
    rebuildPosTabs();
    draw();
  });
  rebuildPosTabs();
  draw();
  return el('div', {}, sizeTabs, sizeTabs ? el('div.spacer') : null, posTabsWrap, el('div.spacer'), gridWrap);
}

// Facing a raise: in position behind the opener, SB vs a steal, and defending your own open.
const SB_FLAT_CHART = parseRange('JJ-66, AQs, AJs, ATs, KQs, KJs, QJs, JTs');

function facingBrowser(size = 9) {
  const gridWrap = el('div');
  let mode = 'ip', bucket = size === 6 ? 'MP' : 'EP', openPos = 'LP', sbBucket = 'BTN';

  const draw = () => {
    bucketRow.style.display = mode === 'ip' ? '' : 'none';
    open3Row.style.display = mode === 'vs3' ? '' : 'none';
    sbBucketRow.style.display = mode === 'sb' ? '' : 'none';
    if (mode === 'ip') {
      const vo = VS_OPEN[bucket];
      const openerTxt = { EP: 'an UTG–MP', MP: 'an LJ/HJ', CO: 'a CO' }[bucket];
      gridWrap.replaceChildren(
        el('p.muted.small', {},
          `${openerTxt} player opens, it folds to you in position (HJ/CO/BTN), 100bb deep. ` +
          '3-bet the value, mix in the bluff hands (blockers + playability), flat the playable middle. ' +
          'The later they open, the wider their range — and the wider you fight back. ' +
          '(Why "3-bet"? Bets are counted: the blind is the 1st, the open is the 2nd, so your re-raise is the 3rd. Size it ~3× their open in position, ~4× from the blinds.)'),
        rangeGrid(cls => vo.v3.has(cls) ? '3bet'
          : vo.b3.has(cls) ? '3bmix'
          : vo.call.has(cls) ? 'call'
          : vo.mix.has(cls) ? 'cmix' : 'fold', null,
          [['#8a3a8a', '3-bet for value'], ['linear-gradient(135deg,#8a3a8a 50%,#6d6127 50%)', '3-bet bluff (or fold)'],
           ['#2c6e46', 'Call'], ['linear-gradient(135deg,#2c6e46 50%,#6d6127 50%)', 'Borderline call'],
           ['#23262a', 'Fold']]));
    } else if (mode === 'sb') {
      const vo = VS_OPEN[sbBucket];
      const early = sbBucket === 'EP' || sbBucket === 'MP';
      gridWrap.replaceChildren(
        el('p.muted.small', {},
          'You\'re in the SB facing an open. The rule is the same vs every seat — default to 3-bet-or-fold, because ' +
          'flatting out of position invites the BB along and caps your range — but the ranges move a lot with the opener: ' +
          (early
            ? 'vs an early open their range is strong, so your 3-bets shrink to premiums and the split-green flats should be used sparingly.'
            : 'vs a late steal their range is wide — fight back with more value 3-bets and the bluff hands.')),
        rangeGrid(cls => vo.v3.has(cls) ? '3bet'
          : vo.b3.has(cls) ? '3bmix'
          : SB_FLAT_CHART.has(cls) ? 'cmix' : 'fold', null,
          [['#8a3a8a', '3-bet for value'], ['linear-gradient(135deg,#8a3a8a 50%,#6d6127 50%)', '3-bet bluff (or fold)'],
           ['linear-gradient(135deg,#2c6e46 50%,#6d6127 50%)', 'Flat OK — 3-bet simpler'], ['#23262a', 'Fold']]));
    } else {
      const v3 = VS_3BET[openPos];
      gridWrap.replaceChildren(
        el('p.muted.small', {},
          `You opened from ${openPos === 'EP' ? 'early position' : 'late position'} and someone 3-bet you. ` +
          'Opening a hand doesn\'t marry you to it: 4-bet the top, call the hands that flop well, ' +
          'and fold the rest without regret — good opens still fold to real strength. ' +
          '(A "4-bet" is simply the 4th bet in the sequence — your re-raise over their 3-bet. ' +
          'Size it ~2.2–2.5× their 3-bet total, adding about one more 3-bet if someone cold-called along the way.)'),
        rangeGrid(cls => v3.v4.has(cls) ? '3bet'
          : v3.b4.has(cls) ? '3bmix'
          : v3.call.has(cls) ? 'call'
          : v3.mix.has(cls) ? 'cmix' : 'fold', null,
          [['#8a3a8a', '4-bet for value'], ['linear-gradient(135deg,#8a3a8a 50%,#6d6127 50%)', '4-bet bluff (or fold)'],
           ['#2c6e46', 'Call'], ['linear-gradient(135deg,#2c6e46 50%,#6d6127 50%)', 'Borderline call'],
           ['#23262a', 'Fold']]));
    }
  };
  const modeRow = tabRow([['ip', 'You\'re behind the opener'], ['sb', 'SB facing a raise'], ['vs3', 'You opened — facing a 3-bet']],
    mode, v => { mode = v; draw(); });
  const earlyTabs = size === 6 ? [] : [['EP', 'vs UTG–MP open']];
  const bucketRow = tabRow([...earlyTabs, ['MP', 'vs LJ/HJ open'], ['CO', 'vs CO open']],
    bucket, v => { bucket = v; draw(); });
  const sbBucketRow = tabRow([...earlyTabs, ['MP', 'vs LJ/HJ open'], ['CO', 'vs CO open'], ['BTN', 'vs BTN steal']],
    sbBucket, v => { sbBucket = v; draw(); });
  const open3Row = tabRow([['EP', 'after your early open'], ['LP', 'after your late open']],
    openPos, v => { openPos = v; draw(); });
  draw();
  return el('div', {}, modeRow, el('div.spacer'), bucketRow, sbBucketRow, open3Row, el('div.spacer'), gridWrap);
}

// Iso-raising limpers: tighter than your opening chart, and bigger.
function isoBrowser(size = 9) {
  const gridWrap = el('div');
  const seats = size === 6 ? ['LJ', 'HJ', 'CO', 'BTN', 'SB'] : Object.keys(RFI);
  let pos = 'BTN';
  const draw = () => {
    const iso = isoChartFor(pos);
    gridWrap.replaceChildren(
      el('p.muted.small', {},
        `Iso-raise range from ${pos} with limpers already in (uses the ${ISO_MAP[pos] || pos} chart — one seat tighter than your ${pos} opening range, ` +
        `top ${Math.round(rangePercent(iso.open) * 100)}% vs ${Math.round(rangePercent(RFI[pos].open) * 100)}% first-in). ` +
        'Size it big: ~4bb + 1bb per limper. Green = over-limp behind instead (hands hunting a big multiway flop).'),
      rangeGrid(cls => iso.open.has(cls) ? 'raise'
        : iso.mix.has(cls) ? 'mix'
        : OVERLIMP_OK.has(cls) ? 'call' : 'fold', null,
        [['#a8433a', 'Iso-raise big'], ['linear-gradient(135deg,#a8433a 50%,#6d6127 50%)', 'Either'],
         ['#2c6e46', 'Over-limp OK'], ['#23262a', 'Fold']]));
  };
  const tabs = tabRow(seats.map(p => [p, p]), pos, v => { pos = v; draw(); });
  draw();
  return el('div', {},
    el('p.muted.small', {},
      'Why tighter than opening? A limper has announced they want to play, and at loose tables they CALL. ' +
      'The fold equity that makes thin opens profitable disappears, so you need hands that flop well — not hands that need folds. ' +
      'Weak offsuit aces are the classic trap: you iso A5o, a station calls, and you flop top pair with no kicker.'),
    el('div.spacer'), tabs, el('div.spacer'), gridWrap);
}

// Multi-raise pots & all-ins: the escalation ladder + an all-in call calculator.
const JAM_PRESETS = [
  ['Deep 4-bet all-in — QQ+, AK (tightest)', parseRange('QQ+, AKs, AKo')],
  ['3-bet jam — TT+, AQ+', parseRange('TT+, AQs+, AQo+')],
  ['Aggro re-jam — 99+, AQ+, A5s', parseRange('99+, AQs+, AQo+, A5s, A4s')],
  ['Short stack ~10bb jam, early seat', PUSH[10].EP],
  ['Short stack ~10bb jam, button', PUSH[10].BTN],
  ['Wide / tilted jam — top 12%', topRange(0.12)],
];

function classEquityVsRange(cls, rangeSet) {
  const combos = classCombos(cls);
  let sum = 0, n = 0;
  for (const combo of combos) {
    const ex = expandRange(rangeSet, combo);
    if (!ex.combos.length) continue;
    sum += equityVsRanges(combo, [], [ex], 700).equity;
    n++;
  }
  return n ? sum / n : 0.5;
}

function warBrowser() {
  const pctT = x => (x * 100).toFixed(0) + '%';
  // ---- all-in call calculator ----
  const state = { cls: '88', preset: 0, pot: 42, call: 22, behind: 1 };
  const out = el('div');
  const handInput = el('input', {
    type: 'text', value: state.cls, style: 'width:70px',
    oninput: e => { state.cls = e.target.value.trim(); draw(); },
  });
  const handChip = c => el('span.pill.size', {
    onclick: () => { state.cls = c; handInput.value = c; draw(); },
  }, c);
  const presetSel = el('select', { onchange: e => { state.preset = +e.target.value; draw(); } },
    JAM_PRESETS.map(([label], i) => {
      const o = el('option', { value: i }, label);
      if (i === state.preset) o.selected = true;
      return o;
    }));
  const num = (key, label, min, max) => el('label.opt', {}, `${label} `,
    el('input', {
      type: 'number', value: state[key], min, max, style: 'width:76px',
      oninput: e => { state[key] = Math.max(min, Math.min(max, +e.target.value || 0)); draw(); },
    }));
  const behindSel = el('select', { onchange: e => { state.behind = +e.target.value; draw(); } },
    [0, 1, 2, 3].map(n => {
      const o = el('option', { value: n }, `${n} player${n === 1 ? '' : 's'} still behind`);
      if (n === state.behind) o.selected = true;
      return o;
    }));

  function draw() {
    let cls;
    try {
      const set = parseRange(state.cls);
      cls = [...set][0];
      if (!cls || set.size !== 1) throw new Error();
    } catch {
      out.replaceChildren(el('p.muted.small', {}, 'Type one hand: 88, AQs, AKo…'));
      return;
    }
    const [label, range] = JAM_PRESETS[state.preset];
    const eq = classEquityVsRange(cls, range);
    const price = state.call / (state.pot + state.call);
    const tax = 0.015 * state.behind;
    const required = price + tax;
    const margin = eq - required;
    const verdict = margin > 0.02 ? ['CALL — the math is there', 'ok']
      : margin < -0.02 ? ['FOLD — you\'re paying too much for too little', 'bad']
      : ['KNIFE-EDGE — lean fold with players behind, call heads-up', 'meh'];
    out.replaceChildren(
      el('div.formula', { html:
        `<b>1 · Their range:</b> ${label} (top ${pctT(rangePercent(range))} of hands)<br>` +
        `<b>2 · Your equity:</b> ${cls} vs that range ≈ <b>${pctT(eq)}</b> (Monte Carlo)` }),
      el('div.formula', { html:
        `<b>3 · The price:</b> call ${state.call} to win ${state.pot} + ${state.call} → ` +
        `${state.call} ÷ ${state.pot + state.call} = <b>${pctT(price)}</b>` +
        (state.behind ? ` &nbsp;+ ${pctT(tax)} caution tax for ${state.behind} player${state.behind === 1 ? '' : 's'} still behind = <b>${pctT(required)}</b>` : '') }),
      el(`div.drill-feedback.${verdict[1]}`, {},
        el('b', {}, verdict[0]),
        ` — ${pctT(eq)} equity vs ${pctT(required)} needed.`,
        el('div.small.muted', { style: 'margin-top:4px' },
          'The chips you put in earlier are dead money — they live in the pot (making the price better), never in "I\'m committed."')));
  }
  draw();

  return el('div', {},
    el('p.muted.small', {},
      'Every extra raise squeezes ranges toward the top: an open is ~15–45% of hands, a 3-bet ~4–10%, ' +
      'a 4-bet ~2.5–4%, and a deep all-in over a 3-bet is essentially the range below. ' +
      'Two rules for multi-raise pots: small and mid pairs are one-raise hands (they call once to hunt a set — no implied odds exist in an all-in), ' +
      'and continuing is pure math: your equity vs their range vs the price. Compute it:'),
    el('div.spacer'),
    el('div.row', { style: 'align-items:center' },
      el('label.opt', {}, 'Your hand ', handInput),
      ...['22', '55', '88', 'TT', 'JJ', 'QQ', 'AQs', 'AKo'].map(handChip)),
    el('label.opt', {}, 'Their jam looks like ', presetSel),
    el('div.row', { style: 'align-items:center' },
      num('pot', 'Pot incl. the all-in (bb)', 1, 2000),
      num('call', 'Your call (bb)', 1, 2000),
      el('label.opt', {}, behindSel)),
    el('div.spacer'),
    out,
    el('div.spacer'),
    el('h3', {}, 'What a deep all-in represents'),
    el('p.muted.small', {}, 'The classic 4-bet/5-bet all-in range, 100bb deep. If your hand isn\'t beating this, your hand is a fold — no matter how pretty it looked one street of raises ago.'),
    rangeGrid(cls => parseRange('QQ+, AKs, AKo').has(cls) ? 'raise' : 'fold', null,
      [['#a8433a', 'The jamming range'], ['#23262a', 'Everything else']]),
    el('div.spacer'),
    el('h3', {}, 'Caught in the crossfire'),
    el('p.muted.small', {},
      'You called a raise, then a 3-bet (or an all-in) landed behind you — same spot as cold-facing two raises: ' +
      'continue only at the very top. Your earlier call does not obligate you to anything.'),
    rangeGrid(cls => BB_COLD_RAISE.has(cls) ? 'raise' : BB_COLD_CALL.has(cls) ? 'mix' : 'fold', null,
      [['#a8433a', 'Get it in'], ['linear-gradient(135deg,#a8433a 50%,#6d6127 50%)', 'Call small sizings only'], ['#23262a', 'Fold (yes, even 88)']]));
}

// Big-blind play: vs limps, vs an open, and cold vs an open + 3-bet.
const BB_COLD_RAISE = parseRange('QQ+, AKs, AKo');
const BB_COLD_CALL = parseRange('JJ, TT, AQs');

function bbBrowser(size = 9) {
  const gridWrap = el('div');
  let mode = 'limp', bucket = 'LP';
  const bucketLabel = size === 6
    ? { MP: 'LJ/HJ open', LP: 'CO/BTN open', SB: 'SB open' }
    : { EP: 'UTG–MP open', MP: 'LJ/HJ open', LP: 'CO/BTN open', SB: 'SB open' };

  const draw = () => {
    bucketRow.style.display = mode === 'raise' ? '' : 'none';
    if (mode === 'limp') {
      gridWrap.replaceChildren(
        el('p.muted.small', {},
          'One or more limpers, no raise — you can never fold: checking sees the flop for free. ' +
          'Raise your strong hands BIG (limpy tables call anyway): ~5bb + 1bb per limper.'),
        rangeGrid(cls => RFI.LJ.open.has(cls) ? 'raise' : RFI.LJ.mix.has(cls) ? 'mix' : 'call', null,
          [['#a8433a', 'Iso-raise big'], ['linear-gradient(135deg,#a8433a 50%,#6d6127 50%)', 'Either'],
           ['#2c6e46', 'Check — free flop']]));
    } else if (mode === 'raise') {
      const b3 = BB_3BET[bucket] || BB_3BET.LP;
      gridWrap.replaceChildren(
        el('p.muted.small', {},
          `Defending the BB vs a standard 2.5bb ${bucketLabel[bucket]}. You already have 1bb in and close the action, ` +
          'so you defend wide — but with calls, not junk raises. Vs bigger live opens (4bb+), trim the weakest calls first. ' +
          'Your raise here is a 3-bet: value hands charge their opens, the "bluff" hands have blockers and playability.'),
        rangeGrid(cls => b3.v3.has(cls) ? '3bet'
          : b3.b3.has(cls) ? 'mix'
          : BB_PLAYABLE.has(cls) ? 'call' : 'fold', null,
          [['#8a3a8a', '3-bet for value'], ['linear-gradient(135deg,#a8433a 50%,#6d6127 50%)', '3-bet bluff (mix)'],
           ['#2c6e46', 'Call'], ['#23262a', 'Fold']]));
    } else {
      gridWrap.replaceChildren(
        el('p.muted.small', {},
          'Someone opened AND someone 3-bet before you — cold-facing two raises is the tightest spot in poker. ' +
          'Both players are showing real strength and you are out of position: continue only at the very top, fold everything else without regret.'),
        rangeGrid(cls => BB_COLD_RAISE.has(cls) ? 'raise'
          : BB_COLD_CALL.has(cls) ? 'mix' : 'fold', null,
          [['#a8433a', '4-bet / get it in'], ['linear-gradient(135deg,#a8433a 50%,#6d6127 50%)', 'Call small sizings'],
           ['#23262a', 'Fold']]));
    }
  };
  const modeRow = tabRow([['limp', 'Vs limpers'], ['raise', 'Vs a raise'], ['cold3', 'Vs a raise + 3-bet']],
    mode, v => { mode = v; draw(); });
  const bucketRow = tabRow(Object.entries(bucketLabel).map(([k, v]) => [k, v]), bucket,
    v => { bucket = v; draw(); });
  draw();
  return el('div', {}, modeRow, el('div.spacer'), bucketRow, el('div.spacer'), gridWrap);
}

function pushBrowser(size = 9) {
  const gridWrap = el('div');
  let bucket = 10, pos = 'BTN';
  const positions = size === 6 ? ['MP', 'CO', 'BTN', 'SB'] : ['EP', 'MP', 'CO', 'BTN', 'SB'];
  const draw = () => gridWrap.replaceChildren(
    el('p.muted.small', {}, `All-in range: ${pos}, ${bucket === 6 ? '≤6bb' : bucket === 10 ? '7–10bb' : '11–14bb'}, no antes (with antes, use the next-shorter bucket).`),
    rangeGrid(cls => PUSH[bucket][pos].has(cls) ? 'raise' : 'fold', null,
      [['#a8433a', 'Jam'], ['#23262a', 'Fold']]));
  const bucketTabs = tabRow([[6, '≤6bb'], [10, '7–10bb'], [14, '11–14bb']], bucket, v => { bucket = v; draw(); });
  const posTabs = tabRow(positions.map(p => [p, p]), pos, v => { pos = v; draw(); });
  draw();
  return el('div', {}, bucketTabs, el('div.spacer'), posTabs, el('div.spacer'), gridWrap);
}

export function render(c, app) {
  const body = el('div.theory-body.panel');
  const nav = el('div.theory-nav');

  // lessons are numbered automatically so inserting one never renumbers by hand
  const items = [...SECTIONS.map((s, i) => ({ ...s, title: `${i + 1} · ${s.title}` })), {
    id: 'charts', title: 'Chart browser',
    html: `<p>Every chart in the app, browsable. Openings first, then short-stack jams.</p>`,
    embed: () => {
      // master table-size toggle at the top drives every section
      const content = el('div');
      let size = 9;
      const draw = () => content.replaceChildren(
        el('h3', {}, 'Opening ranges (RFI)'), el('div.spacer'), rfiBrowser(size),
        el('div.spacer'), el('h3', {}, 'Iso-raising limpers'), el('div.spacer'), isoBrowser(size),
        el('div.spacer'), el('h3', {}, 'Facing a raise'), el('div.spacer'), facingBrowser(size),
        el('div.spacer'), el('h3', {}, 'Big blind play'), el('div.spacer'), bbBrowser(size),
        el('div.spacer'), el('h3', {}, 'Multi-raise pots & all-ins'), el('div.spacer'), warBrowser(),
        el('div.spacer'), el('h3', {}, 'Push/fold jams'), el('div.spacer'), pushBrowser(size));
      const sizeRow = tabRow([[9, '9-max (full ring)'], [6, '6-max']], size,
        v => { size = v; draw(); });
      draw();
      return el('div', {}, sizeRow, el('div.spacer'), content);
    },
  }];

  const show = id => {
    nav.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.id === id));
    const sec = items.find(s => s.id === id) || items[0];
    body.replaceChildren(el('h2', {}, sec.title), el('div', { html: sec.html }));
    if (sec.embed) body.append(el('div.spacer'), sec.embed());
    // wire drill links
    body.querySelectorAll('a[data-drill]').forEach(a => {
      a.addEventListener('click', e => {
        e.preventDefault();
        app._drillTarget = a.dataset.drill;
        app.navigate('drills');
      });
    });
    body.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  for (const s of items) {
    nav.append(el('button', { 'data-id': s.id, onclick: () => show(s.id) }, s.title));
  }

  c.append(
    el('h1', {}, '📚 Theory'),
    el('p.muted', {}, 'The nuts and bolts. Ten short lessons — read one, then go drill it.'),
    el('div.spacer'),
    el('div.theory-layout', {}, nav, body));

  const target = app._theoryTarget;
  app._theoryTarget = null;
  show(target && items.some(s => s.id === target) ? target : 'leak');
}
