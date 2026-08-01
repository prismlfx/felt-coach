import { el, fmtChips, modal } from '../ui/components.js';
import { TableView } from '../ui/table.js';
import { SessionRunner } from '../ui/runner.js';
import { Table } from '../engine/game.js';
import { Coach } from '../strategy/coach.js';
import { BOT_NAMES } from '../strategy/bots.js';
import { SeatStats } from '../strategy/rangemodel.js';
import { icmEV } from '../strategy/icm.js';

const LEVELS = [
  { sb: 10, bb: 20, ante: 0 }, { sb: 15, bb: 30, ante: 0 }, { sb: 25, bb: 50, ante: 0 },
  { sb: 50, bb: 100, ante: 0 }, { sb: 75, bb: 150, ante: 150 }, { sb: 100, bb: 200, ante: 200 },
  { sb: 150, bb: 300, ante: 300 }, { sb: 200, bb: 400, ante: 400 }, { sb: 300, bb: 600, ante: 600 },
  { sb: 400, bb: 800, ante: 800 }, { sb: 600, bb: 1200, ante: 1200 },
];
const BUYIN = 500, STACK = 1500, HANDS_PER_LEVEL = 8;
const PAYOUTS = [Math.round(BUYIN * 9 * 0.5), Math.round(BUYIN * 9 * 0.3), Math.round(BUYIN * 9 * 0.2)];

// bot lineup for a live nightly SNG
const SNG_BOTS = ['station', 'rock', 'tag', 'station', 'lag', 'rock', 'station', 'tag'];

