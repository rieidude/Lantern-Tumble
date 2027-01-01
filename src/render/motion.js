// Motion & FX director for GameScene.
// Turns the pure rules event list (roll / land / collect / depart / reveal /
// gateOpen / win) into a readable, bouncy choreography using Phaser tweens,
// TweenChains, reusable particle emitters and baked FX sprites. Every visual
// collapses to a short, quiet path when reduced motion is on.
import Phaser from "phaser";
import { colourInfo } from "../game/session.js";
import { occSet, pathCells, keyCell } from "../engine/index.js";
import { hexToPixel, matSlotCenter } from "./layout.js";
import { ensureLanternTexture, FX_TEX, LANTERN_TEX, TEX_SCALE } from "./textures.js";
import { audio, vibrate } from "../audio/AudioSys.js";

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const colNum = (id) => parseInt(colourInfo(id).hex.slice(1), 16);

export class MotionDirector {
  constructor(scene) {
    this.scene = scene;
    this.epoch = 0;
    this.timers = [];
    this.emitters = null;
    this.winCascadeActive = false;
    this.lastCascade = null;
    this.lastMove = null;
    this.counts = {
      moves: 0, hops: 0, lands: 0, pops: 0, departures: 0, reveals: 0, gates: 0,
      bumps: 0, pipPops: 0, winCascades: 0, winBursts: 0, winRings: 0, winStars: 0,
      whistles: 0, spareMats: 0, hints: 0,
    };
  }

  /* ======================= lifecycle ======================= */

  reset() {
    this.cancelTimers();
    this.destroyEmitters();
    this.lastMove = null;
    this.lastCascade = null;
  }

  /* Called when the scene rebuilds views from a fresh state (move finish, undo,
     restart, level load): drop pending timers and any running win cascade. */
  syncClear() {
    this.cancelTimers();
  }

  cancelTimers() {
    this.epoch++;
    for (const t of this.timers) { try { t.remove(false); } catch (e) {} }
    this.timers = [];
    this.stopWinCascade();
  }

  schedule(ms, fn) {
    const scene = this.scene;
    const ep = this.epoch;
    let timer = null;
    timer = scene.time.delayedCall(ms, () => {
      const i = this.timers.indexOf(timer);
      if (i >= 0) this.timers.splice(i, 1);
      if (ep !== this.epoch) return;
      fn();
    });
    this.timers.push(timer);
    return timer;
  }

  dur(ms, factor = 1) {
    const t = ms * factor;
    return this.scene.reducedMotion() ? Math.max(36, Math.round(t * 0.3)) : Math.max(1, Math.round(t));
  }

  /* ======================= emitters & sprites ======================= */

  buildEmitters() {
    const scene = this.scene;
    this.destroyEmitters();
    if (!scene.layers) return;
    const fx = scene.layers.fx, amb = scene.layers.ambient;
    const P = scene.palette || { spark: 0xffe08a };
    const L = scene.layout;
    const reduced = scene.reducedMotion();

    const burst = scene.add.particles(0, 0, "spark", {
      speed: { min: 30, max: 150 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 320, max: 720 },
      scale: { start: 0.5, end: 0 },
      alpha: { start: 1, end: 0.15 },
      tint: [0xffe9a8, 0xfff6dc, 0xffcf6e],
      blendMode: "ADD",
      emitting: false,
    });
    fx.add(burst);

    const stars = scene.add.particles(0, 0, "fx_star4", {
      speed: { min: 40, max: 190 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 520, max: 1040 },
      scale: { start: 0.26, end: 0 },
      rotate: { min: 0, max: 220 },
      alpha: { start: 1, end: 0 },
      tint: [0xffe9a8, 0xfff6dc, 0xffd166, 0xff9ecb, 0x9be8dc, 0xc9b6ff],
      blendMode: "ADD",
      emitting: false,
    });
    fx.add(stars);

    const dust = scene.add.particles(0, 0, "fx_dust", {
      speed: { min: 10, max: 40 },
      angle: { min: 190, max: 350 },
      lifespan: { min: 300, max: 560 },
      scale: { start: 0.28, end: 0.62 },
      alpha: { start: 0.34, end: 0 },
      tint: [0xfff1dc, 0xe9d8b8],
      emitting: false,
    });
    fx.add(dust);

    const trail = scene.add.particles(0, 0, "spark", {
      speed: { min: 4, max: 22 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 260, max: 480 },
      scale: { start: 0.3, end: 0 },
      alpha: { start: 0.85, end: 0 },
      tint: [P.spark, 0xfff6dc],
      blendMode: "ADD",
      emitting: false,
    });
    fx.add(trail);

    const em = { burst, stars, dust, trail, confetti: null, riverSparkles: null };

    if (!reduced && L) {
      const confetti = scene.add.particles(0, 0, "fx_petal", {
        x: { min: L.river.x, max: L.river.x + L.river.w },
        y: { min: L.river.y - 8, max: L.river.y + 6 },
        speedY: { min: 42, max: 98 },
        speedX: { min: -30, max: 30 },
        gravityY: 26,
        lifespan: { min: 1800, max: 2800 },
        rotate: { min: 0, max: 360 },
        scale: { start: 0.4, end: 0.32 },
        alpha: { start: 0.95, end: 0 },
        tint: [P.spark, 0xff9ecb, 0x9be8dc, 0xffe9a8, 0xc9b6ff],
        frequency: 28,
        quantity: 1,
        maxAliveParticles: 44,
        emitting: false,
      });
      fx.add(confetti);
      em.confetti = confetti;

      const riverSparkles = scene.add.particles(0, 0, "spark", {
        x: { min: L.river.x + 14, max: L.river.x + L.river.w - 14 },
        y: { min: L.river.y + 16, max: L.river.y + L.river.h - 8 },
        lifespan: { min: 1700, max: 3000 },
        speedY: { min: -9, max: -2 },
        speedX: { min: -5, max: 5 },
        scale: { start: 0.14, end: 0.32 },
        alpha: { start: 0.55, end: 0 },
        tint: [P.spark, 0xffffff],
        blendMode: "ADD",
        frequency: 360,
        quantity: 1,
        maxAliveParticles: 16,
      });
      amb.add(riverSparkles);
      em.riverSparkles = riverSparkles;
    }
    this.emitters = em;
  }

