// Phase 3 unit tests: AudioSys (fake Web Audio context), mode/economy helpers
// and the 5-mat spare layout maths. No browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import { AudioSystem } from "../src/audio/AudioSys.js";
import {
  dailyNumber, journeyContinueLevel, endlessStart, starsFor, restartCharge, levelDone,
} from "../src/engine/economy.js";
import { computeLayout, matSlotCenter } from "../src/render/layout.js";

class FakeParam {
  constructor(v = 0) { this.value = v; this.events = []; }
  setValueAtTime(v, t) { this.value = v; this.events.push(["set", v, t]); }
  linearRampToValueAtTime(v, t) { this.value = v; this.events.push(["lin", v, t]); }
  exponentialRampToValueAtTime(v, t) { this.value = v; this.events.push(["exp", v, t]); }
}
class FakeNode {
  constructor(ctx) { this.ctx = ctx; this.connections = []; }
  connect(dest) { this.connections.push(dest); return dest; }
}
class FakeGain extends FakeNode {
  constructor(ctx) { super(ctx); this.gain = new FakeParam(1); }
}
class FakeOsc extends FakeNode {
  constructor(ctx) {
    super(ctx);
    this.type = "sine";
    this.frequency = new FakeParam(440);
    this.started = null; this.stopped = null;
    ctx.oscillators.push(this);
  }
  start(t) { this.started = t; }
  stop(t) { this.stopped = t; }
}
class FakeFilter extends FakeNode {
  constructor(ctx) { super(ctx); this.type = "lowpass"; this.frequency = new FakeParam(350); }
}
class FakeBuffer {
  constructor(channels, length) { this.channels = channels; this.length = length; this.data = Array.from({ length: channels }, () => new Float32Array(length)); }
  getChannelData(i) { return this.data[i]; }
}
class FakeBufferSource extends FakeNode {
  constructor(ctx) { super(ctx); this.buffer = null; this.started = null; ctx.bufferSources.push(this); }
  start(t) { this.started = t; }
}
class FakeAudioContext {
  constructor() {
    this.currentTime = 0;
    this.sampleRate = 1000;
    this.state = "suspended";
    this.destination = new FakeNode(this);
    this.gains = [];
    this.oscillators = [];
    this.filters = [];
    this.buffers = [];
    this.bufferSources = [];
    this.resumed = 0;
    FakeAudioContext.instances.push(this);
  }
  createGain() { const g = new FakeGain(this); this.gains.push(g); return g; }
  createOscillator() { return new FakeOsc(this); }
  createBiquadFilter() { const f = new FakeFilter(this); this.filters.push(f); return f; }
  createBuffer(ch, len) { const b = new FakeBuffer(ch, len); this.buffers.push(b); return b; }
  createBufferSource() { return new FakeBufferSource(this); }
  resume() { this.resumed++; this.state = "running"; return Promise.resolve(); }
}
FakeAudioContext.instances = [];

function makeSys(settings = {}) {
  FakeAudioContext.instances.length = 0;
  const sys = new AudioSystem({ AudioContext: FakeAudioContext });
  const save = {
    settings: { music: true, sound: true, vibrate: true, ...settings },
  };
  sys.attach(save);
  return { sys, save };
}

test("AudioSystem: init builds two buses and applySettings mutes them live", () => {
  const { sys, save } = makeSys();
  const ctx = sys.init();
  assert.ok(ctx instanceof FakeAudioContext);
  assert.equal(sys.init(), ctx, "init is idempotent");
  assert.equal(FakeAudioContext.instances.length, 1);
  assert.equal(sys.master.gain.value, 0.9);
  assert.equal(sys.musicGain.gain.value, 0.5);
  assert.equal(sys.sfxGain.gain.value, 0.9);
  sys.stopMusic();
  save.settings.music = false;
  save.settings.sound = false;
  sys.applySettings();
  assert.equal(sys.musicGain.gain.value, 0);
  assert.equal(sys.sfxGain.gain.value, 0);
  save.settings.music = true;
  save.settings.sound = true;
  sys.applySettings();
  assert.equal(sys.musicGain.gain.value, 0.5);
  assert.equal(sys.sfxGain.gain.value, 0.9);
  sys.resume();
  assert.equal(ctx.resumed, 1);
  sys.resume();
  assert.equal(ctx.resumed, 1, "resume only when suspended");
});

