import { el, cardEl, fmtChips, modal } from '../ui/components.js';
import { rangeGrid, chartAction } from '../ui/rangegrid.js';
import { positionMap, posName } from '../ui/posmap.js';
import { potOddsCalculator, quickRef } from '../ui/oddscalc.js';
import { freshDeck, shuffle, handClass, classCombos, parseCards, SUIT_GLYPHS } from '../engine/cards.js';
import { analyzeHand, boardDraws } from '../engine/analysis.js';
import { Table } from '../engine/game.js';
import { Coach } from '../strategy/coach.js';
import { RFI, VS_OPEN, BB_3BET, BB_PLAYABLE, unionRanges, rangePercent, parseRange, openerBucket } from '../strategy/ranges.js';
import { pushRange, pushBucket } from '../strategy/pushfold.js';
import { percentileOf } from '../strategy/ranking.js';

const pctTxt = x => Math.round(x * 100) + '%';
const rnd = a => a[Math.floor(Math.random() * a.length)];

function randomCombo() {
  const a = Math.floor(Math.random() * 52);
  let b = Math.floor(Math.random() * 52);
  while (b === a) b = Math.floor(Math.random() * 52);
  return [a, b];
}
// bias sampling toward the interesting boundary of a chart
function boundaryCombo(chartPct) {
  for (let i = 0; i < 25; i++) {
    const combo = randomCombo();
    const d = Math.abs(percentileOf(handClass(...combo)) - chartPct);
    if (Math.random() < 0.2 + 0.8 * Math.exp(-(d * d) / (2 * 0.14 * 0.14))) return combo;
  }
  return randomCombo();
}

export function render(c, app) {
  let cleanup = null;
  const target = app._drillTarget;
  app._drillTarget = null;
  hub();
  if (target) start(target);
  function hub() {
    cleanup?.(); cleanup = null;
    c.replaceChildren(
      el('h1', {}, '🎯 Drills'),
      el('p.muted', {}, 'Short reps, instant feedback, charts on demand. 20 a day per drill and these decisions become automatic at the table.'),
      el('div.spacer'),
      el('div.drill-grid', {},
        drillCard('🃏', 'Preflop Opens', 'Raise or fold from every seat. The cure for playing too tight — and too loose.', 'rfi'),
        drillCard('⚔️', 'Facing a Raise', 'Fold, call or 3-bet vs opens from each position. Adds teeth to your preflop game.', 'vsraise'),
        drillCard('🧮', 'Pot Odds & Outs', 'Count outs, price the call. The math that makes draws profitable.', 'potodds'),
        drillCard('🌊', 'Postflop Gym', 'Real dealt spots: c-bet decisions and draws facing bets — graded by the coach.', 'postflop'),
        drillCard('🔍', 'Board Scan', 'Read the board from the villain\'s side: what are they chasing, and how often does it arrive?', 'boardscan'),
        drillCard('🔎', 'Ahead or Behind?', 'How much of their betting range do you already beat? The skill behind every equity number.', 'aheadbehind'),
        drillCard('🚀', 'Push/Fold', 'Short-stack tournament jams by position and stack. Nash-approx charts.', 'pushfold')),
    );
  }
  function drillCard(emoji, title, desc, id) {
    const acc = accuracy(app, id);
    return el('div.panel.drill-card', { onclick: () => start(id) },
      el('div.emoji', {}, emoji), el('h3', {}, title),
      el('p.small.muted', { style: 'margin-top:5px' }, desc),
      el('div.spacer'),
      el('span.pill', {}, acc === null ? 'New' : `Recent accuracy ${pctTxt(acc)}`));
  }
  function start(id) {
    const drills = { rfi: rfiDrill, vsraise: vsRaiseDrill, potodds: potOddsDrill, postflop: postflopDrill, boardscan: boardScanDrill, aheadbehind: aheadBehindDrill, pushfold: pushFoldDrill };
    cleanup?.();
    cleanup = drills[id](c, app, hub) || null;
  }
  return () => cleanup?.();
}

function accuracy(app, id, n = 60) {
  const a = app.stats.drills[id]?.attempts || [];
  if (!a.length) return null;
  const r = a.slice(-n);
  return r.reduce((s, x) => s + x.ok, 0) / r.length;
}

