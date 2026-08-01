import { el, sleep, gradePill, fmtChips } from './components.js';
import { GRADE_META } from '../strategy/coach.js';
import { botDecide } from '../strategy/bots.js';
import { makeRecord, analyzePlay } from '../strategy/review.js';
import { sfx } from './sfx.js';
import { voice } from './voice.js';
import { quickRef } from './oddscalc.js';

const gradeOrder = g => GRADE_META[g]?.order ?? 0;

// Drives hands on a Table: bot pacing, hero prompts, coach feedback, dock updates.
export class SessionRunner {
  // opts: { table, coach, view, app, dock, heroSeat, renderSide, onHandStart, onHandEnd, beforeHand }
  constructor(opts) {
    Object.assign(this, opts);
    this.heroSeat = opts.heroSeat ?? 0;
    this.stopped = false;
    this.counters = { hands: 0, decisions: 0, gradeSum: 0, byGrade: {}, vpip: 0, pfr: 0 };
    this.mode = opts.mode || 'cash';
    this.sessionLogStart = (this.app.stats.playLog || []).length;
    this.nudged = new Set();
    this.buildDock();
  }

  sessionLog() { return (this.app.stats.playLog || []).slice(this.sessionLogStart); }

  sessionFindings() { return analyzePlay(this.sessionLog(), { window: 400 }).findings; }

  // once per session per pattern: point out what keeps happening, in the dock
  maybeNudge() {
    if (this.app.settings.coachMode === 'silent') return;
    for (const f of this.sessionFindings()) {
      if (this.nudged.has(f.id)) continue;
      this.nudged.add(f.id);
      this.say(el('div', {},
        el('div.headline', {}, `📋 Pattern spotted: ${f.title}`),
        el('div', {}, f.detail),
        el('div.small.muted', { style: 'margin-top:4px' },
          `Fix it: the ${({ rfi: 'Preflop Opens', vsraise: 'Facing a Raise', potodds: 'Pot Odds', postflop: 'Postflop Gym', pushfold: 'Push/Fold' })[f.drill]} drill + Theory ${f.theory ? '§' + f.theory : ''}.`),
      ), 'g-inaccuracy');
      break; // at most one new nudge per hand
    }
  }

  buildDock() {
    this.sideSlot = el('div');
    this.msgs = el('div.coach-body');
    this.dockEl = el('div.coach-dock', {},
      el('div.panel', {}, this.sideSlot),
      el('div.panel.grow', {},
        el('div.coach-head', {},
          el('div.coach-avatar', {}, '🎓'),
          el('div', {}, el('h3', {}, 'Coach'), el('div.small.muted', {}, 'watching every decision')),
        ),
        el('div.spacer'),
        this.msgs),
      el('details.panel', { open: '' },
        el('summary', {}, '🧮 Quick odds'),
        quickRef()));
    this.dock.append(this.dockEl);
    this.refreshSide();
  }

  refreshSide() {
    this.sideSlot.replaceChildren(this.renderSide ? this.renderSide(this) : '');
  }

  say(node, cls = '') {
    const wrap = el(`div.coach-msg${cls ? '.' + cls : ''}`, {}, node);
    this.msgs.prepend(wrap);
    while (this.msgs.children.length > 30) this.msgs.lastChild.remove();
    return wrap;
  }

  adviceNode(advice, prefix = 'Coach suggests') {
    const bestTxt = this.describeAction(advice.best);
    return el('div', {},
      el('div.headline', {}, `${prefix}: ${bestTxt}`),
      el('div', {}, advice.why.join(' ')),
      advice.nums?.equity !== undefined ? el('div.coach-nums', {},
        el('span.pill', {}, `equity ~${Math.round(advice.nums.equity * 100)}%`),
        advice.nums.required !== undefined ? el('span.pill', {}, `need ${Math.round(advice.nums.required * 100)}%`) : null,
        advice.nums.price !== undefined && advice.nums.required === undefined ? el('span.pill', {}, `price ${Math.round(advice.nums.price * 100)}%`) : null,
      ) : null);
  }

  describeAction(a) {
    if (!a) return '—';
    if (a.type === 'fold') return 'FOLD';
    if (a.type === 'check') return 'CHECK';
    if (a.type === 'call') return 'CALL';
    return `RAISE to ${fmtChips(a.to, this.view.cur)}`;
  }

  feedbackNode(g) {
    return el('div', {},
      el('div.headline', {}, `${GRADE_META[g.grade].icon} ${GRADE_META[g.grade].label}`,
        g.grade !== 'best' ? el('span.muted.small', {}, `  (coach: ${this.describeAction(g.advice.best)})`) : null),
      el('div', {}, g.text || g.advice.why.join(' ') || ''),
      g.grade !== 'best' && g.text ? el('div.small.muted', { style: 'margin-top:4px' }, g.advice.why.join(' ')) : null,
      g.evLoss ? el('div.small', { style: 'margin-top:4px;color:var(--serious)' },
        `≈ ${fmtChips(g.evLoss, this.view.cur)} EV given up`) : null);
  }

  async pause(ms) {
    const factor = this.app.settings.speed === 'fast' ? 0.35 : 1;
    await sleep(ms * factor);
  }

  popupGate(g) {
    const mode = this.app.settings.coachMode;
    const o = gradeOrder(g.grade);
    if (mode === 'silent') return false;
    if (mode === 'always') return o >= 2;
    return o >= 3; // mistakes: pop on mistake/blunder
  }

  async waitContinue(node) {
    // modal-style gate rendered into the action bar area
    return new Promise(res => {
      const btn = el('button.btn.primary', { onclick: () => res() }, 'Got it — continue');
      this.view.bar.replaceChildren(
        el('div', { style: 'width:100%' },
          el('div.coach-msg.g-' + node.gradeCls, {}, node.el),
          el('div.spacer'),
          btn));
    });
  }

