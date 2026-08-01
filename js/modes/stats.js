import { el, fmtChips, meter, modal } from '../ui/components.js';
import { TAG_INFO } from '../strategy/coach.js';
import { analyzePlay } from '../strategy/review.js';

const DRILL_NAMES = {
  rfi: 'Preflop Opens', vsraise: 'Facing a Raise', potodds: 'Pot Odds & Outs',
  postflop: 'Postflop Gym', boardscan: 'Board Scan', aheadbehind: 'Ahead or Behind?', pushfold: 'Push/Fold',
};

const THEORY_NAMES = {
  leak: '1 · Why tight-passive loses', ranges: '2 · Ranges & position', potodds: '3 · Pot odds',
  rangeequity: '4 · Equity vs a range', cbet: '5 · C-betting', semibluff: '6 · Semi-bluffing',
  value: '7 · Value betting', bluff: '8 · Bluffing discipline', tourney: '9 · Stack depth',
  icm: '10 · ICM', live: '11 · Live craft',
};

export function render(c, app) {
  const st = app.stats;
  const allAttempts = Object.values(st.drills).flatMap(d => d.attempts);
  const recent = allAttempts.slice(-200);
  const overallAcc = recent.length ? recent.reduce((s, a) => s + a.ok, 0) / recent.length : null;
  const totalPnl = st.sessions.reduce((s, x) => s + x.pnl, 0);
  const sngNet = st.sng.reduce((s, x) => s + (x.prize - x.buyin), 0);
  const leaks = Object.entries(st.leaks).sort((a, b) => b[1] - a[1]);
  const maxLeak = leaks[0]?.[1] || 1;

  c.append(
    el('h1', {}, '📈 Stats'),
    el('p.muted', {}, 'Decision quality first — money follows. Leak counts should trend toward zero as the habits rewire.'),
    el('div.spacer'),
    el('div.tile-row', {},
      tile(st.handsPlayed, 'Hands played'),
      tile(allAttempts.length, 'Drill reps'),
      tile(overallAcc !== null ? Math.round(overallAcc * 100) + '%' : '—', 'Drill accuracy', 'last 200'),
      tile(fmtChips(totalPnl, '$'), 'Cash P&L', `${st.sessions.length} session${st.sessions.length === 1 ? '' : 's'}`,
        totalPnl > 0 ? '#35c26f' : totalPnl < 0 ? '#e66767' : null),
      tile(fmtChips(sngNet, '$'), 'SNG net', `${st.sng.length} played`,
        sngNet > 0 ? '#35c26f' : sngNet < 0 ? '#e66767' : null)),
    el('div.spacer'),
    coachReport(),
    el('div.spacer'),

    el('div.row', {},
      el('div.panel.grow', { style: 'min-width:320px' },
        el('h3', {}, 'Drill accuracy', el('span.muted.small', {}, ' — recent 60 reps each')),
        el('div.spacer'),
        ...Object.entries(DRILL_NAMES).map(([id, name]) => {
          const a = st.drills[id]?.attempts || [];
          const r = a.slice(-60);
          const acc = r.length ? (r.reduce((s, x) => s + x.ok, 0) / r.length) * 100 : null;
          return el('div', { style: 'padding:5px 0' },
            acc === null
              ? el('div.meter', {}, el('div.small.muted', { style: 'width:130px' }, name), el('div.small.muted', {}, 'no reps yet'))
              : meter(acc, name));
        }),
        el('p.small.muted', { style: 'margin-top:10px' }, 'Target: 90%+ on Opens and Push/Fold (pure chart recall), 75%+ on the judgment drills.')),

      el('div.panel.grow', { style: 'min-width:320px' },
        el('h3', {}, 'Leak counter', el('span.muted.small', {}, ' — from play + drills')),
        el('div.spacer'),
        leaks.length === 0 ? el('p.muted', {}, 'Nothing logged yet. Go make some well-documented mistakes.') :
          el('div', {}, leaks.slice(0, 9).map(([tag, n]) =>
            el('div.leak-row', {},
              el('b', {}, tag),
              el('div.track', { style: 'height:10px;border-radius:5px;background:#23262a;overflow:hidden' },
                el('div.fill', { style: `width:${Math.round(100 * n / maxLeak)}%;height:100%;background:var(--viz);border-radius:5px` })),
              el('span.num.small', {}, String(n)))),
          ),
        leaks[0] ? el('p.small.muted', { style: 'margin-top:10px' }, `Biggest leak: ${leaks[0][0]} — ${TAG_INFO[leaks[0][0]] || ''}`) : null)),
    el('div.spacer'),

    el('div.row', {},
      el('div.panel.grow', {},
        el('h3', {}, 'Cash sessions'),
        el('div.spacer'),
        st.sessions.length === 0 ? el('p.muted', {}, 'No sessions yet.') :
          sessionsTable(st.sessions.slice(-12).reverse())),
      el('div.panel.grow', {},
        el('h3', {}, 'Tournament finishes'),
        el('div.spacer'),
        st.sng.length === 0 ? el('p.muted', {}, 'No tournaments yet.') : sngSummary(st.sng))),
    el('div.spacer'),

    el('div.panel', {},
      el('h3', {}, 'Backup'),
      el('div.spacer'),
      el('div.row', {},
        el('button.btn', { onclick: exportJson }, '⬇ Export progress'),
        el('button.btn', { onclick: importJson }, '⬆ Import progress'))),
  );

  function tile(v, l, sub, color) {
    return el('div.tile', {},
      el('div.v.num', { style: color ? `color:${color}` : '' }, String(v)),
      el('div.l', {}, l),
      sub ? el('div.sub', {}, sub) : null);
  }

  // What the coach saw in your cash/tournament play, distilled into work items.
  function coachReport() {
    const log = st.playLog || [];
    const panel = el('div.panel');
    panel.append(el('h3', {}, '🩺 Coach\'s report', el('span.muted.small', {}, ' — from your cash & tournament decisions')));
    if (log.length < 15) {
      panel.append(el('div.spacer'), el('p.muted', {},
        `Play more live-fire hands and the coach will diagnose exactly what to work on. (${log.length}/15 graded decisions so far — cash and tournament hands both count.)`));
      return panel;
    }
    const R = analyzePlay(log);
    const jumpDrill = id => el('span.report-link', {
      onclick: () => { app._drillTarget = id; app.navigate('drills'); },
    }, DRILL_NAMES[id] || id);
    const jumpTheory = id => el('span.report-link', {
      onclick: () => { app._theoryTarget = id; app.navigate('theory'); },
    }, THEORY_NAMES[id] || id);

    const trendChip = R.trend
      ? el('span.pill', {
          style: R.trend.recent >= R.trend.prior ? 'color:#35c26f' : 'color:var(--serious)',
        }, R.trend.recent >= R.trend.prior
          ? `📈 improving: ${Math.round(R.trend.prior * 100)}% → ${Math.round(R.trend.recent * 100)}%`
          : `📉 slipping: ${Math.round(R.trend.prior * 100)}% → ${Math.round(R.trend.recent * 100)}%`)
      : null;

    panel.append(
      el('div.spacer'),
      el('div.row', { style: 'align-items:center' },
        el('span.pill', {}, `${R.total} decisions analyzed`),
        el('span.pill', {}, `${Math.round((R.acc ?? 0) * 100)}% accurate`),
        trendChip),
      el('div.spacer'));

    if (!R.findings.length) {
      panel.append(el('p.muted', {}, 'No repeating leak patterns in your recent play. Keep the volume up — and tighten the screws with drills.'));
    } else {
      for (const f of R.findings.slice(0, 4)) {
        panel.append(el('div', { style: 'padding:9px 0;border-bottom:1px solid rgba(255,255,255,.05)' },
          el('div', {}, el('b', {}, f.title),
            el('span.muted.small', {}, `  ·  ${f.count}× ${f.evBB ? `· ~${f.evBB}bb given up` : ''}`)),
          el('div.small', { style: 'color:var(--ink-2);margin:3px 0' }, f.detail),
          el('div.small', {}, 'Work on it → ', jumpDrill(f.drill), '  ·  ', jumpTheory(f.theory))));
      }
    }

    const cats = R.categories.filter(x => x.n >= 4);
    if (cats.length) {
      panel.append(el('div.spacer'),
        el('table.table-plain', {},
          el('tr', {}, el('th', {}, 'Situation'), el('th', {}, 'Decisions'), el('th', {}, 'Accuracy'), el('th', {}, 'EV given up')),
          ...cats.map(x => el('tr', {},
            el('td', {}, x.label),
            el('td.num', {}, String(x.n)),
            el(`td.num${x.acc < 0.65 ? '.neg-delta' : ''}`, {}, Math.round(x.acc * 100) + '%'),
            el('td.num', {}, x.evBB ? `~${x.evBB}bb` : '—')))));
    }
    return panel;
  }

  function sessionsTable(rows) {
    return el('table.table-plain', {},
      el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Stakes'), el('th', {}, 'Hands'), el('th', {}, 'Accuracy'), el('th', {}, 'Result')),
      ...rows.map(s => el('tr', {},
        el('td', {}, new Date(s.t).toLocaleDateString()),
        el('td', {}, s.stakes),
        el('td.num', {}, String(s.hands)),
        el('td.num', {}, s.acc !== null && s.acc !== undefined ? Math.round(s.acc * 100) + '%' : '—'),
        el(`td.num.${s.pnl >= 0 ? 'pos-delta' : 'neg-delta'}`, {}, fmtChips(s.pnl, '$')))));
  }

  function sngSummary(sng) {
    const counts = new Array(9).fill(0);
    for (const r of sng) if (r.finish >= 1 && r.finish <= 9) counts[r.finish - 1]++;
    const max = Math.max(...counts, 1);
    const itm = sng.filter(r => r.finish <= 3).length;
    return el('div', {},
      el('p.small.muted', {}, `ITM rate: ${Math.round(100 * itm / sng.length)}% (top 3 of 9 pays; break-even needs ~33% with flat-ish finishes)`),
      el('div.spacer'),
      ...counts.map((n, i) => el('div.leak-row', { style: 'grid-template-columns:44px 1fr 30px' },
        el('b', {}, `${i + 1}${['st', 'nd', 'rd'][i] || 'th'}`),
        el('div', { style: 'height:10px;border-radius:5px;background:#23262a;overflow:hidden' },
          el('div', { style: `width:${Math.round(100 * n / max)}%;height:100%;background:var(--viz);border-radius:5px` })),
        el('span.num.small', {}, String(n)))));
  }

  function exportJson() {
    const blob = new Blob([JSON.stringify(app.stats, null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'feltcoach-progress.json' });
    document.body.append(a); a.click(); a.remove();
  }
  function importJson() {
    const input = el('input', {
      type: 'file', accept: '.json',
      onchange: async e => {
        try {
          const data = JSON.parse(await e.target.files[0].text());
          if (!data.drills || !data.leaks) throw new Error('not a Felt Coach export');
          app.stats = data; app.saveStats(); location.reload();
        } catch (err) {
          modal(el('div', {}, el('h2', {}, 'Import failed'), el('p.muted', {}, String(err.message || err))));
        }
      },
    });
    input.click();
  }
}