// ---------- shared drill scaffold ----------
function scaffold(c, app, back, { id, title, sub, aside }) {
  const state = { n: 0, ok: 0, streak: 0 };
  const scoreEl = el('div.drill-score');
  const stage = el('div');
  const stagePanel = el('div.panel.drill-stage.grow', {}, stage);
  c.replaceChildren(
    el('div.row', { style: 'align-items:center' },
      el('button.btn', { onclick: back }, '⬅ Drills'),
      el('div.grow', {}, el('h2', {}, title), el('div.small.muted', {}, sub)),
      scoreEl),
    el('div.spacer'),
    aside
      ? el('div.row', {}, stagePanel, el('div.qr-aside', {}, el('div.panel', {}, aside)))
      : stagePanel);
  const updateScore = () => {
    scoreEl.replaceChildren(
      el('span', {}, `Score: `, el('b.num', {}, `${state.ok}/${state.n}`)),
      el('span.streak', {}, state.streak >= 3 ? `🔥 ${state.streak}` : ''));
  };
  updateScore();
  return {
    stage, state,
    record(ok, tags) {
      state.n++; if (ok) { state.ok++; state.streak++; } else state.streak = 0;
      app.recordDrill(id, ok);
      if (tags?.length) app.recordLeaks(tags);
      updateScore();
    },
  };
}

function choiceButtons(choices, onPick) {
  const wrap = el('div.drill-choices', {},
    choices.map(([label, val, cls]) =>
      el(`button.btn.big${cls ? '.' + cls : ''}`, { onclick: () => onPick(val) }, label)));
  return wrap;
}

function feedbackBlock(kind, title, body, extra) {
  return el(`div.drill-feedback.${kind}`, {},
    el('b', {}, title), ' — ', body || '', extra ? el('div', { style: 'margin-top:10px' }, extra) : null);
}

// ---------- 1. RFI drill ----------
function rfiDrill(c, app, back) {
  const S = scaffold(c, app, back, {
    id: 'rfi', title: '🃏 Preflop Opens',
    sub: 'Everyone folds to you. Raise or fold? (Open-limping is not on the menu.)',
  });
  const positions = ['UTG', 'UTG1', 'MP', 'LJ', 'HJ', 'CO', 'BTN', 'SB'];
  next();
  function next() {
    const pos = rnd(positions);
    const chart = RFI[pos];
    const combo = boundaryCombo(rangePercent(chart.open));
    const cls = handClass(...combo);
    S.stage.replaceChildren(el('div.drill-prompt', {},
      el('div.drill-situation', {}, 'Folded to you in ', el('b', {}, `${pos} (${posName(pos)})`),
        pos === 'SB' ? ' — only the BB behind' : ` at a 9-handed table`, '. 100bb deep.'),
      positionMap({ hero: pos }),
      el('div.drill-cards', {}, combo.map(x => cardEl(x, 'lg'))),
      choiceButtons([['Raise', 'raise', 'act-raise'], ['Fold', 'fold', 'act-fold']], pick)));

    function pick(choice) {
      const inOpen = chart.open.has(cls), inMix = chart.mix.has(cls);
      const best = inOpen ? 'raise' : inMix ? 'either' : 'fold';
      const ok = best === 'either' || choice === best;
      const tags = ok ? [] : choice === 'fold' ? ['tight-fold-pre'] : ['loose'];
      const handP = percentileOf(cls), chartP = rangePercent(chart.open);
      let msg;
      if (best === 'either') msg = `${cls} is a borderline ${pos} open — raise or fold are both fine. Just never limp it.`;
      else if (inOpen) msg = `${cls} is inside the ${pos} opening range (top ${pctTxt(chartP)} of hands; this hand is in the top ${pctTxt(handP)}). ${choice === 'raise' ? 'Open it with confidence.' : 'Folding these is exactly the too-tight leak — these opens are where your winrate starts.'}`;
      else msg = `${cls} is outside the ${pos} range (top ${pctTxt(chartP)}). ${choice === 'fold' ? 'Good discipline.' : 'Looser isn\'t better — this hand reverse-dominates you into trouble.'}`;
      S.record(ok, tags);
      S.stage.querySelector('.drill-choices').replaceWith(el('div', {},
        feedbackBlock(ok ? 'ok' : 'bad', ok ? 'Correct' : 'Not this time', msg,
          el('div', {},
            rangeGrid(chartAction({ raise: chart.open, mix: chart.mix }), cls),
            el('div.spacer'),
            el('button.btn.primary', { onclick: next }, 'Next hand ▸')))));
    }
  }
}