  destroyEmitters() {
    const em = this.emitters;
    if (!em) return;
    for (const key of Object.keys(em)) {
      const e = em[key];
      if (e && typeof e.destroy === "function") { try { e.destroy(); } catch (err) {} }
    }
    this.emitters = null;
  }

  fxRing(x, y, sizeCss, colour, opts = {}) {
    const scene = this.scene;
    if (scene.reducedMotion() || !scene.layers || !scene.layers.fx) return null;
    const img = scene.add.image(x, y, "fx_ring")
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(colour)
      .setAlpha(opts.alpha != null ? opts.alpha : 0.9);
    const base = sizeCss / (FX_TEX.ring * TEX_SCALE);
    img.setScale(base * (opts.from || 0.4));
    scene.layers.fx.add(img);
    scene.tweens.add({
      targets: img,
      scaleX: base * (opts.to || 1.25),
      scaleY: base * (opts.to || 1.25),
      alpha: 0,
      delay: opts.delay || 0,
      duration: opts.duration || 320,
      ease: "Cubic.easeOut",
      onComplete: () => { if (img.active) img.destroy(); },
    });
    return img;
  }

  fxStar(x, y, sizeCss, colour, opts = {}) {
    const scene = this.scene;
    if (scene.reducedMotion() || !scene.layers || !scene.layers.fx) return null;
    const four = !!opts.four;
    const key = four ? "fx_star4" : "fx_star";
    const logical = four ? FX_TEX.star4 : FX_TEX.star;
    const base = sizeCss / (logical * TEX_SCALE);
    const x0 = x, y0 = y;
    const img = scene.add.image(x0, y0, key)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(colour)
      .setScale(base * (opts.from || 0.25))
      .setAlpha(0);
    if (opts.rot != null) img.setRotation(opts.rot);
    scene.layers.fx.add(img);
    scene.tweens.chain({
      targets: img,
      tweens: [
        { scaleX: base, scaleY: base, alpha: 1, delay: opts.delay || 0, duration: opts.inDur || 150, ease: "Back.easeOut" },
        {
          x: x0 + (opts.dx || 0), y: y0 + (opts.dy || 0), rotation: img.rotation + (opts.spin || 0),
          scaleX: base * 0.35, scaleY: base * 0.35, alpha: 0,
          duration: opts.outDur || 420, ease: "Sine.easeIn",
        },
      ],
      onComplete: () => { if (img.active) img.destroy(); },
    });
    return img;
  }

  floatText(x, y, text, opts = {}) {
    const scene = this.scene;
    if (scene.reducedMotion() || !scene.layers || !scene.layers.fx) return null;
    const t = scene.makeLabel(x, y, text, opts.size || 12, { color: opts.color || "#F7CE3E", fontStyle: "bold" });
    t.setAlpha(0);
    scene.layers.fx.add(t);
    const rise = opts.rise || 26;
    scene.tweens.chain({
      targets: t,
      tweens: [
        { y: y - rise * 0.45, alpha: 1, scaleX: 1.08, scaleY: 1.08, delay: opts.delay || 0, duration: 140, ease: "Back.easeOut" },
        { y: y - rise, alpha: 0, scaleX: 1, scaleY: 1, duration: opts.dur || 520, ease: "Sine.easeIn" },
      ],
      onComplete: () => { if (t.active) t.destroy(); },
    });
    return t;
  }

  burstAt(x, y, n) {
    if (this.scene.reducedMotion()) return;
    const em = this.emitters && this.emitters.burst;
    if (em) em.explode(n, x, y);
  }

  starsAt(x, y, n) {
    if (this.scene.reducedMotion()) return;
    const em = this.emitters && this.emitters.stars;
    if (em) em.explode(n, x, y);
  }

  dustAt(x, y, n) {
    if (this.scene.reducedMotion()) return;
    const em = this.emitters && this.emitters.dust;
    if (em) em.explode(n, x, y);
  }

  /* ======================= audio cues ======================= */
  /* Same event → sound mapping as the legacy playEvent(), centralised so
     reduced motion still gets the full soundscape. */
  eventSound(ev) {
    if (!ev) return;
    const save = this.scene.save;
    switch (ev.type) {
      case "roll": audio.whoosh(); vibrate(save, 15); break;
      case "bump": audio.boop(); vibrate(save, 20); break;
      case "whistle":
        audio.tone(900, 0.1, "sine", 0.16);
        audio.tone(1250, 0.22, "sine", 0.12);
        break;
      case "land": audio.tone(300, 0.1, "triangle", 0.15); break;
      case "collect":
        audio.chime(ev.index != null ? ev.index : (ev.carried || 1));
        vibrate(save, 10);
        break;
      case "depart": audio.cheer(); break;
      case "reveal": audio.tone(660, 0.15, "sine", 0.15); break;
      case "gateOpen": audio.tone(440, 0.2, "triangle", 0.15); break;
      case "sleepy": audio.tone(240, 0.18, "sine", 0.1); break;
      case "noMat": audio.boop(); break;
      case "win": audio.win(); vibrate(save, [60, 40, 60]); break;
      case "stuck": audio.tone(220, 0.3, "sine", 0.15); break;
    }
  }

  /* ======================= move choreography ======================= */

