// Play-log analysis: turn graded decisions from real hands into a diagnosis —
// which situations leak, which patterns repeat, what to drill next.
import { GRADE_META } from './coach.js';

// Situation category for one graded decision (advice object from the coach).
export function categorize(advice) {
  if (advice.street === 'preflop') {
    const f = advice.facing;
    if (f === 'shove') return 'push-fold';
    if (advice.tags?.includes('shove-chart') || advice.tags?.includes('shove-error')) return 'push-fold';
    if (f === 'unopened' || f === 'limps') {
      return advice.nums?.effBB <= 14 ? 'push-fold' : 'open-spot';
    }
    if (f === 'open') return advice.pos === 'BB' ? 'blind-defense' : 'facing-raise';
    return 'vs-3bet'; // 3bet / 4bet
  }
  if ((advice.nums?.toCall ?? 0) === 0) {
    return advice.wasAggressor ? 'cbet-spot' : 'check-spot';
  }
  const d = advice.an?.draws;
  const hasDraw = d && (d.fd || d.oesd || d.gutshot);
  return hasDraw ? 'facing-bet-draw' : 'facing-bet-made';
}

export const CATEGORY_LABELS = {
  'open-spot': 'Unopened pots (open or fold)',
  'blind-defense': 'Blind defense',
  'facing-raise': 'Facing a raise',
  'vs-3bet': 'Facing 3-bets and 4-bets',
  'push-fold': 'Push/fold (short stack)',
  'cbet-spot': 'As the aggressor postflop',
  'check-spot': 'Checked to you postflop',
  'facing-bet-draw': 'Facing bets with a draw',
  'facing-bet-made': 'Facing bets with made hands',
};

// Build a compact log record. gradeObj from coach.grade; bb for EV conversion.
export function makeRecord(advice, gradeObj, mode, bb) {
  return {
    t: Date.now(), m: mode, s: advice.street, p: advice.pos,
    c: categorize(advice), g: gradeObj.grade, tg: gradeObj.tags || [],
    ev: Math.round(((gradeObj.evLoss || 0) / bb) * 10) / 10,
    a: gradeObj.action?.type, b: advice.best?.type,
  };
}

const ok = r => GRADE_META[r.g].order <= 1;
const bad = r => GRADE_META[r.g].order >= 3;
const sum = a => a.reduce((s, x) => s + x, 0);

// Pattern matchers: fire when the recent window shows a repeating leak.
// Each returns {count, evBB} or null.
const PATTERNS = [
  {
    id: 'fold-draws', min: 2, tag: 'tight-fold-draw',
    title: 'You fold good draws',
    detail: n => `${n}× folded a draw that had the right price. Draws are your license to play "mediocre" hands profitably — price them, don't dump them.`,
    drill: 'potodds', theory: 'semibluff',
  },
  {
    id: 'tight-pre', min: 3, tag: 'tight-fold-pre',
    title: 'Folding hands that belong in your range',
    detail: n => `${n}× folded standard opens/defends preflop. This is the too-tight leak — the charts widen you the profitable way.`,
    drill: 'rfi', theory: 'ranges',
  },
  {
    id: 'missed-value', min: 3, tag: 'missed-value',
    title: 'Leaving value on the table',
    detail: n => `${n}× checked hands that wanted to bet. At soft live tables, missed value bets are the single biggest winrate difference.`,
    drill: 'postflop', theory: 'value',
  },
  {
    id: 'fit-or-fold', min: 3, tag: 'fit-or-fold',
    title: 'Giving up as the aggressor',
    detail: n => `${n}× surrendered in spots that reward a c-bet or semi-bluff. Whoever fights for the 2-in-3 missed flops wins the game.`,
    drill: 'postflop', theory: 'cbet',
  },
  {
    id: 'station', min: 3, tag: 'station-call',
    title: 'Loose calls without the price',
    detail: n => `${n}× called with too little equity. Loosening up must come from raises and position — not calls. This is the bad deviation.`,
    drill: 'potodds', theory: 'leak',
  },
  {
    id: 'limp', min: 2, tag: 'limp',
    title: 'Open-limping',
    detail: n => `${n}× limped in first. Raise or fold — limping caps your range and invites the whole table in.`,
    drill: 'rfi', theory: 'ranges',
  },
  {
    id: 'passive-premium', min: 3, tag: 'passive',
    title: 'Playing strong hands passively',
    detail: n => `${n}× called/checked where raising is clearly stronger. Build pots while you're ahead.`,
    drill: 'vsraise', theory: 'value',
  },
  {
    id: 'sizing', min: 3, tag: 'size',
    title: 'Bet sizing is off',
    detail: n => `${n}× right idea, wrong amount. Small on dry boards, big on wet, bigger vs limpers — sizes are part of the weapon.`,
    drill: 'postflop', theory: 'cbet',
  },
  {
    id: 'pushfold', min: 2, tag: 'shove-error',
    title: 'Push/fold chart deviations',
    detail: n => `${n}× off the Nash charts when short. Short-stack play is solved — memorize, don't improvise.`,
    drill: 'pushfold', theory: 'tourney',
  },
  {
    id: 'icm', min: 1, tag: 'icm', requireBad: true,
    title: 'ICM discipline near the bubble',
    detail: n => `${n}× took on tournament risk the payout math doesn't justify. Chips you lose are worth more than chips you win.`,
    drill: 'pushfold', theory: 'icm',
  },
];

