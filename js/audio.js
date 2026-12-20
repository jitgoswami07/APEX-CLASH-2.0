// APEX CLASH — Procedural Web Audio Synthesizer + Indian Desi Flair
// Zero external audio files: Temple bell, Dhol/Tabla thuds, Shankh overdrive horn,
// plus optional Indian English (en-IN / hi-IN) hype voice announcer!

(() => {
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEnabled = false;
    this.noiseBuffer = null;
    this.indianVoice = null;
    this.bgmAllowed = false;
    this.bgmPlaying = false;
    // No assets/bgm.mp3 bundled — keep null to avoid 404 console errors (procedural SFX still run).
    // To add background music later, place assets/bgm.mp3 and restore new Audio('assets/bgm.mp3').
    this.bgm = null;
    this._initVoices();
  }

  _initVoices() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.indianVoice =
        voices.find((v) => /en[-_]IN/i.test(v.lang)) ||
        voices.find((v) => /hi[-_]IN/i.test(v.lang)) ||
        voices.find((v) => /india|ravi|heera|neerja|prabhat|aditi/i.test(v.name)) ||
        null;
    };
    pick();
    try {
      window.speechSynthesis.onvoiceschanged = pick;
    } catch {}
  }

  speakDesi(line, { pitch = 0.96, rate = 1.08, interrupt = false } = {}) {
    if (this.muted || !this.voiceEnabled) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      if (interrupt) window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(line);
      if (this.indianVoice) {
        utter.voice = this.indianVoice;
        utter.lang = this.indianVoice.lang;
      } else {
        utter.lang = 'en-IN';
      }
      utter.pitch = pitch;
      utter.rate = rate;
      utter.volume = 0.9;
      window.speechSynthesis.speak(utter);
    } catch {}
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.bgmAllowed && !this.muted && this.bgm && this.bgm.paused) {
      this.bgm.play().catch(() => {});
    }
  }

  playBgm() {
    this.bgmAllowed = true;
    if (this.bgm && !this.muted && this.bgm.paused) {
      const p = this.bgm.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  }

  stopBgm() {
    this.bgmAllowed = false;
    if (this.bgm) {
      this.bgm.pause();
      this.bgm.currentTime = 0;
    }
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const len = Math.floor(this.ctx.sampleRate * 0.6);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buffer;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) {
      if (this.bgm) this.bgm.pause();
      if ('speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch {}
      }
    } else if (this.bgmAllowed && this.bgm) {
      this.bgm.play().catch(() => {});
    }
    return this.muted;
  }

  toggleVoice() {
    this.voiceEnabled = !this.voiceEnabled;
    if (!this.voiceEnabled && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    return this.voiceEnabled;
  }

  _ready() {
    return !this.muted && this.ctx && this.ctx.state === 'running';
  }

  click() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(660, t);
    osc.frequency.exponentialRampToValueAtTime(290, t + 0.045);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.055);
  }

  select() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    // Crisp tabla + sitar-like pluck interval (Sa - Pa)
    [440, 660].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.06);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t + i * 0.06 + 0.09);
      g.gain.setValueAtTime(0.09, t + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.06 + 0.16);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t + i * 0.06);
      osc.stop(t + i * 0.06 + 0.18);
    });
  }

  whoosh() {}
  hit() {}
  block() {
    return;}
  parry() {
    return;}
  dash() {
    return;}
  special() {}
  overdrive() {
    return;}
  hazardTick() {
    return;}
  countdown() {}
  ko() {
    return;}

  _unusedWhoosh(heavy = false) {
    if (!this._ready() || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(heavy ? 520 : 1200, t);
    filter.frequency.exponentialRampToValueAtTime(heavy ? 180 : 380, t + (heavy ? 0.2 : 0.1));
    filter.Q.value = heavy ? 1.8 : 2.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(heavy ? 0.18 : 0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.22 : 0.12));
    src.connect(filter).connect(g).connect(this.ctx.destination);
    src.start(t);
    src.stop(t + (heavy ? 0.24 : 0.13));
  }

  // Resonant Dhol/Tabla-layered impact thud ("DHISHUM!")
  hit(heavy = false, combo = 1) {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const pitchBoost = Math.min(1.42, 1 + (combo - 1) * 0.06);

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = heavy ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime((heavy ? 175 : 240) * pitchBoost, t);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 48 : 88, t + (heavy ? 0.18 : 0.1));
    g.gain.setValueAtTime(heavy ? 0.28 : 0.19, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.22 : 0.13));
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = heavy ? 900 : 1400;
    osc.connect(lp).connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + (heavy ? 0.23 : 0.14));

    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = heavy ? 700 : 1200;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.2 : 0.12, t);
      ng.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.09 : 0.05));
      n.connect(f).connect(ng).connect(this.ctx.destination);
      n.start(t);
      n.stop(t + (heavy ? 0.1 : 0.06));
    }
  }

  block() {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.08);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 920;
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(f).connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  // Brass Ghanta (Temple Bell) clang for Perfect Parry!
  parry() {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    [880, 1320, 1980, 2640].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(i === 0 ? 0.18 : 0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.48 - i * 0.06);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
    this.speakDesi('Kya baat hai!', { rate: 1.18 });
  }

  dash() {
    return;
    if (!this._ready() || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(1800, t);
    f.frequency.exponentialRampToValueAtTime(420, t + 0.13);
    f.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    n.connect(f).connect(g).connect(this.ctx.destination);
    n.start(t);
    n.stop(t + 0.15);
  }

  special(id) {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    if (id === 'kaze') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(160, t + 0.22);
    } else if (id === 'ignis') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(130, t);
      osc.frequency.exponentialRampToValueAtTime(320, t + 0.14);
      osc.frequency.exponentialRampToValueAtTime(75, t + 0.32);
    } else if (id === 'raijin') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(1100, t);
      osc.frequency.exponentialRampToValueAtTime(240, t + 0.25);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1400, t);
      osc.frequency.exponentialRampToValueAtTime(520, t + 0.18);
    }
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2600;
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(f).connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.34);
  }

  // Deep Shankh (Conch horn) + Dhol drop for MAHA-OVERDRIVE!
  overdrive() {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(145, t);
    sub.frequency.exponentialRampToValueAtTime(46, t + 0.85);
    const sf = this.ctx.createBiquadFilter();
    sf.type = 'lowpass';
    sf.frequency.value = 380;
    sg.gain.setValueAtTime(0.28, t);
    sg.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
    sub.connect(sf).connect(sg).connect(this.ctx.destination);
    sub.start(t);
    sub.stop(t + 0.92);

    // Conch resonance horn
    const horn = this.ctx.createOscillator();
    const hg = this.ctx.createGain();
    horn.type = 'sawtooth';
    horn.frequency.setValueAtTime(210, t);
    horn.frequency.linearRampToValueAtTime(248, t + 0.35);
    horn.frequency.exponentialRampToValueAtTime(220, t + 0.85);
    const hf = this.ctx.createBiquadFilter();
    hf.type = 'bandpass';
    hf.frequency.value = 640;
    hf.Q.value = 3.2;
    hg.gain.setValueAtTime(0.001, t);
    hg.gain.linearRampToValueAtTime(0.18, t + 0.14);
    hg.gain.exponentialRampToValueAtTime(0.001, t + 0.92);
    horn.connect(hf).connect(hg).connect(this.ctx.destination);
    horn.start(t);
    horn.stop(t + 0.95);

    this.speakDesi('Maha Overdrive! Speed double, damage double!', { interrupt: true, rate: 1.12 });
  }

  hazardTick() {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(70, t + 0.08);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  countdown(go = false) {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    // Temple chime / dhol tap
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = go ? 'triangle' : 'square';
    osc.frequency.setValueAtTime(go ? 523 : 330, t);
    if (go) osc.frequency.exponentialRampToValueAtTime(784, t + 0.22);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = go ? 2600 : 1200;
    g.gain.setValueAtTime(go ? 0.2 : 0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (go ? 0.42 : 0.14));
    osc.connect(f).connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + (go ? 0.45 : 0.16));
  }

  ko() {
    return;
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    // Massive temple gong
    [110, 165, 220.5, 311, 440].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i < 2 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.78, t + 1.35);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1600, t);
      f.frequency.exponentialRampToValueAtTime(220, t + 1.35);
      g.gain.setValueAtTime(i === 0 ? 0.22 : 0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
      osc.connect(f).connect(g).connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 1.45);
    });
  }

  wipe() {
    if (!this._ready()) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.28);
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.32);
  }
}

window.ApexModules = window.ApexModules || {};
window.ApexModules.sound = new SoundEngine();
})();