  playMove(payload, finish) {
    const scene = this.scene;
    const session = scene.session;
    const L = scene.layout;
    const reduced = scene.reducedMotion();
    if (!session || !L) { finish(); return; }

    this.counts.moves++;
    const { events, troupeId } = payload || {};
    const evs = events || [];
    this.lastMove = { id: troupeId, events: evs.map(e => e.type), hops: 0, pops: 0, pips: 0 };

    const rollEv = evs.find(e => e.type === "roll");
    const landEv = evs.find(e => e.type === "land");
    const view = scene.views.troupes.get(troupeId);
    const matIdx = landEv ? landEv.mat : -1;
    const matView = matIdx >= 0 ? scene.views.mats[matIdx] : null;

    const finishOnce = () => {
      if (!scene.session || !scene.session.animBusy) return;
      scene.session.finishMove();
      if (scene.pendingResize) scene.applyViewport();
    };
    const schedule = (ms, fn) => this.schedule(ms, fn);

    if (!view || !matView || !rollEv) {
      for (const ev of evs) this.eventSound(ev);
      schedule(reduced ? 40 : 80, finishOnce);
      return;
    }
    if (rollEv) this.eventSound(rollEv);

    const dirAng = scene.troupeAngle(view.t.head, rollEv.dir != null ? rollEv.dir : view.dir);
    const [hx, hy] = view.cellPx[0];
    const launchX = hx + Math.cos(dirAng) * L.R;
    const launchY = hy + Math.sin(dirAng) * L.R;
    const [mx, my] = matSlotCenter(L, matIdx);
    const targetX = mx;
    const targetY = my + L.pandaLocalY;
    const cont = view.cont;

    // hand the troupe over to the fx layer for its flight
    scene.dynTroupes.remove(cont);
    scene.layers.fx.add(cont);
    view.arrowG.setVisible(false);
    for (const bl of view.blankets) bl.setVisible(false);
    if (view.lineG) {
      scene.tweens.killTweensOf(view.lineG);
      view.lineG.setAlpha(1);
      scene.tweens.add({
        targets: view.lineG, alpha: 0,
        duration: reduced ? 40 : 90, ease: "Quad.easeOut",
      });
    }
    for (const sh of view.shadows || []) {
      scene.tweens.killTweensOf(sh);
      sh.setAlpha(0.42);
      scene.tweens.add({
        targets: sh, alpha: 0,
        duration: reduced ? 40 : 110, ease: "Quad.easeOut",
      });
    }

    const pandas = view.pandas;
    const nP = pandas.length;
    const pandaPx = L.R * 1.9;
    const targetPandaBox = L.matPandaPx * 1.15;
    const endScale = targetPandaBox / pandaPx;
    const landScale = reduced ? endScale : endScale * 0.86;
    // spin like a wheel in the direction of travel: clockwise to the right,
    // counter-clockwise to the left
    const spinDir = Math.cos(dirAng) < -0.01 ? -1 : 1;

    for (const im of pandas) {
      scene.tweens.killTweensOf(im);
      if (im.baseX != null) im.x = im.baseX;
      if (im.baseY != null) im.y = im.baseY;
      const bs = im.baseScale || im.scaleX;
      im.setScale(bs, bs).setAlpha(1).setVisible(true).setRotation(im.baseRot || 0);
    }
    scene.tweens.killTweensOf(cont);
    cont.setPosition(hx, hy).setScale(1).setRotation(0);

    const smooth = (t) => {
      t = clamp(t, 0, 1);
      return t * t * (3 - 2 * t);
    };

    /* Each panda somersaults around its own centre (never around the head
       cell); trailing pandas tuck into the head and fade as the troupe
       lands so the hand-off to the single upright mat panda is seamless. */
    const applyPose = (turn, tuck, fade, baseBlend) => {
      for (let idx = 0; idx < nP; idx++) {
        const im = pandas[idx];
        if (!im.active) continue;
        const bs = im.baseScale || im.scaleX;
        const bx = im.baseX != null ? im.baseX : 0;
        const by = im.baseY != null ? im.baseY : 0;
        if (idx === nP - 1) {
          im.x = bx; im.y = by;
          im.setScale(bs, bs).setAlpha(1);
        } else {
          const k = 1 - tuck;
          const sc = bs * (1 - 0.45 * tuck);
          im.x = bx * k;
          im.y = by * k;
          im.setScale(sc, sc).setAlpha(Math.max(0, 1 - fade));
        }
        im.setRotation((im.baseRot || 0) * baseBlend + spinDir * turn * TAU);
      }
    };

    scene.previewG.clear();
    scene.previewActive = false;

    const actions = [];
    for (const ev of evs) {
      if (ev.type === "collect" || ev.type === "depart" || ev.type === "gateOpen" || ev.type === "reveal") actions.push(ev);
    }
    const speed = (!reduced && evs.length > 6) ? 1.6 : 1;
    const dAct = (ms) => Math.round(ms / speed);

    const land = () => {
      if (cont && cont.active) cont.destroy();
      if (matView && matView.cont && matView.cont.active) {
        matView.setOccupant(view.colour, view.size, 0, true);
        matView.bounce();
        matView.pulse();
        if (!reduced) {
          this.fxRing(targetX, targetY, L.R * 2.5, 0xffe9a8, { duration: 340, alpha: 0.85 });
          this.dustAt(targetX, targetY + L.matH * 0.55, 5);
          this.burstAt(targetX, targetY, 10);
        }
      }
      this.counts.lands++;
      this.eventSound({ type: "land" });
      schedule(reduced ? 30 : dAct(80), () => playActions(0));
    };

    const playActions = (i) => {
      if (i >= actions.length) { schedule(reduced ? 36 : dAct(100), finishOnce); return; }
      const a = actions[i];
      this.eventSound(a);
      if (a.type === "collect") this.collectAction(a, scene.views.mats[a.mat], () => playActions(i + 1), { reduced, speed, dAct });
      else if (a.type === "depart") this.departAction(a, scene.views.mats[a.mat], () => playActions(i + 1), { reduced, speed, dAct });
      else if (a.type === "gateOpen") {
        this.openGate(a);
        schedule(reduced ? 36 : dAct(140), () => playActions(i + 1));
      } else if (a.type === "reveal") {
        this.revealTroupe(scene.views.troupes.get(a.troupeId));
        schedule(reduced ? 36 : dAct(230), () => playActions(i + 1));
      } else playActions(i + 1);
    };

    if (reduced) {
      const proxy = { t: 0 };
      scene.tweens.add({
        targets: proxy, t: 1, duration: this.dur(420), ease: "Quad.easeOut",
        onUpdate: () => {
          const e = proxy.t;
          cont.x = hx + (targetX - hx) * e;
          cont.y = hy + (targetY - hy) * e - Math.sin(e * Math.PI) * L.R * 0.25;
          cont.setScale(1 + (landScale - 1) * e);
          for (let idx = 0; idx < nP; idx++) {
            const im = pandas[idx];
            if (!im.active) continue;
            im.setRotation((im.baseRot || 0) * (1 - e));
            if (idx === nP - 1) continue;
            const bs = im.baseScale || im.scaleX;
            const bx = im.baseX != null ? im.baseX : 0;
            const by = im.baseY != null ? im.baseY : 0;
            im.x = bx * (1 - e);
            im.y = by * (1 - e);
            im.setScale(bs * (1 - 0.45 * e), bs * (1 - 0.45 * e)).setAlpha(1 - e);
          }
        },
        onComplete: land,
      });
      return;
    }

    /* ---- unreduced: two hopping beats + a full forward somersault ---- */
    this.counts.hops += 2;
    this.lastMove.hops = 2;
    const H = { ant: 0, h1: 0, h2: 0, fly: 0, trail: -1 };
    const midX = hx + (launchX - hx) * 0.5;
    const midY = hy + (launchY - hy) * 0.5;

    const trail = this.emitters && this.emitters.trail;
    scene.tweens.chain({
      targets: H,
      tweens: [
        {
          ant: 1, duration: 85, ease: "Quad.easeOut",
          onUpdate: () => {
            const e = H.ant;
            cont.setScale(1 - 0.12 * e, 1 + 0.1 * e);
            applyPose(-0.06 * e, 0, 0, 1 - e);
          },
          onComplete: () => { this.dustAt(hx, hy + L.R * 0.42, 4); },
        },
        {
          h1: 1, duration: 135, ease: "Quad.easeOut",
          onUpdate: () => {
            const e = H.h1;
            const s = Math.sin(e * Math.PI);
            cont.x = hx + (midX - hx) * e;
            cont.y = hy + (midY - hy) * e - s * L.R * 0.62;
            cont.setScale(
              0.88 + 0.10 * e + 0.16 * s,
              1.10 - 0.10 * e + 0.10 * s,
            );
            applyPose(-0.06 + 0.36 * e, 0, 0, 0);
          },
        },
        {
          h2: 1, duration: 140, ease: "Linear",
          onUpdate: () => {
            const e = H.h2;
            const s = Math.sin(e * Math.PI);
            cont.x = midX + (launchX - midX) * e;
            cont.y = midY + (launchY - midY) * e - s * L.R * 0.85;
            cont.setScale(0.98 + 0.02 * e + 0.10 * s, 1 + 0.12 * s);
            applyPose(0.30 + 0.32 * e, 0, 0, 0);
          },
          onComplete: () => {
            for (let k = 0; k < 3; k++) this.dustAt(launchX, launchY + L.R * 0.2, 1);
          },
        },
        {
          fly: 1, duration: 400, ease: "Cubic.easeInOut",
          onUpdate: () => {
            const e = H.fly;
            const lift = clamp(L.R * 2.1, 34, 92);
            const s = Math.sin(e * Math.PI);
            cont.x = launchX + (targetX - launchX) * e;
            cont.y = launchY + (targetY - launchY) * e - s * lift;
            const g = 1 + (landScale - 1) * e;
            cont.setScale(g * (1 - 0.04 * s), g * (1 + 0.06 * s));
            const tuck = smooth((e - 0.18) / 0.72);
            const fade = smooth((e - 0.58) / 0.42);
            applyPose(0.62 + 0.38 * e, tuck, fade, 0);
            const step = Math.floor(e * 9);
            if (step !== H.trail) {
              H.trail = step;
              if (trail) trail.emitParticleAt(cont.x, cont.y, 1);
            }
          },
        },
      ],
      onComplete: land,
    });
  }