// ---------- 2. Facing a raise ----------
function vsRaiseDrill(c, app, back) {
  const S = scaffold(c, app, back, {
    id: 'vsraise', title: '⚔️ Facing a Raise',
    sub: 'One opponent opens to 2.5bb, folded to you. Fold, call, or 3-bet? (Vs bigger live opens, defend a bit tighter.)',
  });
  const spots = [
    ['UTG', ['HJ', 'CO', 'BTN', 'SB', 'BB']], ['LJ', ['CO', 'BTN', 'SB', 'BB']],
    ['CO', ['BTN', 'SB', 'BB']], ['BTN', ['SB', 'BB']],
  ];
  next();
  function next() {
    const [opener, heroes] = rnd(spots);
    const heroPos = rnd(heroes);
    const bucket = openerBucket(opener);
    const vo = VS_OPEN[bucket] || VS_OPEN.CO;
    const bbKey = bucket === 'CO' || bucket === 'BTN' ? 'LP' : bucket;
    const b3chart = BB_3BET[bbKey] || BB_3BET.LP;
    const threeBetSet = heroPos === 'BB' ? unionRanges(b3chart.v3, b3chart.b3)
      : heroPos === 'SB' ? unionRanges(vo.v3, vo.b3)
      : unionRanges(vo.v3, vo.b3);
    const callSet = heroPos === 'BB' ? BB_PLAYABLE
      : heroPos === 'SB' ? parseRange('JJ-66, AQs, AJs, ATs, KQs, KJs, QJs, JTs')
      : unionRanges(vo.call, vo.mix);
    const combo = boundaryCombo(rangePercent(unionRanges(threeBetSet, callSet)) * 0.8);
    const cls = handClass(...combo);

    S.stage.replaceChildren(el('div.drill-prompt', {},
      el('div.drill-situation', {}, el('b', {}, `${opener} (${posName(opener)})`), ' opens to ', el('b', {}, '2.5bb'),
        '. Folded to you in ', el('b', {}, `${heroPos} (${posName(heroPos)})`), '. 100bb effective.'),
      positionMap({ hero: heroPos, opener }),
      el('div.drill-cards', {}, combo.map(x => cardEl(x, 'lg'))),
      choiceButtons([['Fold', 'fold', 'act-fold'], ['Call', 'call', 'act-call'], ['3-Bet', 'raise', 'act-raise']], pick)));

    function pick(choice) {
      const in3 = threeBetSet.has(cls);
      const inCall = callSet.has(cls) && !in3;
      const inMix = heroPos !== 'BB' && heroPos !== 'SB' && vo.mix.has(cls);
      let best = in3 ? 'raise' : inCall ? 'call' : 'fold';
      let okSet = new Set([best]);
      if (inMix) { okSet.add('call'); okSet.add('fold'); }
      // value 3-bets can also flat sometimes IP; bluffy 3-bets can fold
      if (in3 && heroPos !== 'BB' && heroPos !== 'SB' && vo.call.has(cls)) okSet.add('call');
      if (in3 && (vo.b3.has(cls) || b3chart.b3?.has(cls))) okSet.add('fold');
      if (heroPos === 'SB' && parseRange('JJ-66, AQs, AJs, ATs, KQs, KJs, QJs, JTs').has(cls)) okSet.add('call');
      const ok = okSet.has(choice);
      const tags = ok ? [] :
        choice === 'fold' ? ['tight-fold-pre'] :
        best === 'fold' ? (choice === 'call' ? ['station-call'] : ['loose']) : ['passive'];
      let msg;
      if (best === 'raise') msg = `${cls} 3-bets vs a ${opener} open${vo.v3.has(cls) || b3chart.v3.has(cls) ? ' for value — charge their wide range' : ' as a semi-bluff — blockers + playability, and it stops you being readable'}.`;
      else if (best === 'call') msg = heroPos === 'BB'
        ? `${cls} defends the BB vs 2.5bb — you're getting a great price and close the action.`
        : `${cls} flats the open ${heroPos === 'SB' ? '(though 3-bet-or-fold is the simpler SB default)' : 'in position — right price, good playability'}.`;
      else msg = `${cls} is a fold vs a ${opener} open — being out of the 3-bet and call ranges means it just loses money${choice === 'call' ? '. Calling "to see a flop" with dominated hands is the classic money leak' : ''}.`;
      S.record(ok, tags);
      S.stage.querySelector('.drill-choices').replaceWith(el('div', {},
        feedbackBlock(ok ? 'ok' : 'bad', ok ? 'Correct' : `Better: ${best === 'raise' ? '3-Bet' : best}`, msg,
          el('div', {},
            rangeGrid(chartAction({ threebet: threeBetSet, call: callSet, mix: heroPos === 'BB' || heroPos === 'SB' ? null : vo.mix }), cls,
              [['#8a3a8a', '3-Bet'], ['#2c6e46', 'Call'], ['linear-gradient(135deg,#a8433a 50%,#6d6127 50%)', 'Mixed'], ['#23262a', 'Fold']]),
            el('div.spacer'),
            el('button.btn.primary', { onclick: next }, 'Next hand ▸')))));
    }
  }
}

