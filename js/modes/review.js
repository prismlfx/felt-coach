// Hand-history review: import GGPoker exports, replay through the coach, get graded.
import { el, cardEl, fmtChips, gradePill } from '../ui/components.js';
import { parseGG } from '../import/gghh.js';
import { replayAll } from '../import/replay.js';
import { readZipTexts } from '../import/zip.js';
import { analyzePlay } from '../strategy/review.js';
import { GRADE_META } from '../strategy/coach.js';

const DRILL_NAMES = { rfi: 'Preflop Opens', vsraise: 'Facing a Raise', potodds: 'Pot Odds & Outs', postflop: 'Postflop Gym', boardscan: 'Board Scan', aheadbehind: 'Ahead or Behind?', pushfold: 'Push/Fold' };

export function render(c, app) {
  const results = el('div');
  const fileInput = el('input', {
    type: 'file', accept: '.txt,.zip', multiple: '',
    onchange: async e => {
      const texts = [];
      try {
        for (const f of e.target.files) {
          if (/\.zip$/i.test(f.name)) {
            const entries = await readZipTexts(await f.arrayBuffer());
            texts.push(...entries.map(x => x.text));
          } else {
            texts.push(await f.text());
          }
        }
      } catch (err) {
        results.replaceChildren(el('div.panel', {}, el('p', {}, '⚠️ Could not read file: ' + (err.message || err))));
        return;
      }
      analyze(texts);
    },
  });
  const pasteBox = el('textarea', {
    placeholder: '…or paste hand history text here', rows: 5,
    style: 'width:100%;background:var(--panel-2);color:var(--ink);border:1px solid var(--line);border-radius:8px;padding:10px;font-family:ui-monospace,monospace;font-size:12px',
  });

  c.append(
    el('h1', {}, '📼 Hand Review'),
    el('p.muted', {}, 'Feed the coach your real online hands (GGPoker format). Every decision you made gets replayed through the same grading you train against — everything stays on your machine.'),
    el('div.spacer'),
    el('div.panel', { style: 'max-width:720px' },
      el('h3', {}, 'Import'),
      el('div.spacer'),
      el('label.opt', {}, 'GG export (.zip or .txt, multiple OK) ', fileInput),
      el('div.spacer'),
      pasteBox,
      el('div.spacer'),
      el('div.row', {},
        el('button.btn.primary', { onclick: () => pasteBox.value.trim() && analyze([pasteBox.value]) }, 'Analyze pasted text'),
        el('span.small.muted', { style: 'align-self:center' }, 'GG: My Stats → Game History → download'))),
    el('div.spacer'),
    results);

  async function analyze(texts) {
    results.replaceChildren(el('div.panel', {}, el('p', {}, '🎓 Replaying your hands through the coach…')));
    await new Promise(r => setTimeout(r, 30)); // let the note paint
    let hands = [], unparsed = 0;
    for (const t of texts) {
      const p = parseGG(t);
      hands.push(...p.hands);
      unparsed += p.skipped;
    }
    if (!hands.length) {
      results.replaceChildren(el('div.panel', {}, el('p', {}, '⚠️ No hands found — is this a GGPoker text export?')));
      return;
    }
    let R;
    try { R = replayAll(hands); }
    catch (err) {
      results.replaceChildren(el('div.panel', {}, el('p', {}, '⚠️ Replay failed: ' + (err.message || err))));
      return;
    }
    const A = analyzePlay(R.records);
    const acc = R.decisions.length
      ? R.decisions.filter(d => GRADE_META[d.grade].order <= 1).length / R.decisions.length : null;
    const evLostBB = R.decisions.reduce((s, d) => s + (d.evLoss || 0) / d.bb, 0);
    const worst = [...R.decisions]
      .sort((a, b) => (GRADE_META[b.grade].order - GRADE_META[a.grade].order) || (b.evLoss / b.bb - a.evLoss / a.bb))
      .filter(d => GRADE_META[d.grade].order >= 2).slice(0, 6);

    results.replaceChildren(
      el('div.tile-row', {},
        tile(R.played, 'Hands', R.skipped ? `${R.skipped} skipped` : [...R.stakes].join(' · ')),
        tile((R.heroNet < 0 ? '-' : '') + '$' + Math.abs(R.heroNet / 100).toFixed(2), 'Net result', 'after rake',
          R.heroNet > 0 ? '#35c26f' : R.heroNet < 0 ? '#e66767' : null),
        tile(R.decisions.length, 'Decisions graded'),
        tile(acc !== null ? Math.round(acc * 100) + '%' : '—', 'Accuracy'),
        tile('~' + evLostBB.toFixed(1) + 'bb', 'EV given up'),
        tile(`${Math.round(100 * R.vpip / Math.max(1, R.played))}/${Math.round(100 * R.pfr / Math.max(1, R.played))}`, 'VPIP / PFR')),
      el('div.spacer'),

      el('div.panel', {},
        el('h3', {}, '🩺 What to work on'),
        el('div.spacer'),
        A.findings.length === 0
          ? el('p.muted', {}, 'No repeating leak patterns — clean session.')
          : el('div', {}, A.findings.slice(0, 5).map(f =>
            el('div', { style: 'padding:8px 0;border-bottom:1px solid rgba(255,255,255,.05)' },
              el('div', {}, el('b', {}, f.title), el('span.muted.small', {}, `  ·  ${f.count}×${f.evBB ? ` · ~${f.evBB}bb` : ''}`)),
              el('div.small', { style: 'color:var(--ink-2);margin:3px 0' }, f.detail),
              el('div.small', {}, 'Train it → ', el('span.report-link', {
                onclick: () => { app._drillTarget = f.drill; app.navigate('drills'); },
              }, DRILL_NAMES[f.drill] || f.drill))))),
        el('div.spacer'),
        el('table.table-plain', {},
          el('tr', {}, el('th', {}, 'Situation'), el('th', {}, 'Decisions'), el('th', {}, 'Accuracy')),
          ...A.categories.filter(x => x.n >= 2).map(x => el('tr', {},
            el('td', {}, x.label),
            el('td.num', {}, String(x.n)),
            el(`td.num${x.acc < 0.65 ? '.neg-delta' : ''}`, {}, Math.round(x.acc * 100) + '%'))))),
      el('div.spacer'),

      worst.length ? el('div.panel', {},
        el('h3', {}, 'Hands worth a second look'),
        el('div.spacer'),
        ...worst.map(d => el('div', { style: 'padding:10px 0;border-bottom:1px solid rgba(255,255,255,.05)' },
          el('div.row', { style: 'align-items:center;gap:10px' },
            gradePill(d.grade),
            el('b', {}, d.cls), el('span.muted.small', {}, `${d.pos} · ${d.street} · #${d.handId}`),
            d.hero ? el('span', { style: 'display:inline-flex;gap:3px' }, d.hero.map(x => cardEl(x, 'sm'))) : null,
            d.board.length ? el('span.muted.small', {}, 'on') : null,
            d.board.length ? el('span', { style: 'display:inline-flex;gap:3px' }, d.board.map(x => cardEl(x, 'sm'))) : null),
          mathLine(d),
          el('div.small', { style: 'margin-top:5px' },
            `You: ${d.action.type}${d.action.to ? ` to ${(d.action.to / d.bb).toFixed(1)}bb` : ''} · Coach: ${d.advice.best.type}${d.advice.best.to ? ` to ~${Math.round(d.advice.best.to / d.bb)}bb` : ''}${d.evLoss ? ` · ~${(d.evLoss / d.bb).toFixed(1)}bb given up` : ''}`),
          el('div.small.muted', { style: 'margin-top:3px' }, (d.text || d.advice.why.join(' ')).slice(0, 280))))) : null,
      el('div.spacer'),
      el('p.small.muted', {},
        `Analyzed locally — nothing leaves your machine, nothing is saved${unparsed ? ` · ${unparsed} hand${unparsed > 1 ? 's' : ''} couldn't be parsed` : ''}. ` +
        'Grading uses the same charts + equity math as the practice tables (online 6-max plays ~2.5bb opens; the coach\'s live-sizing bands accept both).'),
    );
  }

  function tile(v, l, sub, color) {
    return el('div.tile', {},
      el('div.v.num', { style: color ? `color:${color}` : '' }, String(v)),
      el('div.l', {}, l),
      sub ? el('div.sub', {}, sub) : null);
  }
}