  collectAction(ev, mv, done, opts) {
    const scene = this.scene, L = scene.layout, reduced = opts.reduced;
    const lane = this.findLane(ev.colour);
    this.counts.pops++;
    if (this.lastMove) this.lastMove.pops++;
    if (!mv) {
      this.popLane(lane, ev.colour, reduced);
      this.schedule(reduced ? 30 : opts.dAct(60), done);
      return;
    }
    const hex = colNum(ev.colour);
    this.popLane(lane, ev.colour, reduced);
    if (reduced) {
      mv.setCarried(ev.carried, ev.cap);
      mv.pulse();
      this.schedule(30, done);
      return;
    }
    const cx = mv.cont.x, cy = mv.cont.y;
    const tx = cx, ty = cy + L.matH * 0.24;
    const sx = lane ? lane.fx : L.river.x + L.river.w / 2;
    const sy = lane ? lane.cy : L.river.y + L.river.h / 2;
    const sr = lane ? lane.r : 14;
    const key = ensureLanternTexture(scene, (scene.save && scene.save.shape) || "round", ev.colour,
      !!(scene.save && scene.save.settings && scene.save.settings.largeSym));
    const ghostScale = sr / (LANTERN_TEX.r * TEX_SCALE);
    const ghost = scene.add.container(sx, sy);
    const gGlow = scene.add.image(0, 0, "glow")
      .setTint(hex).setBlendMode(Phaser.BlendModes.ADD)
      .setDisplaySize(sr * 4.6, sr * 4.6).setAlpha(0.5);
    ghost.add(gGlow);
    const gImg = scene.add.image(0, 0, key).setOrigin(0.5, LANTERN_TEX.originY).setScale(ghostScale);
    ghost.add(gImg);
    scene.layers.fx.add(ghost);

    const p = { t: 0, trail: -1 };
    const fromX = sx, fromY = sy;
    const arc = clamp(Math.abs(ty - fromY) * 0.34, 24, 86);
    const trail = this.emitters && this.emitters.trail;
    scene.tweens.add({
      targets: p, t: 1, duration: opts.dAct(340), ease: "Cubic.easeInOut",
      onUpdate: () => {
        const e = p.t;
        ghost.x = fromX + (tx - fromX) * e;
        ghost.y = fromY + (ty - fromY) * e - Math.sin(e * Math.PI) * arc;
        ghost.rotation = Math.sin(e * Math.PI * 2) * 0.2;
        gImg.setScale(ghostScale * (1 - 0.28 * e));
        gGlow.setAlpha(0.5 * (1 - 0.5 * e));
        const step = Math.floor(e * 7);
        if (step !== p.trail) {
          p.trail = step;
          if (trail) trail.emitParticleAt(ghost.x, ghost.y, 1);
        }
      },
      onComplete: () => {
        if (ghost.active) ghost.destroy();
        mv.setCarried(ev.carried, ev.cap);
        mv.pulse();
        this.popPip(mv, ev.carried, ev.cap);
        this.fxRing(tx, ty, L.matW * 0.6, hex, { duration: 300, alpha: 0.8 });
        this.burstAt(tx, ty, 6);
        this.starsAt(tx, ty, 3);
        this.schedule(40, done);
      },
    });
  }