// Analyze a slice of play-log records.
export function analyzePlay(log, { window = 300 } = {}) {
  const recent = log.slice(-window);
  const findings = [];

  for (const p of PATTERNS) {
    const hits = recent.filter(r => r.tg.includes(p.tag) && (!p.requireBad || bad(r)));
    if (hits.length >= p.min) {
      findings.push({
        id: p.id, title: p.title, detail: p.detail(hits.length),
        count: hits.length, evBB: Math.round(sum(hits.map(h => h.ev || 0)) * 10) / 10,
        drill: p.drill, theory: p.theory,
      });
    }
  }

  // category table: worst first (needs a few reps to be meaningful)
  const catMap = new Map();
  for (const r of recent) {
    const c = catMap.get(r.c) || { cat: r.c, n: 0, okN: 0, evBB: 0, mistakes: 0 };
    c.n++; if (ok(r)) c.okN++; if (bad(r)) c.mistakes++;
    c.evBB += r.ev || 0;
    catMap.set(r.c, c);
  }
  const categories = [...catMap.values()]
    .map(c => ({ ...c, acc: c.n ? c.okN / c.n : 0, evBB: Math.round(c.evBB * 10) / 10, label: CATEGORY_LABELS[c.cat] || c.cat }))
    .sort((a, b) => (a.acc - b.acc) || (b.evBB - a.evBB));

  // weakest meaningful category becomes a finding too
  const weak = categories.find(c => c.n >= 6 && c.acc < 0.65);
  if (weak && !findings.some(f => f.count >= weak.n - weak.okN)) {
    const catDrill = {
      'open-spot': 'rfi', 'blind-defense': 'vsraise', 'facing-raise': 'vsraise',
      'vs-3bet': 'vsraise', 'push-fold': 'pushfold', 'cbet-spot': 'postflop',
      'check-spot': 'postflop', 'facing-bet-draw': 'potodds', 'facing-bet-made': 'potodds',
    };
    findings.push({
      id: 'weak-' + weak.cat, title: `Weak spot: ${weak.label.toLowerCase()}`,
      detail: `${Math.round(weak.acc * 100)}% accuracy over ${weak.n} decisions there${weak.evBB ? ` (~${weak.evBB}bb given up)` : ''}. Focused reps will close this fastest.`,
      count: weak.n - weak.okN, evBB: weak.evBB, drill: catDrill[weak.cat] || 'postflop', theory: 'leak',
    });
  }

  findings.sort((a, b) => (b.evBB - a.evBB) || (b.count - a.count));

  // trend: last 60 vs previous 60
  let trend = null;
  if (log.length >= 120) {
    const last = log.slice(-60), prev = log.slice(-120, -60);
    const accOf = a => a.filter(ok).length / a.length;
    trend = { recent: accOf(last), prior: accOf(prev) };
  }

  return {
    findings,
    categories,
    trend,
    total: recent.length,
    mistakes: recent.filter(bad).length,
    acc: recent.length ? recent.filter(ok).length / recent.length : null,
  };
}
