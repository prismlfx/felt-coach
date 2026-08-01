import { el, fmtChips, modal } from './ui/components.js';
import { sfx } from './ui/sfx.js';
import { voice } from './ui/voice.js';
import { TAG_INFO } from './strategy/coach.js';
import { analyzePlay } from './strategy/review.js';
import * as drills from './modes/drills.js';
import * as cash from './modes/cash.js';
import * as tourney from './modes/tourney.js';
import * as theory from './modes/theory.js';
import * as stats from './modes/stats.js';
import * as review from './modes/review.js';

const SETTINGS_KEY = 'feltcoach.settings';
const STATS_KEY = 'feltcoach.stats';

const defaultSettings = {
  coachMode: 'mistakes',   // 'always' | 'mistakes' | 'silent'
  showBotStyles: true,
  fourColor: true,
  liveSizing: true,
  autoDeal: true,
  speed: 'normal',         // 'normal' | 'fast'
  sound: true,
  spanishTalk: false,      // Mérida mode: table actions en español
  voice: false,            // TTS: bots + dealer announce actions
};

function load(key, fallback) {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }; }
  catch { return { ...fallback }; }
}

const app = {
  settings: load(SETTINGS_KEY, defaultSettings),
  stats: load(STATS_KEY, { drills: {}, leaks: {}, sessions: [], sng: [], handsPlayed: 0, playLog: [] }),
  currency: '$',
  saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings)); applySettings(); },
  saveStats() { localStorage.setItem(STATS_KEY, JSON.stringify(this.stats)); },
  recordDrill(id, ok, grade) {
    const d = this.stats.drills[id] || (this.stats.drills[id] = { attempts: [] });
    d.attempts.push({ t: Date.now(), ok: ok ? 1 : 0, g: grade });
    if (d.attempts.length > 600) d.attempts.splice(0, d.attempts.length - 600);
    this.saveStats();
  },
  recordLeaks(tags) {
    let hit = false;
    for (const t of tags || []) {
      if (!TAG_INFO[t]) continue;
      this.stats.leaks[t] = (this.stats.leaks[t] || 0) + 1;
      hit = true;
    }
    if (hit) this.saveStats();
  },
  recordPlayDecision(rec) {
    const log = this.stats.playLog || (this.stats.playLog = []);
    log.push(rec);
    if (log.length > 1500) log.splice(0, log.length - 1500);
    this.saveStats();
  },
  addSession(s) { this.stats.sessions.push(s); this.saveStats(); },
  addSng(r) { this.stats.sng.push(r); this.saveStats(); },
  bumpHands(n = 1) { this.stats.handsPlayed += n; this.saveStats(); },
  navigate,
};

function applySettings() {
  document.documentElement.toggleAttribute('data-twocolor', !app.settings.fourColor);
  if (!app.settings.fourColor) document.documentElement.setAttribute('data-twocolor', '1');
  else document.documentElement.removeAttribute('data-twocolor');
  sfx.setEnabled(app.settings.sound !== false);
  voice.configure({ enabled: app.settings.voice, spanish: app.settings.spanishTalk });
}

const viewEl = document.getElementById('view');
let cleanup = null;

const views = {
  home: renderHome,
  drills: (c) => drills.render(c, app),
  cash: (c) => cash.render(c, app),
  tourney: (c) => tourney.render(c, app),
  theory: (c) => theory.render(c, app),
  stats: (c) => stats.render(c, app),
  review: (c) => review.render(c, app),
  settings: renderSettings,
};