// ---------- 3. Pot odds & outs ----------
function potOddsDrill(c, app, back) {
  const S = scaffold(c, app, back, {
    id: 'potodds', title: '🧮 Pot Odds & Outs',
    sub: 'Facing a bet with one card to come. Count the outs, price the call — "Teach me" walks the formulas until they stick.',
    aside: quickRef(),
  });
  const templates = [
    { name: 'flush draw', outs: 9, gen: () => genFrom('Ah 8h', ['Kh', '5h', '2c', 'Qd']),
      teach: 'You hold two hearts and the board shows two more. There are 13 hearts in the deck; you can see 4 of them → <b>13 − 4 = 9 outs</b> (any heart wins it).' },
    { name: 'open-ended straight draw', outs: 8, gen: () => genFrom('9c 8d', ['7h', '6s', '2c', 'Kd']),
      teach: 'You have 6-7-8-9 — four in a row, open at both ends. Any five (4 in the deck) or any ten (4 more) completes it → <b>4 + 4 = 8 outs</b>.' },
    { name: 'gutshot', outs: 4, gen: () => genFrom('Jc Td', ['8h', '7s', '2d', 'Ac']),
      teach: 'You have J-T-8-7 — one card missing from the middle. Only a nine fills the gap → <b>4 outs</b> (the four nines).' },
    { name: 'flush draw + gutshot', outs: 12, gen: () => genFrom('Qh Jh', ['9h', '8c', '2h', 'Kd']),
      teach: 'Count each draw, then subtract the overlap: 9 hearts for the flush + 4 tens for the straight (K-Q-J-T-9) − the T♥ which you counted twice → <b>9 + 4 − 1 = 12 outs</b>.' },
    { name: 'combo draw (FD + OESD)', outs: 15, gen: () => genFrom('9h 8h', ['7h', '6c', '2h', 'Ad']),
      teach: 'Monster draw: 9 hearts + 8 straight cards (any ten or five) − the T♥ and 5♥ counted twice → <b>9 + 8 − 2 = 15 outs</b>. This much equity usually prefers raising to calling.' },
    { name: 'two overcards', outs: 6, gen: () => genFrom('Ac Kd', ['9h', '6s', '2c', 'Jd']),
      teach: 'Pairing either card likely wins: 3 remaining aces + 3 remaining kings → <b>6 outs</b>. These are "dirty" outs — discount them when a pair might not be good anyway.' },
  ];
  // pick 4 of the listed cards to make a turn board (last is the alt), suits pre-checked
  function genFrom(holeStr, boardPool) {
    const hole = parseCards(holeStr);
    const board = parseCards(boardPool.slice(0, 3).join(' ')).concat(parseCards(boardPool[3]));
    return { hole, board };
  }
  next();
  function next() {
    const t = rnd(templates);
    const { hole, board } = t.gen();
    const an = analyzeHand(hole, board);
    const potBB = rnd([8, 10, 14, 18, 24]);
    const frac = rnd([[1 / 3, '⅓ pot'], [0.5, '½ pot'], [2 / 3, '⅔ pot'], [1, 'pot']]);
    const betBB = Math.round(potBB * frac[0]);
    const eq = an.outs / 46;
    const need = betBB / (potBB + 2 * betBB);
    let phase = 1;

    const teachBox = el('div');
    let teachOpen = false;
    const setTeach = html => {
      teachBox.dataset.html = html;
      if (teachOpen) teachBox.replaceChildren(el('div.callout', { html, style: 'max-width:640px' }));
    };
    const helperRow = el('div.row', { style: 'justify-content:center' },
      el('button.btn.small', {
        onclick: () => {
          teachOpen = !teachOpen;
          teachBox.replaceChildren(teachOpen
            ? el('div.callout', { html: teachBox.dataset.html, style: 'max-width:640px' }) : '');
        },
      }, '📖 Teach me this spot'),
      el('button.btn.small', {
        onclick: () => modal(el('div', {},
          el('h2', {}, '🧮 Pot odds calculator'),
          el('p.muted.small', {}, 'This spot is pre-loaded — change anything and watch the math follow.'),
          el('div.spacer'),
          potOddsCalculator({ pot: potBB, bet: betBB, mode: '1' }))),
      }, '🧮 Calculator'));

    const prompt = el('div.drill-prompt', {},
      el('div.drill-situation', {}, 'Turn. Pot is ', el('b', {}, `${potBB}bb`), '. Villain bets ',
        el('b', {}, `${betBB}bb (${frac[1]})`), '. One card to come.'),
      el('div', { style: 'display:flex;gap:20px;align-items:center' },
        el('div.drill-cards', {}, hole.map(x => cardEl(x, 'lg'))),
        el('div.muted', {}, 'vs'),
        el('div.drill-cards', {}, board.map(x => cardEl(x)))),
      helperRow, teachBox,
      el('div.drill-situation', {}, el('b', {}, 'Step 1:'), ` how many clean outs do you have?`));
    setTeach(`<b>Counting outs — ${t.name}.</b> ${t.teach}`);
    const outsOpts = shuffle([t.outs, ...pickWrong(t.outs)]).map(v => [String(v), v]);
    prompt.append(choiceButtons(outsOpts, pickOuts));
    S.stage.replaceChildren(prompt);

    function pickWrong(o) {
      const cands = [2, 4, 6, 8, 9, 12, 15].filter(x => x !== o);
      return shuffle(cands).slice(0, 3);
    }
    function pickOuts(v) {
      const ok = v === t.outs;
      setTeach(
        `<b>Pricing the call.</b> You call <b>${betBB}</b> to win the <b>${potBB}</b> pot + their <b>${betBB}</b> bet + your call:<br>` +
        `required = ${betBB} ÷ (${potBB} + ${betBB} + ${betBB}) = ${betBB} ÷ ${potBB + 2 * betBB} = <b>${pctTxt(need)}</b>.<br>` +
        `Your draw: ${t.outs} outs × ~2.2% ≈ <b>${pctTxt(eq)}</b> to hit with one card to come.<br>` +
        `Now compare the two numbers — call only if your hit chance clears the price.`);
      prompt.querySelector('.drill-choices').replaceWith(
        feedbackBlock(ok ? 'ok' : 'bad', ok ? 'Right' : `It's ${t.outs}`,
          `${t.name}: ${t.outs} outs. Rule of 2: ~${Math.round(t.outs * 2.2)}% to hit the river.`),
        el('div.drill-situation', { style: 'margin-top:12px' }, el('b', {}, 'Step 2:'),
          ` you need ${pctTxt(need)} equity to call (${betBB} to win ${potBB + betBB} + your call). Call or fold? (No implied odds.)`),
        choiceButtons([['Call', 'call', 'act-call'], ['Fold', 'fold', 'act-fold']], x => pickCF(x, ok)));
    }
    function pickCF(choice, outsOk) {
      const close = Math.abs(eq - need) < 0.015;
      const best = eq >= need ? 'call' : 'fold';
      const ok = close || choice === best;
      const tags = ok ? [] : best === 'call' ? ['tight-fold-draw'] : ['station-call'];
      S.record(outsOk && ok, tags);
      const msg = `${t.outs} outs ≈ ${pctTxt(eq)} to hit; you need ${pctTxt(need)}. ${close ? 'It\'s a coin-flip spot — either is fine.'
        : best === 'call' ? `Clear call${choice === 'call' ? '' : ' — folding this draw burns money. This is the exact fold you\'re training out of your game'}.`
        : `Clear fold${choice === 'fold' ? '' : ' — the price is wrong, and calling anyway is loose, not aggressive'}.`} Deep stacks + hidden outs → implied odds can rescue near-misses; obvious draws (4-flushes) get paid less.`;
      S.stage.querySelector('.drill-choices').replaceWith(el('div', {},
        feedbackBlock(ok ? 'ok' : 'bad', ok ? 'Correct' : 'Not quite', msg,
          el('button.btn.primary', { onclick: next }, 'Next spot ▸'))));
    }
  }
}