export function render(c, app) {
  let runner = null, view = null;
  renderSetup();

  function renderSetup() {
    c.replaceChildren(
      el('h1', {}, '🏆 Tournament — Casino Nightly SNG'),
      el('p.muted', {}, `9 players · ${fmtChips(BUYIN, '$')} MXN buy-in · ${STACK} chips · blinds up every ${HANDS_PER_LEVEL} hands (BB ante from level 5).`),
      el('div.spacer'),
      el('div.row', {},
        el('div.panel', { style: 'max-width:330px' },
          el('h3', {}, 'Payouts (top 3 of 9)'),
          el('div.spacer'),
          ...PAYOUTS.map((p, i) => el('div.leak-row', { style: 'grid-template-columns:40px 1fr' },
            el('b', {}, `${i + 1}${['st', 'nd', 'rd'][i]}`), el('span.num', {}, fmtChips(p, '$') + ' MXN'))),
          el('div.spacer'),
          el('p.small.muted', {}, '4th place is the bubble — that\'s where ICM discipline pays.')),
        el('div.panel.grow', {},
          el('h3', {}, 'What this trains'),
          el('ul', { style: 'margin:10px 0 10px 20px' },
            el('li', {}, 'Stack-depth shifting: 75bb play → 20bb play → push/fold'),
            el('li', {}, 'Nash-approx jamming charts when short'),
            el('li', {}, 'ICM: calling ranges tighten near the bubble — the coach computes it live'),
            el('li', {}, 'Patience: most SNG money is made by folding, then shoving well')),
          el('div.spacer'),
          el('button.btn.primary.big', { onclick: startTourney }, `Register — ${fmtChips(BUYIN, '$')} MXN`))),
    );
  }

  function startTourney() {
    c.replaceChildren();
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    const players = [{ name: 'You', stack: STACK, isHero: true }];
    SNG_BOTS.forEach((a, i) => players.push({ name: names[i], stack: STACK, archetype: a }));
    const seatStats = new Map(players.map((_, i) => [i, new SeatStats()]));
    const table = new Table({ players, sb: LEVELS[0].sb, bb: LEVELS[0].bb, button: Math.floor(Math.random() * 9) });
    let levelIdx = 0, handsAtLevel = 0, finished = false;
    let placesGone = 0; // how many players already eliminated

    const tourneyPlayers = () => table.players.filter(p => p.stack > 0 || p.inHand);
    const playersLeft = () => table.players.filter(p => p.stack > 0).length;

    const coach = new Coach({
      mode: 'tourney', liveSizing: app.settings.liveSizing, seatStats,
      tourneyProvider: () => {
        const alive = table.players.filter(p => p.stack > 0 || (p.inHand && !p.folded));
        const stacks = alive.map(p => p.stack);
        return {
          stacks, payouts: PAYOUTS,
          heroIdx: alive.findIndex(p => p.isHero),
          idxOfSeat: seat => alive.findIndex(p => p.seat === seat),
          nearBubble: playersLeft() === 4,
        };
      },
    });

    const head = el('div.row', { style: 'align-items:center;margin-bottom:12px' },
      el('button.btn', { onclick: () => quitTourney() }, '⬅ Quit'),
      el('h2.grow', {}, 'Nightly SNG'),
      el('span.pill', {}, `Prize pool ${fmtChips(BUYIN * 9, '$')}`));
    const layout = el('div.game-layout');
    const left = el('div'), dock = el('div');
    layout.append(left, dock);
    c.append(head, layout);
    view = new TableView(left, { currency: '$', showBotStyles: app.settings.showBotStyles, spanish: app.settings.spanishTalk });

    const heroICM = () => {
      const alive = table.players.filter(p => p.stack > 0);
      const evs = icmEV(alive.map(p => p.stack), PAYOUTS);
      const idx = alive.findIndex(p => p.isHero);
      return idx >= 0 ? evs[idx] : 0;
    };

    runner = new SessionRunner({
      table, coach, view, app, dock, heroSeat: 0,
      renderSide: r => {
        const lv = LEVELS[levelIdx];
        const hero = table.players[0];
        const bbs = hero.stack / lv.bb;
        return el('div', {},
          el('h3', {}, `Level ${levelIdx + 1} — ${lv.sb}/${lv.bb}${lv.ante ? ` (ante ${lv.ante})` : ''}`),
          el('div.small.muted', {}, `${HANDS_PER_LEVEL - handsAtLevel} hands to next level`),
          el('div.spacer'),
          el('div.session-stats', {},
            sstat(playersLeft(), 'Left'),
            sstat(playersLeft() === 4 ? 'BUBBLE' : (playersLeft() <= 3 ? 'ITM 💰' : '—'), 'Stage'),
            sstat(hero.stack > 0 ? `${bbs.toFixed(1)}bb` : '—', 'Your stack'),
            sstat(fmtChips(Math.round(heroICM()), '$'), 'ICM value'),
            sstat(r.counters.decisions ? Math.round(100 * r.counters.gradeSum / r.counters.decisions) + '%' : '—', 'Accuracy'),
            sstat(fmtChips(hero.stack, '$'), 'Chips')),
          bbs > 0 && bbs <= 14 ? el('p.small', { style: 'margin-top:8px;color:var(--warn)' },
            '⚠️ Push/fold zone — jam or fold, no limping around.') : null,
        );
      },
      beforeHand: () => {
        table.moveButton();
        const lv = LEVELS[levelIdx];
        table.sb = lv.sb; table.bb = lv.bb; table.ante = lv.ante;
      },
      onHandEnd: () => {
        // eliminations: assign finishing places (smaller start-of-hand stack busts lower)
        const busted = table.players.filter(p => p.stack === 0 && !p.eliminated && p.inHand);
        busted.sort((a, b) => (a.startStack || 0) - (b.startStack || 0));
        for (const p of busted) {
          p.eliminated = true;
          const place = playersLeft() + busted.filter(q => !q.eliminated).length + 1;
          p.finish = place;
          view.log(`${p.name} eliminated in ${place}${suffix(place)} place`);
          if (p.isHero) heroOut(place);
        }
        handsAtLevel++;
        if (handsAtLevel >= HANDS_PER_LEVEL && levelIdx < LEVELS.length - 1) {
          levelIdx++; handsAtLevel = 0;
          const lv = LEVELS[levelIdx];
          view.banner(`Blinds up: ${lv.sb}/${lv.bb}${lv.ante ? ' + ante' : ''}`, 2500);
          view.log(`— Level ${levelIdx + 1}: ${lv.sb}/${lv.bb}${lv.ante ? ` ante ${lv.ante}` : ''} —`);
        }
        if (!finished && playersLeft() === 1) {
          const champ = table.players.find(p => p.stack > 0);
          if (champ?.isHero) heroOut(1);
          else finishScreen(null);
        }
      },
      betweenHands: () => !finished && table.players[0].stack > 0 && playersLeft() > 1,
      onDead: () => {},
    });

    // remember start-of-hand stacks for elimination ordering
    const origStart = table.startHand.bind(table);
    table.startHand = () => { for (const p of table.players) p.startStack = p.stack; origStart(); };

    runner.loop();

    function heroOut(place) {
      if (finished) return;
      finished = true;
      const prize = place <= 3 ? PAYOUTS[place - 1] : 0;
      app.addSng({ t: Date.now(), finish: place, prize, buyin: BUYIN });
      setTimeout(() => finishScreen(place), 600);
    }

    function finishScreen(place) {
      runner?.stop();
      const prize = place && place <= 3 ? PAYOUTS[place - 1] : 0;
      const findings = runner?.sessionFindings().slice(0, 2) || [];
      modal(el('div', {},
        el('h2', {}, place === 1 ? '🏆 CHAMPION!' : place ? `${place}${suffix(place)} place` : 'Tournament over'),
        el('div.spacer'),
        place ? el('div.tile-row', {},
          el('div.tile', {}, el('div.v.num', {}, place), el('div.l', {}, 'Finish')),
          el('div.tile', {}, el('div.v.num', { style: prize ? 'color:#35c26f' : '' }, fmtChips(prize - BUYIN, '$')), el('div.l', {}, 'Net')),
          el('div.tile', {}, el('div.v.num', {},
            runner.counters.decisions ? Math.round(100 * runner.counters.gradeSum / runner.counters.decisions) + '%' : '—'),
            el('div.l', {}, 'Accuracy'))) : null,
        el('div.spacer'),
        el('p.small.muted', {}, place === 1
          ? 'El campeón de Mérida. Now do it with real chips.'
          : place && place <= 3 ? 'In the money — solid. Review the hand log for the close spots.'
          : place === 4 ? 'Bubble boy. Painful — check whether your late calls respected ICM.'
          : 'Short and sweet. Look at your knockout hand: was the money good when it went in?'),
        findings.length ? el('div', {},
          el('div.spacer'),
          el('h3', {}, '🩺 Work on next'),
          ...findings.map(f => el('p.small', { style: 'margin:6px 0' },
            el('b', {}, f.title), ` — ${f.detail}`)),
          el('p.small.muted', {}, 'Full breakdown on the Stats page → Coach\'s report.')) : null,
        el('div.spacer'),
        el('div.row', {},
          el('button.btn.primary', { onclick: () => { document.querySelector('.overlay')?.remove(); view?.destroy(); view = null; startTourney(); } }, 'Play again'),
          el('button.btn', { onclick: () => { document.querySelector('.overlay')?.remove(); view?.destroy(); view = null; renderSetup(); } }, 'Lobby')),
      ), { closable: false });
    }

    function quitTourney() {
      if (!finished && table.players[0].stack > 0) {
        const place = playersLeft();
        app.addSng({ t: Date.now(), finish: place, prize: place <= 3 ? PAYOUTS[place - 1] : 0, buyin: BUYIN, quit: true });
      }
      runner?.stop(); view?.destroy(); view = null;
      renderSetup();
    }
  }

  function sstat(v, l) {
    return el('div.sstat', {}, el('div.v.num', {}, String(v)), el('div.l', {}, l));
  }

  return () => { runner?.stop(); view?.destroy(); };
}

function suffix(n) { return n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'; }
