// Fully synthesized audio: engine spool, wind, structural impacts, scraping,
// tyre squeal, explosions, splashes, thunder and cockpit warnings.
export class Audio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.voice = true;
    this.volume = 0.8;
    this._lastSpeak = {};
    this._scrapeLevel = 0;
  }
  // iPhone/iPad: playing a (silent) media element moves the page to the playback
  // audio session, so Web Audio is heard even with the ring/silent switch on.
  _unlockMedia() {
    if (this._unlockEl) { this._unlockEl.play().catch(() => {}); return; }
    const rate = 8000, n = 800;
    const buf = new ArrayBuffer(44 + n * 2), dv = new DataView(buf);
    const w = (o, str) => { for (let i = 0; i < str.length; i++) dv.setUint8(o + i, str.charCodeAt(i)); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, 'data'); dv.setUint32(40, n * 2, true);
    const el = document.createElement('audio');
    el.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    el.loop = true; el.setAttribute('playsinline', ''); el.volume = 0.01;
    el.play().catch(() => {});
    this._unlockEl = el;
  }
  get running() { return !!this.ctx && this.ctx.state === 'running'; }
  init() {
    this._unlockMedia();
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.comp = ctx.createDynamicsCompressor();
    this.master.connect(this.comp).connect(ctx.destination);
    // cockpit muffling filter for exterior sounds
    this.ext = ctx.createBiquadFilter();
    this.ext.type = 'lowpass'; this.ext.frequency.value = 18000;
    this.ext.connect(this.master);
    // noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }
    this.noiseBuf = buf;
    const loopNoise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 2); return s; };
    // engine: rumble + whine (jet) or harmonic buzz (prop)
    this.engRumble = ctx.createBiquadFilter(); this.engRumble.type = 'lowpass'; this.engRumble.frequency.value = 300;
    this.engRumbleG = ctx.createGain(); this.engRumbleG.gain.value = 0;
    loopNoise().connect(this.engRumble).connect(this.engRumbleG).connect(this.ext);
    this.engHiss = ctx.createBiquadFilter(); this.engHiss.type = 'bandpass'; this.engHiss.frequency.value = 2500; this.engHiss.Q.value = 0.8;
    this.engHissG = ctx.createGain(); this.engHissG.gain.value = 0;
    loopNoise().connect(this.engHiss).connect(this.engHissG).connect(this.ext);
    this.whine = ctx.createOscillator(); this.whine.type = 'sawtooth'; this.whine.frequency.value = 400;
    this.whine2 = ctx.createOscillator(); this.whine2.type = 'triangle'; this.whine2.frequency.value = 1300;
    this.whineF = ctx.createBiquadFilter(); this.whineF.type = 'bandpass'; this.whineF.Q.value = 6;
    this.whineG = ctx.createGain(); this.whineG.gain.value = 0;
    this.whine.connect(this.whineF); this.whine2.connect(this.whineF);
    this.whineF.connect(this.whineG).connect(this.ext);
    this.whine.start(); this.whine2.start();
    // wind
    this.wind = ctx.createBiquadFilter(); this.wind.type = 'bandpass'; this.wind.Q.value = 0.6; this.wind.frequency.value = 600;
    this.windG = ctx.createGain(); this.windG.gain.value = 0;
    loopNoise().connect(this.wind).connect(this.windG).connect(this.master);
    // rolling rumble on the ground
    this.roll = ctx.createBiquadFilter(); this.roll.type = 'lowpass'; this.roll.frequency.value = 120;
    this.rollG = ctx.createGain(); this.rollG.gain.value = 0;
    loopNoise().connect(this.roll).connect(this.rollG).connect(this.master);
    // continuous scrape
    this.scrapeF = ctx.createBiquadFilter(); this.scrapeF.type = 'bandpass'; this.scrapeF.frequency.value = 1800; this.scrapeF.Q.value = 1.5;
    this.scrapeG = ctx.createGain(); this.scrapeG.gain.value = 0;
    loopNoise().connect(this.scrapeF).connect(this.scrapeG).connect(this.master);
    // warning tone (stall horn / shaker)
    this.warnOsc = ctx.createOscillator(); this.warnOsc.type = 'square'; this.warnOsc.frequency.value = 520;
    this.warnG = ctx.createGain(); this.warnG.gain.value = 0;
    this.warnOsc.connect(this.warnG).connect(this.master);
    this.warnOsc.start();
    // ---- emergency scene: sirens, rotor, water, diesel
    const siren = (type) => {
      const o = ctx.createOscillator(); o.type = type;
      const o2 = ctx.createOscillator(); o2.type = 'square';
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
      const gg = ctx.createGain(); gg.gain.value = 0;
      const g2 = ctx.createGain(); g2.gain.value = 0.25;
      o.connect(f); o2.connect(g2).connect(f); f.connect(gg).connect(this.master);
      o.start(); o2.start();
      return { o, o2, g: gg };
    };
    this.sirFire = siren('sawtooth'); this.sirAmb = siren('triangle'); this.sirPol = siren('sawtooth');
    const rot = loopNoise();
    this.rotF = ctx.createBiquadFilter(); this.rotF.type = 'lowpass'; this.rotF.frequency.value = 260;
    this.rotAM = ctx.createGain(); this.rotAM.gain.value = 0.5;
    this.rotG = ctx.createGain(); this.rotG.gain.value = 0;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 19; const lfoG = ctx.createGain(); lfoG.gain.value = 0.5;
    lfo.connect(lfoG).connect(this.rotAM.gain); lfo.start();
    rot.connect(this.rotF).connect(this.rotAM).connect(this.rotG).connect(this.master);
    const spr = loopNoise();
    this.sprF = ctx.createBiquadFilter(); this.sprF.type = 'highpass'; this.sprF.frequency.value = 1800;
    this.sprG = ctx.createGain(); this.sprG.gain.value = 0;
    spr.connect(this.sprF).connect(this.sprG).connect(this.master);
    this.dsl = ctx.createOscillator(); this.dsl.type = 'sawtooth'; this.dsl.frequency.value = 38;
    this.dslF = ctx.createBiquadFilter(); this.dslF.type = 'lowpass'; this.dslF.frequency.value = 160;
    this.dslG = ctx.createGain(); this.dslG.gain.value = 0;
    this.dsl.connect(this.dslF).connect(this.dslG).connect(this.master); this.dsl.start();
  }

  // per frame: distances (m) and closing speeds (m/s) of the nearest sirens etc.
  updateEmergency(I, cockpit, paused) {
    const c = this.ctx;
    if (!c || !this.sirFire) return;
    const t = c.currentTime, k = 0.04;
    const muff = cockpit ? 0.35 : 1;
    const lvl = (d, ref) => (d === Infinity || paused ? 0 : Math.min(1, ref / (ref + d)) * muff);
    const dop = (v) => 343 / (343 - Math.max(-60, Math.min(60, v)));
    // UK two-tone (fire), wail (ambulance), yelp (police)
    const now = performance.now() / 1000;
    const hiLo = Math.floor(now / 0.62) % 2 ? 650 : 870;
    this.sirFire.o.frequency.setTargetAtTime(hiLo * dop(I.fireV), t, 0.012);
    this.sirFire.o2.frequency.setTargetAtTime(hiLo * 2 * dop(I.fireV), t, 0.012);
    this.sirFire.g.gain.setTargetAtTime(lvl(I.fire, 60) * 0.32, t, k);
    const wail = 680 + 420 * (0.5 + 0.5 * Math.sin(now * 2 * Math.PI / 3.4));
    this.sirAmb.o.frequency.setTargetAtTime(wail * dop(I.ambV), t, 0.02);
    this.sirAmb.o2.frequency.setTargetAtTime(wail * 1.5 * dop(I.ambV), t, 0.02);
    this.sirAmb.g.gain.setTargetAtTime(lvl(I.amb, 60) * 0.34, t, k);
    const yelp = 700 + 600 * ((now * 3.2) % 1);
    this.sirPol.o.frequency.setTargetAtTime(yelp * dop(I.polV), t, 0.008);
    this.sirPol.o2.frequency.setTargetAtTime(yelp * 2 * dop(I.polV), t, 0.008);
    this.sirPol.g.gain.setTargetAtTime(lvl(I.police, 50) * 0.22, t, k);
    this.rotG.gain.setTargetAtTime(lvl(I.heli, 90) * 1.6, t, k);
    this.sprG.gain.setTargetAtTime(lvl(I.spray, 25) * 0.5, t, k);
    this.dslG.gain.setTargetAtTime(lvl(I.truck, 25) * 0.25, t, k);
    // occasional radio chatter near the scene
    if (I.scene < 400 && !paused && Math.random() < 0.004) this.radio(0.6);
  }
  radio(v = 1) {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    const t0 = c.currentTime;
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = 1450;
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12 * v, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    o.connect(g).connect(this.master); o.start(t0); o.stop(t0 + 0.15);
    // garbled voice-band squelch
    const n = 3 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) this._burst({ gain: 0.18 * v, f0: 900 + Math.random() * 900, f1: 700 + Math.random() * 600, dur: 0.18 + Math.random() * 0.25, type: 'bandpass', q: 3, delay: 0.15 + i * 0.28 });
    this._burst({ gain: 0.25 * v, f0: 4000, f1: 3000, dur: 0.12, type: 'highpass', q: 0.5, delay: 0.2 + n * 0.28 });
  }
  evacuate() {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    for (let i = 0; i < 6; i++) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'square'; o.frequency.value = i % 2 ? 520 : 660;
      const t = c.currentTime + i * 0.35;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.08, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.32);
    }
    this.speak('Evacuate, evacuate', 'evac', 10);
  }
  crunch(k = 1) {
    // many small metal pieces
    for (let i = 0; i < 8; i++) this._burst({ gain: 0.15 * k, f0: 2500 + Math.random() * 2500, f1: 600, dur: 0.12 + Math.random() * 0.2, type: 'bandpass', q: 4, delay: Math.random() * 0.8 });
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  // per frame
  update(s) {
    const c = this.ctx;
    if (!c || !this.enabled) { if (this.master) this.master.gain.value = 0; return; }
    this.master.gain.setTargetAtTime(s.paused ? 0 : this.volume, c.currentTime, 0.05);
    const t = c.currentTime, k = 0.08;
    const n1 = s.n1, dist = Math.max(1, s.dist), att = 1 / (1 + dist / (s.jet ? 120 : 40));
    const sl = s.slowmo; // pitch shift in slow motion
    if (s.jet) {
      this.engRumbleG.gain.setTargetAtTime(n1 * n1 * 0.9 * att, t, k);
      this.engRumble.frequency.setTargetAtTime((140 + n1 * 500) * sl, t, k);
      this.engHissG.gain.setTargetAtTime(n1 * n1 * 0.35 * att, t, k);
      this.engHiss.frequency.setTargetAtTime((1500 + n1 * 3500) * sl, t, k);
      this.whine.frequency.setTargetAtTime((180 + n1 * 1300) * sl, t, k);
      this.whine2.frequency.setTargetAtTime((900 + n1 * 3800) * sl, t, k);
      this.whineF.frequency.setTargetAtTime((900 + n1 * 3600) * sl, t, k);
      this.whineG.gain.setTargetAtTime((n1 > 0.05 ? 0.035 + n1 * 0.05 : 0) * att, t, k);
    } else {
      const rpm = n1;
      this.whine.frequency.setTargetAtTime((28 + rpm * 95) * sl, t, k);
      this.whine2.frequency.setTargetAtTime((56 + rpm * 190) * sl, t, k);
      this.whineF.frequency.setTargetAtTime((90 + rpm * 260) * sl, t, k);
      this.whineF.Q.value = 1.2;
      this.whineG.gain.setTargetAtTime((rpm > 0.05 ? 0.25 + rpm * 0.35 : 0) * att, t, k);
      this.engRumbleG.gain.setTargetAtTime(rpm * 0.5 * att, t, k);
      this.engRumble.frequency.setTargetAtTime((90 + rpm * 300) * sl, t, k);
      this.engHissG.gain.setTargetAtTime(rpm * 0.08 * att, t, k);
    }
    this.ext.frequency.setTargetAtTime(s.cockpit ? 900 : 18000, t, 0.1);
    const ws = Math.min(1.5, s.airspeed / 120);
    this.windG.gain.setTargetAtTime(ws * ws * (s.cockpit ? 0.18 : 0.35) * (0.6 + 0.4 * (s.camRel || 1)), t, k);
    this.wind.frequency.setTargetAtTime((300 + s.airspeed * 9) * sl, t, k);
    this.rollG.gain.setTargetAtTime(s.rolling ? Math.min(0.8, s.gs / 60) * att * 1.4 : 0, t, k);
    this._scrapeLevel *= Math.exp(-6 * s.dt);
    this.scrapeG.gain.setTargetAtTime(Math.min(0.9, this._scrapeLevel) * att * 2, t, 0.03);
    // stall warning
    const warn = s.stall && !s.paused;
    this.warnOsc.frequency.value = s.jet ? 32 : 520;
    this.warnOsc.type = s.jet ? 'sawtooth' : 'square';
    this.warnG.gain.setTargetAtTime(warn ? (s.jet ? 0.25 : 0.06) : 0, t, 0.03);
  }

  _burst({ gain = 1, f0 = 800, f1 = 100, q = 1, dur = 0.5, type = 'lowpass', delay = 0, attack = 0.005 }) {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    const g = c.createGain();
    const t = c.currentTime + delay;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 1.5, dur + 0.1);
  }
  impact(s, surface) {
    const k = Math.min(1.2, s / 25);
    if (surface === 'water') return this.splash(s);
    this._burst({ gain: 0.4 + k, f0: 2500, f1: 80, dur: 0.35 + k * 0.6, q: 0.7 });
    this._burst({ gain: 0.3 + k * 0.6, f0: 300, f1: 40, dur: 0.6 + k, q: 0.5 });
    if (surface !== 'grass' && surface !== 'sand' && surface !== 'snow' && surface !== 'forest') this._burst({ gain: 0.25 * k + 0.05, f0: 3800, f1: 1200, dur: 0.25, type: 'bandpass', q: 8 });
  }
  scrape(vt, surface) {
    const hard = surface === 'asphalt' || surface === 'concrete' || surface === 'rock' || surface === 'urban';
    this._scrapeLevel = Math.max(this._scrapeLevel, Math.min(1, vt / 60) * (hard ? 1 : 0.5));
    if (this.scrapeF) this.scrapeF.frequency.value = hard ? 1600 + vt * 15 : 500 + vt * 4;
  }
  tear() { this._burst({ gain: 0.9, f0: 4000, f1: 200, dur: 0.9, type: 'bandpass', q: 3 }); this._burst({ gain: 0.6, f0: 500, f1: 60, dur: 0.8 }); }
  tire(rate) { this._burst({ gain: Math.min(0.6, rate * 0.12), f0: 1400, f1: 900, dur: 0.35, type: 'bandpass', q: 4 }); this._burst({ gain: Math.min(0.5, rate * 0.1), f0: 200, f1: 60, dur: 0.3 }); }
  splash(s) { const k = Math.min(1.3, s / 20); this._burst({ gain: 0.4 + k, f0: 5000, f1: 400, dur: 0.8 + k, type: 'highpass', q: 0.5 }); this._burst({ gain: 0.3 + k * 0.5, f0: 400, f1: 60, dur: 0.6 }); }
  // weapons: kind = rifle | pistol | cannon | flak | missile | hit; dist in metres from the listener
  gun(kind, dist = 0) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    this._gunT = this._gunT || {};
    const gap = kind === 'cannon' ? 0.04 : kind === 'hit' ? 0.03 : 0.0;
    if (gap && now - (this._gunT[kind] || 0) < gap) return;
    this._gunT[kind] = now;
    const att = 1 / (1 + dist / 120);
    if (att < 0.02) return;
    switch (kind) {
      case 'rifle':
        this._burst({ gain: 1.1 * att, f0: 4200, f1: 260, dur: 0.16, q: 0.7, attack: 0.001 });
        this._burst({ gain: 0.7 * att, f0: 420, f1: 60, dur: 0.22, q: 0.6, attack: 0.001 });
        break;
      case 'pistol':
        this._burst({ gain: 0.85 * att, f0: 3200, f1: 380, dur: 0.12, q: 0.8, attack: 0.001 });
        this._burst({ gain: 0.45 * att, f0: 520, f1: 90, dur: 0.15, q: 0.6, attack: 0.001 });
        break;
      case 'cannon':
        this._burst({ gain: 0.9 * att, f0: 1800, f1: 150, dur: 0.07, q: 0.8, attack: 0.001 });
        this._burst({ gain: 0.6 * att, f0: 260, f1: 70, dur: 0.09, q: 0.6, attack: 0.001 });
        break;
      case 'flak':
        this._burst({ gain: 1.2 * att, f0: 900, f1: 50, dur: 0.6, q: 0.5, attack: 0.002 });
        break;
      case 'missile':
        this._burst({ gain: 0.9 * att, f0: 3000, f1: 600, dur: 1.4, type: 'bandpass', q: 0.6, attack: 0.02 });
        this._burst({ gain: 0.6 * att, f0: 300, f1: 80, dur: 1.2, q: 0.5 });
        break;
      case 'hit':
        this._burst({ gain: 0.5 * att, f0: 5000, f1: 1500, dur: 0.06, type: 'bandpass', q: 3, attack: 0.001 });
        break;
      case 'click':
        this._burst({ gain: 0.25, f0: 6000, f1: 3000, dur: 0.03, type: 'bandpass', q: 5, attack: 0.001 });
        break;
      case 'reload':
        this._burst({ gain: 0.3, f0: 2500, f1: 1200, dur: 0.06, type: 'bandpass', q: 4, attack: 0.001 });
        this._burst({ gain: 0.35, f0: 1800, f1: 900, dur: 0.08, type: 'bandpass', q: 4, attack: 0.001, delay: 0.5 });
        break;
    }
  }
  explosion(k) {
    this._burst({ gain: 1.4, f0: 1200, f1: 30, dur: 3 + k, q: 0.4 });
    this._burst({ gain: 1.0, f0: 120, f1: 25, dur: 4 + k, q: 0.3, attack: 0.02 });
    for (let i = 0; i < 6; i++) this._burst({ gain: 0.25, f0: 3000, f1: 600, dur: 0.2, type: 'bandpass', q: 2, delay: 0.3 + Math.random() * 2 });
  }
  thunder(dist) {
    const delay = Math.min(12, dist / 343);
    this._burst({ gain: 0.9, f0: 300, f1: 30, dur: 4.5, q: 0.4, delay, attack: 0.15 });
    this._burst({ gain: 0.5, f0: 1800, f1: 120, dur: 1.2, q: 0.5, delay: delay - 0.05 > 0 ? delay - 0.05 : 0 });
  }
  warning(kind) {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    // triple chime
    for (let i = 0; i < 3; i++) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = kind === 'fire' ? 1000 : 750;
      const t = c.currentTime + i * 0.28;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.25);
    }
  }
  speak(text, key = text, minGap = 4) {
    if (!this.voice || !this.enabled || !window.speechSynthesis) return;
    const now = performance.now() / 1000;
    if (this._lastSpeak[key] && now - this._lastSpeak[key] < minGap) return;
    this._lastSpeak[key] = now;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.05; u.pitch = 0.8; u.volume = Math.min(1, this.volume + 0.2);
      window.speechSynthesis.speak(u);
    } catch (e) { /* speech unavailable */ }
  }
}
