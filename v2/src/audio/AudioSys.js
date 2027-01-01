// Web Audio synth ported from the legacy AudioSys (HANDOFF.md §10).
// Pure synthesis: no audio files. Two buses (music / sfx) are owned here so a
// settings switch takes effect on the note that is already playing.
//
// Settings live in the save object attached with attach(save), and the
// AudioContext constructor is read from env at init() time, so this module
// imports cleanly in Node and can be tested with a fake context.

export class AudioSystem {
  constructor(env = globalThis) {
    this.env = env;
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.musicTimer = null;
    this.step = 0;
    this.started = false;
    this.save = null;
    this.random = Math.random;
  }

  attach(save) {
    this.save = save;
    if (this.ctx) this.applySettings();
    return this;
  }

  get settings() {
    return (this.save && this.save.settings) || {};
  }

  /* Default true matches defaultSave().settings. */
  enabled(key) {
    const s = this.settings;
    return s[key] === undefined ? true : !!s[key];
  }

  init() {
    if (this.ctx) return this.ctx;
    try {
      const AC = this.env && (this.env.AudioContext || this.env.webkitAudioContext);
      if (!AC) return null;
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(ctx.destination);
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0.5;
      this.musicGain.connect(this.master);
      this.sfxGain = ctx.createGain();
      this.sfxGain.gain.value = 0.9;
      this.sfxGain.connect(this.master);
      this.started = true;
      this.applySettings();
      this.startMusic();
      return ctx;
    } catch (e) {
      this.ctx = null;
      return null;
    }
  }

  resume() {
    if (!this.ctx || this.ctx.state !== "suspended") return;
    try {
      const p = this.ctx.resume();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch (e) {}
  }

  applySettings() {
    if (!this.ctx) return;
    if (this.musicGain) this.musicGain.gain.value = this.enabled("music") ? 0.5 : 0;
    if (this.sfxGain) this.sfxGain.gain.value = this.enabled("sound") ? 0.9 : 0;
  }

  startMusic() {
    if (!this.ctx || this.musicTimer) return;
    const scale = [261.6, 293.7, 329.6, 392, 440, 493.9, 587.3];
    const tick = () => {
      if (!this.ctx) return;
      if (!this.enabled("music")) {
        this.musicTimer = setTimeout(tick, 600);
        return;
      }
      const step = this.step++;
      if (step % 16 === 0) this.pad(scale[0]);
      if (step % 16 === 8) this.pad(scale[3]);
      if (step % 2 === 0 && this.random() < 0.55) {
        const n = scale[(this.random() * scale.length) | 0];
        this.pluck(n);
      }
      if (step % 16 === 12 && this.random() < 0.5) {
        this.pluck(scale[(this.random() * scale.length) | 0] * 2);
      }
      this.musicTimer = setTimeout(tick, 420);
    };
    tick();
  }

  stopMusic() {
    if (this.musicTimer) {
      try { clearTimeout(this.musicTimer); } catch (e) {}
      this.musicTimer = null;
    }
  }

  tone(freq, dur, type, vol, when, dest) {
    if (!this.ctx) return;
    const d = dest || this.sfxGain;
    if (d === this.sfxGain && !this.enabled("sound")) return;
    const ctx = this.ctx;
    const t = when != null ? when : ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type || "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(d);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  pluck(freq, when) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = when != null ? when : ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    o.type = "triangle";
    o.frequency.value = freq;
    f.type = "lowpass";
    f.frequency.value = 1600;
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.connect(f);
    f.connect(g);
    g.connect(this.musicGain);
    o.start(t);
    o.stop(t + 1.2);
  }

  pad(freq, when) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = when != null ? when : ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.05, t + 1.2);
    g.gain.linearRampToValueAtTime(0, t + 4);
    o.connect(g);
    g.connect(this.musicGain);
    o.start(t);
    o.stop(t + 4.1);
  }

  chime(i) {
    if (!this.enabled("sound") || !this.ctx) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const idx = Math.abs(Number(i) || 0) % scale.length;
    this.tone(scale[idx], 0.35, "sine", 0.22);
    this.tone(scale[idx] * 2, 0.18, "sine", 0.06);
  }

  boop() {
    if (this.enabled("sound")) this.tone(160, 0.14, "sine", 0.2);
  }

  whoosh() {
    if (!this.enabled("sound") || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const b = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * 0.3)), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = ctx.createBufferSource();
    src.buffer = b;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(1200, t + 0.25);
    const g = ctx.createGain();
    g.gain.value = 0.15;
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
  }

  cheer() {
    if (!this.enabled("sound")) return;
    const t = this.ctx ? this.ctx.currentTime : 0;
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, "triangle", 0.18, t + i * 0.07));
  }

  win() {
    if (!this.enabled("sound")) return;
    const t = this.ctx ? this.ctx.currentTime : 0;
    [392, 523, 659, 784, 1046, 1318].forEach((f, i) => this.tone(f, 0.4, "sine", 0.2, t + i * 0.09));
  }
}

export const audio = new AudioSystem();

/* Haptics follow SAVE.settings.vibrate; silently ignored when unsupported. */
export function vibrate(save, pattern) {
  const on = !(save && save.settings) || save.settings.vibrate === undefined
    ? true
    : !!save.settings.vibrate;
  if (!on) return;
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(pattern);
  } catch (e) {}
}