  async playHand() {
    const { table, coach, view } = this;
    this.beforeHand?.();
    if (this.stopped) return false;
    table.startHand();
    if (table.handOver) return false;
    coach.startHand(table, this.heroSeat);
    this.counters.hands++;
    let cursor = 0;
    let heroVpip = false, heroPfr = false;
    view.log(`— Hand #${table.handNo} —`);
    view.consume(table, cursor); cursor = table.events.length;
    view.render(table, { heroSeat: this.heroSeat });
    this.onHandStart?.();
    this.refreshSide();

    while (!table.handOver && !this.stopped) {
      const actor = table.currentPlayer();
      if (!actor) break;
      // with voices on, let the previous announcement finish before the next action
      if (this.app.settings.voice) await voice.wait();
      if (this.stopped) return false;
      if (actor.seat === this.heroSeat) {
        const la = table.legalActions();
        const advice = coach.advise(table);
        if (this.app.settings.coachMode === 'always') {
          this.say(this.adviceNode(advice), 'g-fine');
        } else if (this.app.settings.coachMode === 'mistakes') {
          this.offerHint(advice);
        }
        sfx.yourTurn();
        let action;
        try { action = await view.requestHeroAction(table, la); }
        catch { return false; }
        if (this.stopped) return false;
        const g = coach.grade(table, advice, action);
        coach.recordDecision(table, advice, action, g);
        this.app.recordLeaks(g.tags);
        this.app.recordPlayDecision(makeRecord(advice, g, this.mode, table.bb));
        this.counters.decisions++;
        this.counters.gradeSum += gradeOrder(g.grade) <= 1 ? 1 : 0;
        this.counters.byGrade[g.grade] = (this.counters.byGrade[g.grade] || 0) + 1;
        if (table.street === 'preflop' && (action.type === 'call' || action.type === 'raise')) {
          heroVpip = true;
          if (action.type === 'raise') heroPfr = true;
        }
        table.act(action);
        coach.sync(table);
        if (this.app.settings.coachMode !== 'silent') {
          const cls = 'g-' + g.grade;
          this.say(this.feedbackNode(g), cls);
        }
        view.consume(table, cursor); cursor = table.events.length;
        view.render(table, { heroSeat: this.heroSeat });
        if (this.popupGate(g)) {
          sfx.alert(gradeOrder(g.grade) >= 3);
          await this.waitContinue({ el: this.feedbackNode(g), gradeCls: g.grade });
        }
      } else {
        view.setBarNote(this.app.settings.spanishTalk ? `${actor.name} está pensando…` : `${actor.name} is thinking…`);
        await this.pause(560 + Math.random() * 320);
        if (this.stopped) return false;
        const action = botDecide(table, actor.seat, this.rng);
        table.act(action);
        coach.sync(table);
        const evs = view.consume(table, cursor); cursor = table.events.length;
        view.render(table, { heroSeat: this.heroSeat });
        if (evs.some(e => e.t === 'street')) await this.pause(420);
      }
      this.refreshSide();
    }
    if (this.stopped) return false;

    if (heroVpip) this.counters.vpip++;
    if (heroPfr) this.counters.pfr++;
    view.consume(table, cursor); cursor = table.events.length;
    view.render(table, { heroSeat: this.heroSeat, showdown: true });
    if (this.app.settings.voice) await voice.wait(3000); // let the dealer call the winner

    // end-of-hand coach review (always available, even in silent mode)
    if (coach.handDecisions.length) {
      const worst = [...coach.handDecisions].sort((a, b) => gradeOrder(b.grade) - gradeOrder(a.grade))[0];
      const rows = coach.handDecisions.map(d =>
        el('div', { style: 'display:flex;gap:8px;align-items:baseline;padding:2px 0' },
          el('span.small.muted', { style: 'width:52px' }, d.street),
          gradePill(d.grade),
          el('span.small', {}, this.describeAction(d.action))));
      this.say(el('div', {},
        el('div.headline', {}, `Hand review — ${coach.handDecisions.length} decision${coach.handDecisions.length > 1 ? 's' : ''}`),
        ...rows,
        gradeOrder(worst.grade) >= 2 ? el('div.small', { style: 'margin-top:5px' }, worst.text || '') : null,
      ), 'g-' + worst.grade);
    }

    const winEv = table.events.find(e => e.t === 'win');
    if (winEv) view.banner(`${table.players[winEv.seat].name} wins ${fmtChips(winEv.amount, view.cur)}`, 2200);
    this.app.bumpHands();
    this.maybeNudge();
    this.onHandEnd?.();
    this.refreshSide();
    return true;
  }

  offerHint(advice) {
    const btn = el('button.btn.small', {
      onclick: () => { this.say(this.adviceNode(advice), 'g-fine'); btn.remove(); },
    }, '🎓 Ask coach');
    this.msgs.prepend(el('div', {}, btn));
    setTimeout(() => btn.parentElement?.remove?.(), 60_000);
    this._hintBtn?.remove?.();
    this._hintBtn = btn.parentElement;
  }

  async loop() {
    while (!this.stopped) {
      const played = await this.playHand().catch(() => false);
      if (this.stopped) break;
      if (!played) { this.onDead?.(); break; }
      if (this.app.settings.autoDeal) {
        view: {
          this.view.setBarNote('Next hand…');
        }
        await this.pause(2100);
      } else {
        await new Promise(res => {
          this.view.bar.replaceChildren(
            el('button.btn.primary.big', { onclick: res }, 'Deal next hand'));
        });
      }
      if (this.stopped) break;
      const cont = this.betweenHands?.();
      if (cont === false) break;
    }
  }

  stop() { this.stopped = true; }
}