// The numbers behind one graded decision, so the mistake's math is visible.
function mathLine(d) {
  const n = d.advice.nums || {};
  const bb = d.bb;
  const f = x => (x / bb).toFixed(1).replace(/\.0$/, '') + 'bb';
  const pctT = x => Math.round(x * 100) + '%';
  const parts = [];

  if (d.street === 'preflop' && (d.advice.facing === 'unopened' || d.advice.facing === 'limps')) {
    if (n.handPct !== undefined && n.chartPct !== undefined && n.chartPct > 0) {
      parts.push(`${d.cls} = top ${pctT(n.handPct)} of hands`);
      parts.push(`${d.pos} plays the top ${pctT(n.chartPct)}`);
      parts.push(n.handPct <= n.chartPct ? 'inside the range → raise' : 'outside → fold');
    }
  } else if ((n.toCall ?? 0) > 0) {
    const price = n.required ?? n.price ?? (n.toCall / (n.pot + n.toCall));
    let fracTxt = '';
    if (d.street !== 'preflop') {
      const before = n.pot - n.toCall;
      const frac = before > 0 ? n.toCall / before : 0;
      fracTxt = frac >= 0.85 ? ' (≈pot bet)' : frac >= 0.55 ? ' (≈⅔ pot)' : frac >= 0.4 ? ' (≈½ pot)' : frac >= 0.25 ? ' (≈⅓ pot)' : '';
    }
    parts.push(`pot ${f(n.pot)} incl. the bet · call ${f(n.toCall)}${fracTxt}`);
    parts.push(`price = ${f(n.toCall)} ÷ ${f(n.pot + n.toCall)} = ${pctT(price)}`);
    if (n.equity !== undefined) {
      const eq = n.realizable ?? n.equity;
      const diff = Math.round((eq - price) * 100);
      parts.push(`your equity ~${pctT(n.equity)}${n.realizable ? ` (→${pctT(n.realizable)} played OOP)` : ''}`);
      parts.push(diff >= 0 ? `${diff} points ahead → continue` : `${Math.abs(diff)} points short → fold`);
    }
  } else if (n.pot) {
    parts.push(`pot ${f(n.pot)} · checked to you`);
    if (n.equity !== undefined) parts.push(`your equity ~${pctT(n.equity)} vs their range`);
  }

  if (!parts.length) return null;
  return el('div.small', { style: 'margin-top:5px;color:var(--gold)' }, '🧮 ', parts.join('  ·  '));
}
