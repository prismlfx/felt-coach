// Table voices via the browser's built-in speech synthesis — offline, no files.
// Each seat gets a distinct voice/pitch; the dealer announces streets and winners.
class Voice {
  constructor() {
    this.enabled = false;
    this.lang = 'en';
    this.pool = [];
    this.spoken = 0; // counter for tests/QA
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.addEventListener?.('voiceschanged', () => this.refresh());
      this.refresh();
    }
  }

  refresh() {
    if (typeof speechSynthesis === 'undefined') return;
    const all = speechSynthesis.getVoices();
    const want = this.lang === 'es' ? ['es-MX', 'es-US', 'es'] : ['en-US', 'en-GB', 'en'];
    for (const pref of want) {
      this.pool = all.filter(v => v.lang.replace('_', '-').startsWith(pref));
      if (this.pool.length) break;
    }
    if (!this.pool.length) this.pool = all.slice(0, 6);
  }

  configure({ enabled, spanish }) {
    this.enabled = !!enabled;
    const lang = spanish ? 'es' : 'en';
    if (lang !== this.lang) { this.lang = lang; this.refresh(); }
  }

  say(text, { seat = null, dealer = false } = {}) {
    if (!this.enabled || typeof speechSynthesis === 'undefined') return;
    // keep the table from babbling over itself
    if (speechSynthesis.pending) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = this.lang === 'es' ? 'es-MX' : 'en-US';
    if (this.pool.length) {
      const idx = dealer ? 0 : 1 + ((seat ?? 0) % Math.max(1, this.pool.length - 1));
      u.voice = this.pool[idx % this.pool.length];
    }
    // seat-based pitch/rate variation so voices stay distinct even from a small pool
    u.pitch = dealer ? 1.0 : 0.75 + ((seat ?? 0) * 37 % 10) / 18;
    u.rate = dealer ? 1.05 : 1.0 + ((seat ?? 0) * 13 % 5) / 28;
    u.volume = 0.9;
    this.spoken++;
    speechSynthesis.speak(u);
  }

  action(seat, kind, amount, es) {
    const amt = amount != null ? String(Math.round(amount)) : '';
    const phrase = es
      ? { fold: 'me retiro', check: 'paso', call: `pago ${amt}`, bet: `apuesto ${amt}`, raise: `subo a ${amt}`, allin: 'all in' }[kind]
      : { fold: 'fold', check: 'check', call: `call ${amt}`, bet: `bet ${amt}`, raise: `raise to ${amt}`, allin: 'all in' }[kind];
    if (phrase) this.say(phrase, { seat });
  }

  dealer(text) { this.say(text, { dealer: true }); }

  get busy() {
    return this.enabled && typeof speechSynthesis !== 'undefined' &&
      (speechSynthesis.speaking || speechSynthesis.pending);
  }

  // Resolve when current speech finishes (capped so the game can never hang on it).
  async wait(maxMs = 2200) {
    if (!this.busy) return;
    const start = Date.now();
    while (this.busy && Date.now() - start < maxMs) {
      await new Promise(r => setTimeout(r, 90));
    }
  }

  stop() { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); }
}

export const voice = new Voice();