// ---------- 4. Postflop Gym (real hands through the coach) ----------
function postflopDrill(c, app, back) {
  const S = scaffold(c, app, back, {
    id: 'postflop', title: '🌊 Postflop Gym',
    sub: 'Dealt-out spots, graded by the coach with live equity math. The fit-or-fold cure.',
  });
  next();
  function next() {
    const scenario = Math.random() < 0.5 ? 'cbet' : 'defend';
    const spot = buildSpot(scenario);
    if (!spot) return next();
    const { table, coach, la, label } = spot;
    const hero = table.players[0];
    const pot = la.pot;

    const choices = la.toCall > 0
      ? [['Fold', { type: 'fold' }, 'act-fold'],
         ['Call ' + (la.toCall / table.bb).toFixed(1) + 'bb', { type: 'call' }, 'act-call'],
         ['Raise 3×', { type: 'raise', to: Math.min(la.maxTo, table.currentBet * 3) }, 'act-raise']]
      : [['Check', { type: 'check' }, 'act-check'],
         ['Bet ⅓ pot', { type: 'raise', to: Math.min(la.maxTo, Math.max(la.minTo, Math.round(pot / 3))) }, 'act-raise'],
         ['Bet ⅔ pot', { type: 'raise', to: Math.min(la.maxTo, Math.max(la.minTo, Math.round(pot * 2 / 3))) }, 'act-raise']];

    S.stage.replaceChildren(el('div.drill-prompt', {},
      el('div.drill-situation', { html: label }),
      positionMap(scenario === 'cbet'
        ? { hero: 'BTN', opener: 'BB', openerLabel: 'Caller' }
        : { hero: 'BB', opener: 'BTN' }),
      el('div', { style: 'display:flex;gap:20px;align-items:center' },
        el('div.drill-cards', {}, hero.cards.map(x => cardEl(x, 'lg'))),
        el('div.muted', {}, 'flop'),
        el('div.drill-cards', {}, table.board.map(x => cardEl(x)))),
      el('div.small.muted', {}, `Pot ${(pot / table.bb).toFixed(1)}bb · effective stack ${(hero.stack / table.bb).toFixed(0)}bb`),
      choiceButtons(choices, pick)));

    function pick(action) {
      const advice = coach.advise(table);
      const g = coach.grade(table, advice, action);
      const ok = g.grade === 'best' || g.grade === 'fine';
      const kind = ok ? 'ok' : g.grade === 'inaccuracy' ? 'meh' : 'bad';
      S.record(ok, g.tags);
      const eqPill = advice.nums.equity !== undefined
        ? ` (equity ~${pctTxt(advice.nums.equity)}${advice.nums.required !== undefined ? `, need ${pctTxt(advice.nums.required)}` : ''})` : '';
      S.stage.querySelector('.drill-choices').replaceWith(el('div', {},
        feedbackBlock(kind,
          ok ? (g.grade === 'best' ? 'Correct' : 'Fine') : `Coach: ${describeBest(advice.best, table)}`,
          `${g.text || ''} ${advice.why.join(' ')}${eqPill}`,
          el('button.btn.primary', { onclick: next }, 'Next spot ▸'))));
    }
  }

  function describeBest(a, table) {
    if (a.type === 'raise') return `raise to ${(a.to / table.bb).toFixed(1)}bb`;
    return a.type;
  }

  const buildSpot = kind => buildPostflopSpot(app, kind);
}