  departAction(ev, mv, done, opts) {
    const scene = this.scene, L = scene.layout, reduced = opts.reduced;
    this.counts.departures++;
    if (!mv) {
      this.schedule(reduced ? 30 : opts.dAct(60), done);
      return;
    }
    if (reduced) {
      mv.setOccupant(null, 0, 0, false);
      this.schedule(30, done);
      return;
    }
    const baseY = mv.panda.y, baseR = mv.panda.rotation;
    scene.tweens.killTweensOf(mv.panda);
    scene.tweens.add({
      targets: mv.panda,
      y: baseY - L.matH * 1.2, rotation: baseR + 0.55,
      scaleX: mv.pandaBaseX * 0.72, scaleY: mv.pandaBaseY * 0.72,
      alpha: 0, duration: opts.dAct(260), ease: "Quad.easeIn",
    });
    scene.tweens.add({
      targets: mv.cont, rotation: 0.035, duration: opts.dAct(120), yoyo: true, ease: "Sine.easeInOut",
    });
    const cx = mv.cont.x, cy = mv.cont.y;
    this.fxRing(cx, cy, L.matW * 0.95, 0xffe08a, { duration: 320, alpha: 0.85 });
    this.burstAt(cx, cy, 7);
    this.starsAt(cx, cy, 4);
    this.schedule(opts.dAct(260), () => {
      if (!mv.cont || !mv.cont.active) { done(); return; }
      mv.setOccupant(null, 0, 0, false);
      mv.cont.setAlpha(1).setRotation(0);
      mv.panda.setRotation(0);
      scene.tweens.add({
        targets: mv.freeTxt, scaleX: { from: 0.55, to: 1 }, scaleY: { from: 0.55, to: 1 },
        duration: 180, ease: "Back.easeOut",
      });
      this.schedule(opts.dAct(50), done);
    });
  }

  /* ======================= river lantern pops ======================= */

  findLane(colour) {
    const lanes = this.scene.riverLanes || [];
    for (const lane of lanes) {
      if (lane.queue && lane.queue.length && lane.queue[0] === colour) return lane;
    }
    return null;
  }

  slotX(lane, i) { return lane.fx + lane.step * i; }
  slotScale(lane, i) { return lane.sc * (i === 0 ? 1 : 0.78); }

  popLane(lane, colour, reduced) {
    if (!lane) return;
    const scene = this.scene;
    const hex = colNum(colour);
    const queue = lane.queue;
    const popped = lane.imgs.shift();
    queue.shift();
    const nextColour = queue.length ? queue[0] : null;

    if (reduced) {
      if (popped && popped.destroy) { try { popped.destroy(); } catch (e) {} }
      lane.imgs.forEach((img, i) => {
        if (!img.active) return;
        img.setPosition(this.slotX(lane, i), lane.cy);
        const sc = this.slotScale(lane, i);
        img.setScale(sc, sc).setAlpha(i === 0 ? 1 : 0.94);
      });
      // refill the tail of the visible window instantly from the queue
      while (lane.imgs.length < Math.min(lane.showCount, queue.length)) {
        const i = lane.imgs.length;
        const col = queue[i];
        const key = ensureLanternTexture(scene, lane.shape, col, lane.largeSym, false);
        const sx = this.slotScale(lane, i);
        const img = scene.add.image(this.slotX(lane, i), lane.cy, key)
          .setOrigin(0.5, LANTERN_TEX.originY)
          .setScale(sx, sx)
          .setAlpha(i === 0 ? 1 : 0.94);
        lane.bob.add(img);
        lane.imgs.push(img);
      }
      lane.entry.colour = nextColour;
      lane.entry.img = lane.imgs[0] || null;
      if (nextColour) {
        if (lane.glow && lane.glow.active) lane.glow.setTint(colNum(nextColour)).setAlpha(0.48);
        if (lane.nextLbl && lane.nextLbl.active) lane.nextLbl.setAlpha(1).setColor(colourInfo(nextColour).hex);
      } else {
        if (lane.glow && lane.glow.active) lane.glow.setAlpha(0.06);
        if (lane.ring && lane.ring.active) lane.ring.setAlpha(0.15);
        if (lane.nextLbl && lane.nextLbl.active) lane.nextLbl.setAlpha(0.15);
      }
      return;
    }

    const fx = lane.fx, cy = lane.cy, r = lane.r;
    this.fxRing(fx, cy, r * 3.1, hex, { duration: 330, alpha: 0.95 });
    const flash = scene.add.image(fx, cy, "glow")
      .setTint(hex).setBlendMode(Phaser.BlendModes.ADD)
      .setDisplaySize(r * 4.6, r * 4.6).setAlpha(0.85);
    scene.layers.fx.add(flash);
    scene.tweens.add({
      targets: flash, scaleX: flash.scaleX * 1.7, scaleY: flash.scaleY * 1.7, alpha: 0,
      duration: 360, ease: "Cubic.easeOut",
      onComplete: () => { if (flash.active) flash.destroy(); },
    });
    this.burstAt(fx, cy - r * 0.4, 7);
    this.starsAt(fx, cy - r * 0.4, 4);

    if (popped && popped.active) {
      scene.tweens.killTweensOf(popped);
      scene.tweens.add({
        targets: popped,
        y: popped.y - r * 0.75,
        scaleX: popped.scaleX * 1.45,
        scaleY: popped.scaleY * 1.45,
        rotation: popped.rotation + 0.3,
        alpha: 0,
        duration: 220,
        ease: "Cubic.easeOut",
        onComplete: () => { if (popped.active) popped.destroy(); },
      });
    }

    // followers slide one slot towards the front
    lane.imgs.forEach((img, i) => {
      if (!img.active) return;
      scene.tweens.killTweensOf(img);
      img.setAlpha(i === 0 ? 1 : 0.94);
      const sx = this.slotScale(lane, i);
      scene.tweens.add({
        targets: img,
        x: this.slotX(lane, i), scaleX: sx, scaleY: sx,
        duration: 210, delay: Math.min(60, i * 14), ease: "Cubic.easeOut",
      });
    });

    // refill the tail of the visible window from the queue
    while (lane.imgs.length < Math.min(lane.showCount, queue.length)) {
      const i = lane.imgs.length;
      const col = queue[i];
      const key = ensureLanternTexture(scene, lane.shape, col, lane.largeSym, false);
      const sx = this.slotScale(lane, i);
      const img = scene.add.image(this.slotX(lane, i) + lane.step * 0.75, cy, key)
        .setOrigin(0.5, LANTERN_TEX.originY)
        .setScale(sx * 0.8, sx * 0.8)
        .setAlpha(0);
      lane.bob.add(img);
      lane.imgs.push(img);
      scene.tweens.add({
        targets: img, x: this.slotX(lane, i), scaleX: sx, scaleY: sx, alpha: i === 0 ? 1 : 0.94,
        duration: 240, delay: 55 + i * 16, ease: "Back.easeOut",
      });
    }

    lane.entry.colour = nextColour;
    lane.entry.img = lane.imgs[0] || null;
    if (nextColour) {
      const nhex = colNum(nextColour);
      if (lane.glow && lane.glow.active) {
        lane.glow.setTint(nhex);
        scene.tweens.killTweensOf(lane.glow);
        scene.tweens.add({
          targets: lane.glow, alpha: 0.4, duration: 160, yoyo: true, ease: "Sine.easeOut",
          onComplete: () => { if (lane.glow && lane.glow.active) lane.glow.alpha = 0.48; },
        });
      }
      if (lane.nextLbl && lane.nextLbl.active) lane.nextLbl.setColor(colourInfo(nextColour).hex);
      this.fxRing(fx, cy, r * 2.7, nhex, { duration: 300, delay: 150, alpha: 0.42 });
    } else {
      if (lane.glow && lane.glow.active) scene.tweens.add({ targets: lane.glow, alpha: 0.05, duration: 200 });
      if (lane.ring && lane.ring.active) scene.tweens.add({ targets: lane.ring, alpha: 0, duration: 200 });
      if (lane.nextLbl && lane.nextLbl.active) scene.tweens.add({ targets: lane.nextLbl, alpha: 0, duration: 200 });
    }
  }

