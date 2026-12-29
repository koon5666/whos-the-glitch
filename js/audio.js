// Tiny synthesized sound effects (no files). Starts on the first click.

export class Sound {
  constructor() {
    this.ctx = null;
    try { this.muted = localStorage.getItem('wtg.muted') === '1'; } catch { this.muted = false; }
  }
  start() {
    try {
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch { this.ctx = null; }
  }
  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('wtg.muted', m ? '1' : '0'); } catch { /* private mode */ }
  }
  tone(freq, dur, { type = 'sine', vol = 0.12, slide = 0, delay = 0 } = {}) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(c.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, { vol = 0.1, freq = 1200, delay = 0 } = {}) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const t = c.currentTime + delay;
    const buf = c.createBuffer(1, Math.ceil(c.sampleRate * dur), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'bandpass'; f.frequency.value = freq;
    g.gain.value = vol;
    src.buffer = buf; src.connect(f); f.connect(g); g.connect(c.destination);
    src.start(t);
  }
  play(name) {
    switch (name) {
      case 'click': this.tone(660, 0.06, { type: 'triangle', vol: 0.07 }); break;
      case 'good': this.tone(880, 0.09, { type: 'triangle', vol: 0.09 }); break;
      case 'bad': this.tone(220, 0.16, { type: 'square', vol: 0.05, slide: 0.7 }); break;
      case 'done': case 'task': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.16, { type: 'triangle', vol: 0.09, delay: i * 0.08 })); break;
      case 'freeze': this.tone(1400, 0.5, { type: 'sine', vol: 0.1, slide: 0.25 }); this.noise(0.35, { vol: 0.18, freq: 3000, delay: 0.05 }); break;
      case 'alarm': for (let i = 0; i < 3; i++) { this.tone(740, 0.18, { type: 'square', vol: 0.06, delay: i * 0.4 }); this.tone(560, 0.18, { type: 'square', vol: 0.06, delay: i * 0.4 + 0.2 }); } break;
      case 'bell': [0, 0.35].forEach(d => { this.tone(1046, 0.9, { type: 'sine', vol: 0.12, delay: d }); this.tone(1568, 0.6, { type: 'sine', vol: 0.05, delay: d }); }); break;
      case 'vote': this.tone(520, 0.08, { type: 'triangle', vol: 0.08 }); this.tone(780, 0.1, { type: 'triangle', vol: 0.08, delay: 0.07 }); break;
      case 'chat': this.tone(1200, 0.04, { type: 'sine', vol: 0.04 }); break;
      case 'whoosh': this.noise(0.8, { vol: 0.12, freq: 700 }); this.tone(300, 0.8, { type: 'sine', vol: 0.05, slide: 2.5 }); break;
      case 'win': [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', vol: 0.1, delay: i * 0.12 })); break;
      case 'lose': [392, 349, 311, 262].forEach((f, i) => this.tone(f, 0.3, { type: 'triangle', vol: 0.09, delay: i * 0.18 })); break;
      case 'sabotage': this.tone(180, 0.5, { type: 'sawtooth', vol: 0.06, slide: 0.6 }); break;
      case 'beep': this.tone(950, 0.08, { type: 'square', vol: 0.035 }); break;
      case 'fixed': [659, 880].forEach((f, i) => this.tone(f, 0.14, { type: 'triangle', vol: 0.09, delay: i * 0.1 })); break;
      case 'tube': this.tone(240, 0.22, { type: 'sine', vol: 0.12, slide: 2.2 }); break;
      case 'shield': [880, 1320, 1760].forEach((f, i) => this.tone(f, 0.25, { type: 'sine', vol: 0.07, delay: i * 0.06 })); break;
      case 'scan': this.tone(400, 0.35, { type: 'sine', vol: 0.08, slide: 3 }); break;
      case 'reveal': this.tone(300, 0.5, { type: 'triangle', vol: 0.1, slide: 2 }); break;
    }
  }
}