// Deal a realistic postflop spot: 'cbet' (hero opened BTN, checked to) or
// 'defend' (hero defended the BB and faces a c-bet). Shared by several drills.
function buildPostflopSpot(app, kind) {
  {
    for (let tries = 0; tries < 30; tries++) {
      const deck = shuffle(freshDeck());
      // pull hero hand from the appropriate range
      const heroRange = kind === 'cbet'
        ? unionRanges(RFI.BTN.open, RFI.BTN.mix)
        : BB_PLAYABLE;
      const cls = rnd([...heroRange]);
      const combos = classCombos(cls);
      const hole = rnd(combos);
      const rest = deck.filter(x => !hole.includes(x));
      // deal order (pop from end): hero 2, villain 2, then board
      const villain = [rest.pop(), rest.pop()];
      const arranged = [...rest, villain[1], villain[0], hole[1], hole[0]];
      const players = kind === 'cbet'
        ? [{ name: 'You', stack: 2000, isHero: true }, { name: 'Villain', stack: 2000, archetype: 'tag' }]
        : [{ name: 'You', stack: 2000, isHero: true }, { name: 'Villain', stack: 2000, archetype: 'tag' }];
      const table = new Table({ players, sb: 10, bb: 20, button: kind === 'cbet' ? 0 : 1, deck: arranged });
      const coach = new Coach({ mode: 'cash', liveSizing: app.settings.liveSizing });
      table.startHand();
      coach.startHand(table, 0);
      try {
        if (kind === 'cbet') {
          // hero is BTN/SB (HU): hero opens, villain calls, villain checks flop
          table.act({ type: 'raise', to: 50 });
          table.act({ type: 'call' });
          table.act({ type: 'check' });
          coach.sync(table);
          if (table.currentPlayer()?.seat !== 0) continue;
          return { table, coach, la: table.legalActions(),
            label: `You opened the <b>button</b> to 2.5bb, the big blind called. They <b>check</b> the flop to you.` };
        } else {
          // villain BTN opens, hero BB calls; hero checks flop, villain bets 60%
          table.act({ type: 'raise', to: 50 });
          table.act({ type: 'call' });
          table.act({ type: 'check' });
          const pot = table.potSize();
          table.act({ type: 'raise', to: Math.round(pot * 0.6) });
          coach.sync(table);
          if (table.currentPlayer()?.seat !== 0) continue;
          const an = analyzeHand(table.players[0].cards, table.board);
          // keep the interesting spots: draws and marginal hands mostly
          if (Math.random() < 0.4 && an.made >= 8) continue;
          return { table, coach, la: table.legalActions(),
            label: `Villain opened the <b>button</b>, you defended the <b>big blind</b>. You check, they bet <b>60% pot</b>.` };
        }
      } catch { continue; }
    }
    return null;
  }
}