  popPip(mv, carried, cap) {
    const scene = this.scene, L = scene.layout;
    if (scene.reducedMotion()) return;
    const capN = Math.max(1, cap || 2);
    const sp = clamp(L.matW * 0.1, 7, 12);
    const x = mv.cont.x + (-((capN - 1) * sp) / 2 + Math.max(0, carried - 1) * sp);
    const y = mv.cont.y + L.matH * 0.24;
    this.counts.pipPops++;
    if (this.lastMove) this.lastMove.pips = (this.lastMove.pips || 0) + 1;
    this.fxRing(x, y, sp * 1.9, 0xffe08a, { duration: 260, alpha: 0.9 });
    this.fxStar(x, y, sp * 1.9, 0xfff2b8, { four: true, dy: -10, inDur: 110, outDur: 300 });
  }

  /* Called by GameScene.syncPips when finishing a move lights new pips. */
  pulsePips(from, to) {
    const scene = this.scene, L = scene.layout;
    if (scene.reducedMotion() || !L) return;
    const n = 12;
    const gap = Math.max(9, Math.min(24, (scene.W - 110) / n));
    const y = L.progressY;
    for (let i = Math.max(0, from); i < Math.min(n, to); i++) {
      const x = scene.W / 2 + (i - (n - 1) / 2) * gap;
      const delay = (i - Math.max(0, from)) * 45;
      this.fxRing(x, y, 18, 0xffe08a, { duration: 300, delay, alpha: 0.9 });
      this.fxStar(x, y, 15, 0xfff2b8, { four: true, dy: -12, delay, inDur: 120, outDur: 280 });
      this.counts.pipPops++;
    }
  }

  /* ======================= reveal / gate / reject ======================= */

  revealTroupe(view) {
    if (!view) return;
    const scene = this.scene, L = scene.layout;
    const reduced = scene.reducedMotion();
    this.counts.reveals++;
    view.sleepy = false;
    view.arrowG.setVisible(true);
    if (reduced) {
      for (const bl of view.blankets) bl.setVisible(false);
      for (const im of view.pandas) {
        im.setVisible(true);
        const base = im.baseScale || im.scaleX;
        im.setScale(base, base);
      }
      return;
    }
    view.blankets.forEach((bl, idx) => {
      if (!bl.active) return;
      const bx = bl.x, by = bl.y, br = bl.rotation;
      scene.tweens.killTweensOf(bl);
      scene.tweens.add({
        targets: bl,
        x: bx + (idx % 2 ? 1 : -1) * L.R * 0.55,
        y: by - L.R * 1.15,
        rotation: br + (idx % 2 ? 0.65 : -0.65),
        alpha: 0,
        duration: 300,
        delay: idx * 26,
        ease: "Cubic.easeOut",
        onComplete: () => {
          if (bl.active) bl.setVisible(false).setAlpha(1).setRotation(br).setPosition(bx, by);
        },
      });
    });
    view.pandas.forEach((im, idx) => {
      if (!im.active) return;
      const base = im.baseScale || im.scaleX;
      im.setVisible(true).setScale(base * 0.35, base * 0.35).setAlpha(1);
      scene.tweens.add({
        targets: im, scaleX: base, scaleY: base,
        duration: 320, delay: 70 + idx * 34, ease: "Back.easeOut",
      });
    });
    const [hx, hy] = view.cellPx[0];
    this.fxRing(hx, hy, L.R * 2.6, 0xffe9a8, { duration: 380 });
    this.starsAt(hx, hy, 8);
    this.floatText(hx, hy - L.R * 0.6, "!", { size: Math.max(11, L.R * 0.5), color: "#F7CE3E", rise: 24 });
  }

