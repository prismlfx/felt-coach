import { el, fmtChips, modal } from '../ui/components.js';
import { TableView } from '../ui/table.js';
import { SessionRunner } from '../ui/runner.js';
import { Table } from '../engine/game.js';
import { Coach, GRADE_META } from '../strategy/coach.js';
import { LINEUPS, BOT_NAMES, ARCHETYPES } from '../strategy/bots.js';
import { SeatStats } from '../strategy/rangemodel.js';

const STAKES = [
  { sb: 25, bb: 25, label: '$25 / $25 (equal blinds)' },
  { sb: 25, bb: 50, label: '$25 / $50' },
  { sb: 20, bb: 40, label: '$20 / $40' },
  { sb: 50, bb: 100, label: '$50 / $100' },
];

const DEPTHS = [
  { key: 'capped', label: 'Capped table (everyone ~60–120bb)' },
  { key: 'uncapped', label: 'Uncapped (deep stacks, 200–400bb bullies)' },
];

export function render(c, app) {
  let runner = null, view = null;
  renderSetup();

  function renderSetup() {
    c.replaceChildren();
    let stakesIdx = 1, tableSize = 9, lineup = 'soft', depth = 'capped', heroBB = 100;
    const stakeSel = el('select', { onchange: e => stakesIdx = +e.target.value },
      STAKES.map((s, i) => { const o = el('option', { value: i }, s.label + ' MXN'); if (i === stakesIdx) o.selected = true; return o; }));
    const depthSel = el('select', { onchange: e => depth = e.target.value },
      DEPTHS.map(d => { const o = el('option', { value: d.key }, d.label); if (d.key === depth) o.selected = true; return o; }));
    const buyinSel = el('select', { onchange: e => heroBB = +e.target.value },
      [[100, '100bb (standard)'], [150, '150bb'], [200, '200bb'], [300, '300bb (deep)']].map(([v, l]) => {
        const o = el('option', { value: v }, l); if (v === heroBB) o.selected = true; return o;
      }));
    const sizeSel = el('select', { onchange: e => tableSize = +e.target.value },
      [[9, '9-handed (full ring, casino standard)'], [6, '6-handed']].map(([v, l]) => {
        const o = el('option', { value: v }, l); if (v === tableSize) o.selected = true; return o;
      }));
    const lineSel = el('select', { onchange: e => lineup = e.target.value },
      [['soft', 'Soft (limpy locals — typical Mérida)'], ['standard', 'Standard mix'], ['aggro', 'Aggressive (tough lineup)']].map(([v, l]) => {
        const o = el('option', { value: v }, l); if (v === lineup) o.selected = true; return o;
      }));
    c.append(
      el('h1', {}, '💵 Cash Game'),
      el('p.muted', {}, 'Sit down with 100bb. The coach grades every decision; leaks get logged. Leave whenever — it\'s a cash game.'),
      el('div.spacer'),
      el('div.panel', { style: 'max-width:560px' },
        el('label.opt', {}, 'Stakes ', stakeSel),
        el('label.opt', {}, 'Table ', sizeSel),
        el('label.opt', {}, 'Lineup ', lineSel),
        el('label.opt', {}, 'Table depth ', depthSel),
        el('label.opt', {}, 'Your buy-in ', buyinSel),
        el('div.spacer'),
        el('button.btn.primary.big', { onclick: () => startSession(STAKES[stakesIdx], tableSize, lineup, depth, heroBB) }, 'Take a seat')),
    );
  }

  function startSession(stakes, tableSize, lineupKey, depth = 'capped', heroBB = 100) {
    c.replaceChildren();
    const buyin = stakes.bb * heroBB;
    const baseline = stakes.bb * 100;
    let invested = buyin;
    const bots = LINEUPS[lineupKey].slice(0, tableSize - 1);
    const names = [...BOT_NAMES].sort(() => Math.random() - 0.5);
    const players = [{ name: 'You', stack: buyin, isHero: true }];
    const botStackBB = () => {
      if (depth !== 'uncapped') return 60 + Math.random() * 60;
      const r = Math.random();
      return r < 0.45 ? 60 + Math.random() * 60
        : r < 0.8 ? 120 + Math.random() * 130
        : 250 + Math.random() * 150; // the table bullies
    };
    bots.forEach((a, i) => players.push({
      name: names[i], archetype: a,
      stack: Math.round(stakes.bb * botStackBB()),
    }));
    const seatStats = new Map(players.map((_, i) => [i, new SeatStats()]));
    const table = new Table({ players, sb: stakes.sb, bb: stakes.bb, button: 1 + Math.floor(Math.random() * (tableSize - 1)) });
    table.players.forEach((p, i) => { p.baseStack = players[i].stack; });
    const coach = new Coach({ mode: 'cash', liveSizing: app.settings.liveSizing, seatStats });

    const head = el('div.row', { style: 'align-items:center;margin-bottom:12px' },
      el('button.btn', { onclick: () => endSession() }, '⬅ Leave table'),
      el('h2.grow', {}, `Cash ${stakes.label} MXN · ${tableSize}-max`),
      el('button.btn.small', {
        onclick: () => {
          const hero = table.players[0];
          if (!table.handOver) return;
          const top = buyin - hero.stack;
          if (top > 0) { hero.stack += top; invested += top; view.log(`You add on ${fmtChips(top, '$')}`); runner.refreshSide(); }
        },
      }, '➕ Top up'));
    const layout = el('div.game-layout');
    const left = el('div'), dock = el('div');
    layout.append(left, dock);
    c.append(head, layout);

    view = new TableView(left, { currency: '$', showBotStyles: app.settings.showBotStyles, spanish: app.settings.spanishTalk });

    const pnl = () => table.players[0].stack - invested;
    runner = new SessionRunner({
      table, coach, view, app, dock, heroSeat: 0,
      renderSide: r => el('div', {},
        el('h3', {}, 'Session'),
        el('div.spacer'),
        el('div.session-stats', {},
          stat(fmtChips(pnl(), '$'), 'P&L', pnl() >= 0 ? 'pos-delta' : 'neg-delta'),
          stat(r.counters.hands, 'Hands'),
          stat(r.counters.decisions ? Math.round(100 * r.counters.gradeSum / r.counters.decisions) + '%' : '—', 'Accuracy'),
          stat(r.counters.hands ? Math.round(100 * r.counters.vpip / r.counters.hands) + '%' : '—', 'VPIP'),
          stat(r.counters.hands ? Math.round(100 * r.counters.pfr / r.counters.hands) + '%' : '—', 'PFR'),
          stat(fmtChips(table.players[0].stack, '$'), 'Stack')),
      ),
      beforeHand: () => {
        table.moveButton();
        // bots re-load like live players do — back to their own preferred depth
        for (const p of table.players) {
          if (!p.isHero && p.stack < (p.baseStack || baseline) * 0.35) {
            p.stack = p.baseStack || baseline;
          }
        }
      },
      betweenHands: () => {
        const hero = table.players[0];
        if (hero.stack <= table.bb) {
          promptRebuy();
          return false;
        }
        return true;
      },
      onDead: () => {},
    });
    runner.loop();

    function promptRebuy() {
      const m = modal(el('div', {},
        el('h2', {}, 'Felted. 💸'),
        el('p.muted', {}, 'It happens to everyone. Rebuy and keep the session going, or take the lesson and walk.'),
        el('div.spacer'),
        el('div.row', {},
          el('button.btn.primary', {
            onclick: () => {
              table.players[0].stack = buyin; invested += buyin;
              m.close(); runner.loop();
            },
          }, `Rebuy ${fmtChips(buyin, '$')}`),
          el('button.btn', { onclick: () => { m.close(); endSession(); } }, 'End session'))), { closable: false });
    }

    function endSession() {
      runner?.stop();
      const hands = runner?.counters.hands || 0;
      if (hands > 0) {
        const acc = runner.counters.decisions ? runner.counters.gradeSum / runner.counters.decisions : null;
        app.addSession({
          t: Date.now(), hands, pnl: pnl(), stakes: stakes.label,
          tableSize, acc, byGrade: runner.counters.byGrade,
        });
        const worstGrades = Object.entries(runner.counters.byGrade)
          .filter(([g]) => GRADE_META[g].order >= 3).reduce((s, [, n]) => s + n, 0);
        const findings = runner.sessionFindings().slice(0, 2);
        modal(el('div', {},
          el('h2', {}, 'Session over'),
          el('div.spacer'),
          el('div.tile-row', {},
            el('div.tile', {}, el('div.v.num', { style: pnl() >= 0 ? 'color:#35c26f' : 'color:#e66767' }, fmtChips(pnl(), '$')), el('div.l', {}, 'Result')),
            el('div.tile', {}, el('div.v.num', {}, hands), el('div.l', {}, 'Hands')),
            el('div.tile', {}, el('div.v.num', {}, acc !== null ? Math.round(acc * 100) + '%' : '—'), el('div.l', {}, 'Accuracy')),
            el('div.tile', {}, el('div.v.num', {}, worstGrades), el('div.l', {}, 'Mistakes+'))),
          el('div.spacer'),
          findings.length ? el('div', {},
            el('h3', {}, '🩺 Work on next'),
            ...findings.map(f => el('p.small', { style: 'margin:6px 0' },
              el('b', {}, f.title), ` — ${f.detail}`)),
            el('p.small.muted', {}, 'Full breakdown on the Stats page → Coach\'s report.'),
            el('div.spacer')) : null,
          el('p.small.muted', {}, 'Judge yourself on decision accuracy, not short-term money — the money follows the decisions.'),
        ), { onClose: () => { view?.destroy(); view = null; renderSetup(); } });
      } else {
        view?.destroy(); view = null;
        renderSetup();
      }
    }
  }

  function stat(v, l, cls = '') {
    return el('div.sstat', {}, el(`div.v.num${cls ? '.' + cls : ''}`, {}, String(v)), el('div.l', {}, l));
  }

  return () => { runner?.stop(); view?.destroy(); };
}