test("AudioSystem: every sound effect respects settings and builds the right nodes", () => {
  const { sys, save } = makeSys({ music: false });
  sys.init();
  sys.stopMusic();
  const ctx = sys.ctx;
  assert.equal(ctx.oscillators.length, 0, "music off creates no note on init");

  sys.tone(440, 0.2, "sine", 0.2);
  assert.equal(ctx.oscillators.length, 1);
  sys.chime(1);
  assert.equal(ctx.oscillators.length, 3, "chime is two tones");
  sys.boop();
  assert.equal(ctx.oscillators.length, 4);
  sys.whoosh();
  assert.equal(ctx.buffers.length, 1);
  assert.equal(ctx.bufferSources.length, 1);
  assert.equal(ctx.buffers[0].getChannelData(0).length, 300);
  sys.cheer();
  assert.equal(ctx.oscillators.length, 8, "cheer adds four tones");
  sys.win();
  assert.equal(ctx.oscillators.length, 14, "win adds six tones");
  sys.pluck(262);
  assert.equal(ctx.filters.length, 2, "whoosh bandpass + pluck lowpass");
  sys.pad(262);
  assert.equal(ctx.oscillators.length, 16);

  // flip sound off: no new nodes at all, even for direct tone calls
  const before = { osc: ctx.oscillators.length, src: ctx.bufferSources.length };
  save.settings.sound = false;
  sys.applySettings();
  assert.equal(sys.sfxGain.gain.value, 0);
  sys.tone(300, 0.1, "triangle", 0.15);
  sys.chime(2);
  sys.boop();
  sys.whoosh();
  sys.cheer();
  sys.win();
  assert.equal(ctx.oscillators.length, before.osc);
  assert.equal(ctx.bufferSources.length, before.src);

  // music timer keeps spinning silently while music is off, and plays when on
  save.settings.music = true;
  sys.random = () => 0.1;
  sys.step = 0;
  sys.stopMusic();
  sys.musicTimer = null;
  // avoid leaking a timer: startMusic schedules; tick once manually via init path
  sys.startMusic();
  sys.stopMusic();
  assert.ok(ctx.oscillators.length > before.osc, "music on produces pad/pluck notes");
});

test("economy: dailyNumber, journeyContinueLevel, endlessStart, levelDone, stars, restartCharge", () => {
  assert.equal(dailyNumber(new Date(2025, 3, 1)), 1);
  assert.equal(dailyNumber(new Date(2025, 3, 2)), 8);
  assert.equal(dailyNumber(new Date(2025, 0, 1)), 8);
  const d1 = dailyNumber(new Date(2026, 6, 15));
  assert.ok(d1 >= 1 && d1 <= 100);

  assert.equal(journeyContinueLevel({ current: { mode: "journey", level: 7 }, unlocked: 3 }), 7);
  assert.equal(journeyContinueLevel({ current: { mode: "nightly", level: 31 }, unlocked: 5 }), 5);
  assert.equal(journeyContinueLevel({ current: { mode: "journey", level: 250 }, unlocked: 1 }), 100);
  assert.equal(journeyContinueLevel({ unlocked: 0 }), 1);

  assert.equal(endlessStart({ endlessBest: 0 }), 21);
  assert.equal(endlessStart({ endlessBest: 1 }), 22);
  assert.equal(endlessStart({ endlessBest: 80 }), 21);
  assert.equal(endlessStart({ endlessBest: 99 }), 40);

  const save = { stars: { 1: 3 }, lastNightly: "2025-4-1", endlessBest: 5 };
  assert.equal(levelDone(save, "journey", 1, new Date(2025, 3, 2)), true);
  assert.equal(levelDone(save, "journey", 2, new Date(2025, 3, 2)), false);
  assert.equal(levelDone(save, "nightly", 31, new Date(2025, 3, 1)), true);
  assert.equal(levelDone(save, "nightly", 31, new Date(2025, 3, 2)), false);
  assert.equal(levelDone(save, "endless", 5, new Date(2025, 3, 2)), true);
  assert.equal(levelDone(save, "endless", 6, new Date(2025, 3, 2)), false);

  assert.equal(starsFor(0), 3);
  assert.equal(starsFor(1), 2);
  assert.equal(starsFor(2), 2);
  assert.equal(starsFor(3), 1);
  assert.equal(restartCharge(save, { mode: "journey", level: 1, moves: 4 }), 0, "cleared level is free");
  assert.equal(restartCharge(save, { mode: "journey", level: 2, moves: 0 }), 0, "no moves yet is free");
  assert.equal(restartCharge(save, { mode: "journey", level: 2, moves: 1 }), 25);
  assert.equal(restartCharge(save, { mode: "nightly", level: 31, moves: 1 }, new Date(2025, 3, 1)), 0);
});

test("layout: five mats (spare mat) still fit inside the mat band on phone and desktop", () => {
  for (const [W, H, topInset, bottomInset] of [[390, 844, 110, 90], [1100, 760, 60, 80], [800, 560, 60, 70]]) {
    const L = computeLayout({ W, H, cols: 6, rows: 7, matCount: 5, topInset, bottomInset });
    assert.equal(L.nMats, 5);
    assert.ok(L.slotW > 0 && L.matW >= 30);
    for (let i = 0; i < 5; i++) {
      const [cx, cy] = matSlotCenter(L, i);
      assert.ok(cx - L.matW / 2 >= -0.01, "mat " + i + " inside left edge");
      assert.ok(cx + L.matW / 2 <= W + 0.01, "mat " + i + " inside right edge");
      assert.ok(cy - L.matH / 2 >= L.matBand.y - 0.01, "mat " + i + " clears band top");
      assert.ok(cy + L.matH / 2 <= H - bottomInset + 1, "mat " + i + " stays above dock");
    }
    assert.ok(L.matBand.y >= 0 && L.matBand.y + L.matBand.h <= H - bottomInset + 1);
    assert.ok(L.progressY > L.matY + L.matH / 2 && L.progressY < H);
  }
});