  openGate(ev) {
    const scene = this.scene, L = scene.layout;
    const gv = scene.views.gates.find(v => v.g.q === ev.q && v.g.r === ev.r);
    if (!gv) return;
    gv.g.open = true;
    gv.draw();
    this.counts.gates++;
    if (scene.reducedMotion()) return;
    scene.tweens.killTweensOf(gv.frame);
    scene.tweens.add({
      targets: gv.frame,
      scaleX: gv.frame.scaleX * 1.16, scaleY: gv.frame.scaleY * 1.16,
      duration: 130, yoyo: true, ease: "Quad.easeOut",
    });
    this.fxRing(gv.px, gv.py, L.R * 2.1, 0xffe08a, { duration: 340 });
    this.starsAt(gv.px, gv.py, 10);
    this.burstAt(gv.px, gv.py, 8);
  }

  reject(p) {
    this.counts.bumps++;
    const scene = this.scene, s = scene.session, L = scene.layout;
    if (p.reason === "blocked") this.eventSound({ type: "bump" });
    else if (p.reason === "sleepy") this.eventSound({ type: "sleepy" });
    else if (p.reason === "noMat") this.eventSound({ type: "noMat" });
    if (scene.reducedMotion() || !L) return;
    const view = scene.views.troupes.get(p.troupeId);
    if (p.reason === "blocked") {
      let bx = null, by = null;
      if (s && s.state && view) {
        const t = s.state.troupes.find(x => x.id === p.troupeId);
        if (t) {
          const occ = occSet(s.state, t.id);
          for (const c of pathCells(s.state, t)) {
            if (occ.has(keyCell(c))) { [bx, by] = hexToPixel(L, c[0], c[1]); break; }
          }
        }
      }
      if (bx != null) {
        this.fxRing(bx, by, L.R * 1.55, 0xff6b5a, { duration: 320, alpha: 0.95 });
        this.floatText(bx, by - L.R * 0.5, "✕", { size: Math.max(11, L.R * 0.45), color: "#FF7B6B", rise: 14, dur: 340 });
      }
      if (view && view.cont && view.cont.active) {
        const baseX = view.cont.x, baseY = view.cont.y;
        const a = scene.troupeAngle(view.t.head, view.dir);
        const dx = Math.cos(a) * L.R * 0.22, dy = Math.sin(a) * L.R * 0.22;
        scene.tweens.killTweensOf(view.cont);
        scene.tweens.chain({
          targets: view.cont,
          tweens: [
            { x: baseX + dx, y: baseY + dy, scaleX: 0.96, scaleY: 1.04, duration: 70, ease: "Quad.easeOut" },
            { x: baseX, y: baseY, scaleX: 1, scaleY: 1, duration: 90, ease: "Back.easeOut" },
          ],
        });
        this.dustAt(baseX, baseY + L.R * 0.42, 4);
      }
    } else if (p.reason === "sleepy") {
      if (view && view.cont && view.cont.active) {
        const baseX = view.cont.x;
        scene.tweens.killTweensOf(view.cont);
        scene.tweens.add({
          targets: view.cont, x: baseX + L.R * 0.08, duration: 45, yoyo: true, repeat: 3, ease: "Sine.easeInOut",
          onComplete: () => { if (view.cont.active) view.cont.setX(baseX); },
        });
        const [hx, hy] = view.cellPx[0];
        for (let i = 0; i < 3; i++) {
          this.floatText(hx + (i - 1) * L.R * 0.34, hy - L.R * 0.5, "z", {
            size: Math.max(9, L.R * (0.34 + i * 0.06)), color: "#DCE9FF",
            rise: 28, dur: 620, delay: i * 130,
          });
        }
      }
    } else if (p.reason === "noMat") {
      for (const mv of scene.views.mats) {
        this.fxRing(mv.cont.x, mv.cont.y, L.matW * 1.05, 0xff6b5a, { duration: 300, delay: mv.i * 50, alpha: 0.6 });
      }
      if (view && view.cont && view.cont.active) {
        const baseX = view.cont.x;
        scene.tweens.killTweensOf(view.cont);
        scene.tweens.add({
          targets: view.cont, x: baseX + L.R * 0.08, duration: 45, yoyo: true, repeat: 2, ease: "Sine.easeInOut",
          onComplete: () => { if (view.cont.active) view.cont.setX(baseX); },
        });
      }
    } else if (view && view.cont && view.cont.active) {
      const baseX = view.cont.x;
      scene.tweens.add({ targets: view.cont, x: baseX + L.R * 0.05, duration: 40, yoyo: true, repeat: 1, ease: "Sine.easeInOut" });
    }
  }

  /* ======================= helpers ======================= */

  /* Whistle: radial wave from the river and every sleeper wakes together.
     sleepers are the views captured before the state swap, so blankets are
     still visible here. */
  playWhistle(payload, finish) {
    const scene = this.scene, L = scene.layout;
    const reduced = scene.reducedMotion();
    this.counts.whistles++;
    this.eventSound({ type: "whistle" });
    if (!L || !scene.views) { finish(); return; }
    const sleepers = [];
    for (const v of scene.views.troupes.values()) {
      if (v && v.sleepy) sleepers.push(v);
    }
    if (reduced) {
      for (const v of sleepers) this.revealTroupe(v);
      this.schedule(60, finish);
      return;
    }
    const cx = scene.W / 2, cy = L.river.y + L.river.h / 2;
    const span = Math.max(scene.W, scene.H);
    this.fxRing(cx, cy, span * 0.9, 0xffe9a8, { duration: 520, alpha: 0.55, to: 1.5 });
    this.fxRing(cx, cy, span * 0.5, 0xfff6dc, { duration: 420, delay: 60, alpha: 0.65, to: 1.35 });
    sleepers.forEach((v, i) => {
      this.schedule(70 + i * 85, () => this.revealTroupe(v));
    });
    const total = sleepers.length ? 120 + (sleepers.length - 1) * 85 + 210 : 200;
    this.schedule(total, finish);
  }

