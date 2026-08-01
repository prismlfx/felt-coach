// Synthesized table sounds via WebAudio — no audio files, fully offline.
// Everything is short, quiet, and randomly detuned a little so it feels organic.
class Sfx {
  constructor() {
    this.enabled = true;
    this.ctx = null;
    this.played = 0; // scheduling counter (used by tests/QA)
  }

  setEnabled(on) { this.enabled = !!on; }

  // Create/resume the context. Must first run inside a user gesture (autoplay policy);
  // install() makes any click do that.
  ensure() {
    if (!this.enabled) return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!this.ctx) {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  install() {
    const warm = () => {
      this.ensure();
      if (this.ctx && this.ctx.state === 'running') document.removeEventListener('pointerdown', warm);
    };
    document.addEventListener('pointerdown', warm, { passive: true });
  }

  now() { return this.ctx.currentTime; }
  jit(x, spread = 0.08) { return x * (1 - spread + Math.random() * spread * 2); }

  noise(at, { dur = 0.1, freq = 2500, q = 1, gain = 0.5 }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = this.jit(freq);
    filt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filt).connect(g).connect(this.master);
    src.start(at, Math.random());
    src.stop(at + dur + 0.02);
  }

  tone(at, { freq = 440, dur = 0.1, type = 'sine', gain = 0.3, to = null }) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(this.jit(freq, 0.03), at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g).connect(this.master);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  play(fn) {
    if (!this.enabled) return;
    if (!this.ensure()) return;
    this.played++;
    fn(this.now() + 0.01);
  }

  // one card sliding/flicking
  swish(at, gain = 0.5, freq = 3000, dur = 0.11) {
    this.noise(at, { dur, freq, q: 0.8, gain });
  }

  // one chip hitting the stack
  chipClick(at, gain = 0.5) {
    this.noise(at, { dur: 0.035, freq: 5200, q: 6, gain });
    this.tone(at, { freq: 1900, dur: 0.05, type: 'triangle', gain: gain * 0.4 });
  }

  deal(cards = 4) {
    this.play(t => {
      for (let i = 0; i < Math.min(cards, 6); i++) this.swish(t + i * 0.07, 0.35);
    });
  }

  flip(cards = 1) {
    this.play(t => {
      for (let i = 0; i < cards; i++) this.swish(t + i * 0.11, 0.5, 3400, 0.09);
    });
  }

  fold() { this.play(t => this.swish(t, 0.22, 1700, 0.09)); }

  check() {
    this.play(t => {
      for (const dt of [0, 0.12]) {
        this.tone(t + dt, { freq: 130, dur: 0.06, gain: 0.55 });
        this.noise(t + dt, { dur: 0.04, freq: 420, q: 2, gain: 0.3 });
      }
    });
  }

  chips(count = 3, spacing = 0.05) {
    this.play(t => {
      for (let i = 0; i < count; i++) {
        this.chipClick(t + i * this.jit(spacing, 0.25), 0.32 + i * 0.03);
      }
    });
  }

  allIn() {
    this.play(t => {
      this.noise(t, { dur: 0.35, freq: 320, q: 0.7, gain: 0.25 }); // low push whoosh
      for (let i = 0; i < 8; i++) this.chipClick(t + 0.04 + i * 0.033, 0.28 + i * 0.02);
    });
  }

  winPot() { this.chips(5, 0.045); }

  winHero() {
    this.play(t => {
      for (let i = 0; i < 5; i++) this.chipClick(t + i * 0.045, 0.3);
      this.tone(t + 0.16, { freq: 660, dur: 0.16, gain: 0.3 });
      this.tone(t + 0.3, { freq: 880, dur: 0.28, gain: 0.28 });
    });
  }

  yourTurn() {
    this.play(t => {
      this.tone(t, { freq: 520, dur: 0.06, gain: 0.2 });
      this.tone(t + 0.08, { freq: 700, dur: 0.07, gain: 0.16 });
    });
  }

  // coach popup: gentle down-tone for mistakes; silence for praise (the felt should stay calm)
  alert(bad) {
    if (!bad) return;
    this.play(t => {
      this.tone(t, { freq: 230, dur: 0.12, type: 'triangle', gain: 0.25 });
      this.tone(t + 0.13, { freq: 172, dur: 0.16, type: 'triangle', gain: 0.25 });
    });
  }

  post() { this.play(t => this.chipClick(t, 0.2)); }
}

export const sfx = new Sfx();