// ---------- 5c. Ahead or Behind? (range reading) ----------
function aheadBehindDrill(c, app, back) {
  const S = scaffold(c, app, back, {
    id: 'aheadbehind', title: '🔎 Ahead or Behind?',
    sub: 'Villain bets. Before you think about outs: how much of their range does your hand already beat?',
  });
  const BANDS = [
    ['Under 25% — way behind', 0, 0.25],
    ['25–50% — behind, bluff-catching', 0.25, 0.5],
    ['50–75% — ahead of most of it', 0.5, 0.75],
    ['Over 75% — crushing their range', 0.75, 1.01],
  ];
  next();
  function next() {
    const spot = buildPostflopSpot(app, 'defend');
    if (!spot) return next();
    const { table, coach } = spot;
    const shape = coach.rangeShape(table);
    if (!shape) return next();
    const hero = table.players[0];
    const bandIdx = BANDS.findIndex(([, lo, hi]) => shape.beat >= lo && shape.beat < hi);

    S.stage.replaceChildren(el('div.drill-prompt', {},
      el('div.drill-situation', { html: 'Villain opened the <b>button</b>, you defended the <b>big blind</b>. You check, they <b>bet 60% pot</b>.' }),
      el('div', { style: 'display:flex;gap:20px;align-items:center' },
        el('div.drill-cards', {}, hero.cards.map(x => cardEl(x, 'lg'))),
        el('div.muted', {}, 'on'),
        el('div.drill-cards', {}, table.board.map(x => cardEl(x)))),
      el('div.drill-situation', {}, el('b', {}, 'Right now'), ', what share of their betting range does your hand beat?'),
      choiceButtons(BANDS.map(([label], i) => [label, i]), pick)));

    function pick(choice) {
      const ok = choice === bandIdx;
      S.record(ok, []);
      const an = analyzeHand(hero.cards, table.board);
      const eq = coach.heroEquity(table, 1500).equity;
      const msg =
        `You beat <b>${pctTxt(shape.beat)}</b> of their betting range, lose to <b>${pctTxt(shape.lose)}</b>` +
        (shape.tie > 0.02 ? `, tie ${pctTxt(shape.tie)}` : '') + '. ' +
        `Your hand: <b>${an.madeName}</b>. Full equity to the river: <b>${pctTxt(eq)}</b>` +
        (shape.drawsBehind > 0.15 ? ` — and ${pctTxt(shape.drawsBehind)} of what you beat is drawing at you, so it won't stay beaten.` : '.') +
        (an.made <= 1
          ? ' Note how much of that comes from their <b>missed high cards</b> — you don\'t have to improve to beat those.'
          : '');
      const box = el('div.drill-feedback.' + (ok ? 'ok' : 'bad'), {},
        el('b', {}, ok ? 'Correct' : `It's ${BANDS[bandIdx][0]}`), ' — ',
        el('span', { html: msg }),
        el('div', { style: 'margin-top:10px' },
          el('button.btn.primary', { onclick: next }, 'Next spot ▸')));
      S.stage.querySelector('.drill-choices').replaceWith(box);
    }
  }
}