  /* Spare mat: celebratory ring/stars on the newly opened fifth mat. */
  playSpareMat(view) {
    this.counts.spareMats++;
    const scene = this.scene, L = scene.layout;
    if (!view || !view.cont || scene.reducedMotion() || !L) return;
    const cx = view.cont.x, cy = view.cont.y;
    this.fxRing(cx, cy, L.matW * 1.1, 0xffe08a, { duration: 380 });
    this.fxRing(cx, cy, L.matW * 1.35, 0xfff6dc, { duration: 460, delay: 60, alpha: 0.7 });
    this.starsAt(cx, cy, 8);
    this.dustAt(cx, cy + L.matH * 0.4, 4);
    this.floatText(cx, cy - L.matH * 0.9, "+1", {
      size: Math.max(11, L.R * 0.45), color: "#F7CE3E", rise: 24,
    });
  }

  hintFlash(payload) {
    this.counts.hints++;
    const scene = this.scene, L = scene.layout;
    if (!payload || payload.troupeId == null || scene.reducedMotion() || !L) return;
    const view = scene.views.troupes.get(payload.troupeId);
    if (!view) return;
    const [hx, hy] = view.cellPx[0];
    this.fxRing(hx, hy, L.R * 2.3, 0xffe08a, { duration: 420, alpha: 0.85 });
  }

  /* ======================= win cascade ======================= */

  win() {
    const scene = this.scene, L = scene.layout;
    this.counts.winCascades++;
    this.eventSound({ type: "win" });
    this.cancelTimers();
    if (scene.reducedMotion() || !L || !scene.views) { this.lastCascade = null; return; }
    this.winCascadeActive = true;
    const W = scene.W;
    const R_ = L.river;
    const cols = [0xffd166, 0xff8fa3, 0x7ee0d0, 0xffe9a8, 0xb59cff, 0xf7ce3e];
    const cascade = { rings: 0, bursts: 0, stars: 0 };
    this.lastCascade = cascade;

    // 1) lantern-light pop wave across the river
    const nWave = 14;
    for (let i = 0; i < nWave; i++) {
      this.schedule(40 + i * 46, () => {
        const x = R_.x + 28 + ((R_.w - 56) * i) / (nWave - 1);
        const y = R_.y + R_.h * (0.5 + (i % 2 ? 0.14 : -0.12));
        const colour = cols[i % cols.length];
        this.fxRing(x, y, 34 + (i % 3) * 8, colour, { duration: 360, alpha: 0.9 });
        this.fxStar(x, y, 16, 0xfff6dc, { four: true, dy: -18, inDur: 140, outDur: 380 });
        this.starsAt(x, y, 3);
        this.burstAt(x, y, 3);
        cascade.rings++; cascade.stars += 4;
        this.counts.winRings++; this.counts.winStars += 4;
      });
    }

    // 2) gold waves across the tea mats
    const nMats = Math.max(1, L.nMats);
    for (let i = 0; i < nMats; i++) {
      this.schedule(260 + i * 105, () => {
        const cx = L.rowX + L.slotW * (i + 0.5);
        this.fxRing(cx, L.matY, L.matW * 0.95, 0xffd166, { duration: 380, alpha: 0.9 });
        this.fxRing(cx, L.matY, L.matW * 1.25, 0xffe9a8, { duration: 470, alpha: 0.7 });
        this.fxStar(cx, L.matY - L.matH * 0.3, 20, 0xfff2b8, { dy: -22, inDur: 140, outDur: 420 });
        this.starsAt(cx, L.matY, 10);
        cascade.rings += 2; cascade.stars += 11;
        this.counts.winRings += 2; this.counts.winStars += 11;
      });
    }

    // 3) fireworks over the meadow
    const mT = L.meadowTop, mB = L.meadowBottom, mH = Math.max(20, mB - mT);
    const spots = [
      [W * 0.18, mT + mH * 0.3], [W * 0.82, mT + mH * 0.28],
      [W * 0.5, mT + mH * 0.16], [W * 0.32, mT + mH * 0.68],
      [W * 0.68, mT + mH * 0.62], [W * 0.5, mT + mH * 0.46],
      [W * 0.12, mT + mH * 0.82], [W * 0.88, mT + mH * 0.82],
    ];
    spots.forEach(([x, y], i) => {
      this.schedule(520 + i * 125, () => {
        const colour = cols[(i + 2) % cols.length];
        this.fxRing(x, y, 96, colour, { duration: 480, alpha: 0.85 });
        this.fxRing(x, y, 60, 0xfff6dc, { duration: 360, alpha: 0.9 });
        const glow = scene.add.image(x, y, "glow")
          .setTint(colour).setBlendMode(Phaser.BlendModes.ADD)
          .setDisplaySize(190, 190).setAlpha(0.75);
        scene.layers.fx.add(glow);
        scene.tweens.add({
          targets: glow, scaleX: glow.scaleX * 1.45, scaleY: glow.scaleY * 1.45, alpha: 0,
          duration: 460, ease: "Cubic.easeOut",
          onComplete: () => { if (glow.active) glow.destroy(); },
        });
        this.fxStar(x, y, 30, colour, { dy: -24, inDur: 120, outDur: 420 });
        this.starsAt(x, y, 24);
        this.burstAt(x, y, 9);
        cascade.bursts++; cascade.rings += 2; cascade.stars += 25;
        this.counts.winBursts++; this.counts.winRings += 2; this.counts.winStars += 25;
      });
    });

    // 4) drifting petals from the river edge
    this.schedule(720, () => {
      const em = this.emitters && this.emitters.confetti;
      if (em && em.active) {
        em.start();
        this.schedule(1150, () => { if (em && em.active) em.stop(); });
        cascade.bursts++;
        this.counts.winBursts++;
      }
    });

    this.schedule(2800, () => { this.winCascadeActive = false; });
  }

  stopWinCascade() {
    this.winCascadeActive = false;
    const em = this.emitters && this.emitters.confetti;
    if (em && em.active) { try { em.stop(); } catch (e) {} }
  }
}