function navigate(name) {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  viewEl.replaceChildren();
  document.querySelectorAll('.nav-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.view === name));
  cleanup = views[name]?.(viewEl) || null;
  location.hash = name;
}

document.querySelectorAll('.nav-btn').forEach(b =>
  b.addEventListener('click', () => navigate(b.dataset.view)));

// ---------------- home ----------------
function drillAccuracy(id, lastN = 60) {
  const a = app.stats.drills[id]?.attempts || [];
  if (!a.length) return null;
  const recent = a.slice(-lastN);
  return recent.reduce((s, x) => s + x.ok, 0) / recent.length;
}

function renderHome(c) {
  const leaks = Object.entries(app.stats.leaks).sort((a, b) => b[1] - a[1]);
  const topLeak = leaks[0];
  const drillIds = [['rfi', 'Preflop Opens'], ['vsraise', 'Facing a Raise'], ['potodds', 'Pot Odds & Outs'], ['postflop', 'Postflop Gym'], ['boardscan', 'Board Scan'], ['aheadbehind', 'Ahead or Behind?'], ['pushfold', 'Push/Fold']];
  let weakest = null;
  for (const [id, name] of drillIds) {
    const acc = drillAccuracy(id);
    if (acc === null) { weakest = { id, name, acc: null }; break; }
    if (!weakest || acc < weakest.acc) weakest = { id, name, acc };
  }

  c.append(
    el('div.hero-banner', {},
      el('h1', {}, 'Buenos días, crack. 🃏'),
      el('p.muted', { style: 'margin-top:6px;max-width:640px' },
        'Your training camp for Mérida cash games and tournaments. Charts first, drills to make them automatic, then live-fire hands with the coach watching every decision.'),
      el('div.spacer'),
      el('div.row', {},
        el('button.btn.primary.big', { onclick: () => navigate('drills') },
          weakest?.acc === null ? `🎯 Start training: ${weakest.name}`
            : weakest ? `🎯 Today's focus: ${weakest.name} (${Math.round(weakest.acc * 100)}%)`
            : '🎯 Start drilling'),
        el('button.btn.big', { onclick: () => navigate('cash') }, '💵 Sit at a cash table'),
        el('button.btn.big', { onclick: () => navigate('tourney') }, '🏆 Play a tournament')),
      playFocus() || (topLeak ? el('p.small', { style: 'margin-top:14px' },
        el('span.pill.grade-mistake', {}, `Top leak: ${topLeak[0]} ×${topLeak[1]}`),
        el('span.muted', {}, ' — ' + (TAG_INFO[topLeak[0]] || ''))) : null),
    ),
    el('div.spacer'),
    el('div.mode-cards', {},
      homeCard('🎯', 'Drills', 'Fast reps on ranges, pot odds, c-bets, draws and push/fold — instant grading with the charts.', 'drills'),
      homeCard('💵', 'Cash Game', '6- or 9-handed vs realistic live-pool bots. Coach flags mistakes and quantifies them.', 'cash'),
      homeCard('🏆', 'Tournament', '9-man sit & go: rising blinds, antes, push/fold spots, ICM pressure at the bubble.', 'tourney'),
      homeCard('📚', 'Theory', 'The nuts and bolts: why tight-passive loses, semi-bluff math, sizing, ICM, bankroll.', 'theory'),
      homeCard('📈', 'Stats', 'Accuracy trends, leak counter, session results. Watch the fit-or-fold habit die.', 'stats'),
    ),
    el('div.spacer'),
    el('div.panel.small.muted', {},
      'Coach = GTO-baseline charts + live equity math + sound exploit adjustments for soft live games. It is not a solver — borderline spots are graded leniently on purpose. Play volume, read the whys, and the leaks close.'),
  );
}

// top finding from real play, shown on the home banner once there's enough data
function playFocus() {
  const log = app.stats.playLog || [];
  if (log.length < 20) return null;
  const f = analyzePlay(log).findings[0];
  if (!f) return null;
  return el('p.small', { style: 'margin-top:14px' },
    el('span.pill.grade-mistake', {}, `🩺 From your play: ${f.title}`),
    el('span.muted', {}, ` — ${f.count}× recently. `),
    el('span.report-link', {
      onclick: () => { app._drillTarget = f.drill; navigate('drills'); },
    }, 'Drill it now'));
}

function homeCard(emoji, title, desc, view) {
  return el('div.panel.drill-card', { onclick: () => navigate(view) },
    el('div.emoji', {}, emoji),
    el('h3', {}, title),
    el('p.small.muted', { style: 'margin-top:5px' }, desc));
}

// ---------------- settings ----------------
function renderSettings(c) {
  const s = app.settings;
  const sel = (key, options) => {
    const e = el('select', {
      onchange: ev => { s[key] = ev.target.value; app.saveSettings(); },
    }, options.map(([v, label]) => {
      const o = el('option', { value: v }, label);
      if (s[key] === v) o.selected = true;
      return o;
    }));
    return e;
  };
  const chk = (key, label, hint) => el('label.opt', {},
    (() => {
      const i = el('input', { type: 'checkbox', onchange: ev => { s[key] = ev.target.checked; app.saveSettings(); } });
      i.checked = !!s[key];
      return i;
    })(),
    el('span', {}, label, hint ? el('span.muted.small', {}, ` — ${hint}`) : null));

  c.append(
    el('h1', {}, 'Settings'),
    el('div.spacer'),
    el('div.panel', { style: 'max-width:640px' },
      el('h3', {}, 'Coach'),
      el('label.opt', {}, 'When does the coach speak up? ',
        sel('coachMode', [
          ['always', 'Every decision (training wheels)'],
          ['mistakes', 'Only on mistakes (recommended)'],
          ['silent', 'Silent until hand review (exam mode)'],
        ])),
      el('div.spacer'),
      el('h3', {}, 'Table'),
      chk('showBotStyles', 'Show opponent style labels', 'turn off to practice profiling players yourself'),
      chk('fourColor', 'Four-color deck'),
      chk('sound', 'Table sounds', 'cards, chips, knocks and win chimes — synthesized, no files'),
      chk('spanishTalk', 'Spanish table talk (Mérida mode)', 'buttons, log and showdowns use casino Spanish: paso, pago, subo, tercia, bote…'),
      chk('voice', 'Table voices (TTS)', 'bots and dealer announce actions out loud using your system voices — great with Spanish on'),
      chk('liveSizing', 'Live-game sizing (3bb opens)', 'off = online-style 2.5bb'),
      chk('autoDeal', 'Auto-deal next hand'),
      el('label.opt', {}, 'Game speed ', sel('speed', [['normal', 'Normal'], ['fast', 'Fast']])),
      el('div.spacer'),
      el('h3', {}, 'Danger zone'),
      el('button.btn.danger', {
        onclick: () => {
          modal(el('div', {},
            el('h2', {}, 'Reset all progress?'),
            el('p.muted', {}, 'Drill history, leak counters, and session records will be wiped. Settings stay.'),
            el('div.spacer'),
            el('button.btn.danger', {
              onclick: () => { app.stats = { drills: {}, leaks: {}, sessions: [], sng: [], handsPlayed: 0 }; app.saveStats(); location.reload(); },
            }, 'Yes, wipe it')));
        },
      }, 'Reset progress…')),
  );
}

applySettings();
sfx.install();
const initial = location.hash.replace('#', '');
navigate(views[initial] ? initial : 'home');