// ---------- 5b. Board Scan (villain-side draw reading) ----------
function boardScanDrill(c, app, back) {
  const S = scaffold(c, app, back, {
    id: 'boardscan', title: '🔍 Board Scan',
    sub: 'No hole cards — just the board. Name the biggest thing anyone can be chasing, then price its arrival.',
    aside: quickRef(),
  });
  const CATS = [
    ['dry', 'Dry — no real draws', 0],
    ['gut', 'Gutshots only (4 outs)', 4],
    ['oesd', 'Open-ender (8 outs)', 8],
    ['fd', 'Flush draw (9 outs)', 9],
    ['combo', 'Flush draw + straight draw (12–15)', 14],
  ];
  next();
  function next() {
    const street = Math.random() < 0.7 ? 3 : 4;
    const deck = shuffle(freshDeck());
    const board = deck.slice(0, street);
    const D = boardDraws(board);
    const correct =
      D.bestOuts >= 12 ? 'combo' :
      D.fd ? 'fd' :
      D.oesd ? 'oesd' :
      D.gutshot ? 'gut' : 'dry';
    const bestOuts = CATS.find(x => x[0] === correct)[2] === 14 ? D.bestOuts : CATS.find(x => x[0] === correct)[2];

    S.stage.replaceChildren(el('div.drill-prompt', {},
      el('div.drill-situation', {}, street === 3 ? 'The flop:' : 'The turn:'),
      el('div.drill-cards', {}, board.map(x => cardEl(x, 'lg'))),
      el('div.drill-situation', {}, el('b', {}, 'What is the biggest draw anyone can have here?')),
      choiceButtons(CATS.map(([id, label]) => [label, id]), pick)));

    function pick(choice) {
      const ok = choice === correct;
      S.record(ok, []);
      const bits = [];
      if (D.fd) bits.push(`Flush draws: ${D.fdBoardCount >= 3 ? 'any single' : 'any two'} ${SUIT_GLYPHS[D.fdSuit ?? 0]}.`);
      if (D.oesdHands.size) bits.push(`Open-enders: ${[...D.oesdHands].slice(0, 5).join(', ')}.`);
      if (D.gutshotHands.size) bits.push(`Gutshots: ${[...D.gutshotHands].slice(0, 6).join(', ')}${D.gutshotHands.size > 6 ? '…' : ''}.`);
      if (D.comboHands.size) bits.push(`Combo draws (flush + straight): ${[...D.comboHands].slice(0, 4).join(', ')} suited.`);
      if (!bits.length) bits.push('Nothing chases here — no two cards make a flush draw or a straight draw. Pure made-hand territory.');
      const arrive = bestOuts ? ` The best draw arrives ~${Math.min(95, Math.round(bestOuts * 2.2))}% of the time on the next card.` : '';
      const advice = bestOuts >= 8
        ? ' Betting into this board: size ⅔ pot or more so every draw pays the wrong price.'
        : bestOuts > 0
          ? ' Only gutshots lurk — medium sizing is fine.'
          : ' Dry board: small bets get maximum folds at minimum cost — nobody has equity to continue with.';
      S.stage.querySelector('.drill-choices').replaceWith(el('div', {},
        feedbackBlock(ok ? 'ok' : 'bad',
          ok ? 'Correct' : CATS.find(x => x[0] === correct)[1],
          bits.join(' ') + arrive + advice,
          el('button.btn.primary', { onclick: next }, 'Next board ▸'))));
    }
  }
}

// ---------- 5. Push/Fold ----------
function pushFoldDrill(c, app, back) {
  const S = scaffold(c, app, back, {
    id: 'pushfold', title: '🚀 Push/Fold',
    sub: 'Tournament, folded to you, short stack. Jam or fold — nothing in between.',
  });
  const positions = ['UTG', 'MP', 'CO', 'BTN', 'SB'];
  next();
  function next() {
    const pos = rnd(positions);
    const bb = rnd([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    const ante = Math.random() < 0.35;
    const range = pushRange(bb, pos, ante);
    const combo = boundaryCombo(rangePercent(range));
    const cls = handClass(...combo);
    S.stage.replaceChildren(el('div.drill-prompt', {},
      el('div.drill-situation', {}, 'Tournament. Folded to you in ', el('b', {}, `${pos} (${posName(pos)})`), ' with ',
        el('b', {}, `${bb}bb`), ante ? ' (antes in play)' : '', '.'),
      positionMap({ hero: pos }),
      el('div.drill-cards', {}, combo.map(x => cardEl(x, 'lg'))),
      choiceButtons([['ALL-IN 🚀', 'jam', 'act-raise'], ['Fold', 'fold', 'act-fold']], pick)));

    function pick(choice) {
      const inRange = range.has(cls);
      const border = Math.abs(percentileOf(cls) - rangePercent(range)) < 0.035;
      const best = inRange ? 'jam' : 'fold';
      const ok = choice === best || border;
      S.record(ok, ok ? [] : ['shove-error']);
      const msg = border ? `${cls} sits right on the ${bb}bb ${pos} boundary — near-zero EV either way. Don't sweat these.`
        : inRange ? `${cls} is a profitable jam at ${bb}bb from ${pos}${ante ? ' (antes sweeten it further)' : ''}: fold equity + decent equity when called beats folding your way to the blinds.`
        : `${cls} is below the ${bb}bb ${pos} jamming range — save your fold equity for a hand that has it.`;
      S.stage.querySelector('.drill-choices').replaceWith(el('div', {},
        feedbackBlock(ok ? 'ok' : 'bad', ok ? 'Correct' : `Chart says ${best}`, msg,
          el('div', {},
            rangeGrid(cls2 => range.has(cls2) ? 'raise' : 'fold', cls,
              [['#a8433a', 'Jam'], ['#23262a', 'Fold']]),
            el('div.spacer'),
            el('button.btn.primary', { onclick: next }, 'Next spot ▸')))));
    }
  }
}
