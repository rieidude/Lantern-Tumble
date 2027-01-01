// The Phaser 4 scene that draws the live board: procedural scenery, river
// lanterns, mats, troupes, hover/keyboard previews, native pointer input and
// the roll / collect / reveal move choreography.
import Phaser from "phaser";
import {
  CAP, COLOURS, cellsOf, pathCells, occSet, keyCell, DIRS,
} from "../engine/index.js";
import { colourInfo } from "../game/session.js";
import { ctx } from "../game/context.js";
import { computeLayout, hexToPixel, pixelToHex, matSlotCenter, clamp } from "./layout.js";
import { paletteForLevel, paletteIndexForLevel } from "./palettes.js";
import { MotionDirector } from "./motion.js";
import { audio } from "../audio/AudioSys.js";
import {
  bakeCommon, bakeProps, ensureHexTexture, ensureMatTexture, ensurePandaTexture, ensureLanternTexture,
  LANTERN_TEX, PANDA_TEX, ROCK_TEX, GATE_TEX, BLANKET_TEX, HEX_TEX, TEX_SCALE,
} from "./textures.js";

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';
const V = (x, y) => new Phaser.Math.Vector2(x, y);
const TAU = Math.PI * 2;

function hash01(n) {
  let x = Math.imul((n | 0) + 0x9e3779b9, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822507);
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

function shadeNum(hex, amt) {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return (f(r) << 16) | (f(g) << 8) | f(b);
}
function colNum(id) { return parseInt(colourInfo(id).hex.slice(1), 16); }

function ellipsePtsLocal(cx, cy, rx, ry, rot = 0, n = 16) {
  const out = [], cr = Math.cos(rot), sr = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    out.push(V(cx + x * cr - y * sr, cy + x * sr + y * cr));
  }
  return out;
}

function dashedLine(g, x1, y1, x2, y2, dash, gap) {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const ux = dx / len, uy = dy / len;
  for (let d = 0; d < len; d += dash + gap) {
    const e = Math.min(len, d + dash);
    g.lineBetween(x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e);
  }
}

function dashedCircle(g, cx, cy, radius, dash, gap, width, color, alpha = 1) {
  g.lineStyle(width, color, alpha);
  const circ = TAU * radius;
  const n = Math.max(6, Math.round(circ / (dash + gap)));
  const step = TAU / n;
  const seg = step * (dash / (dash + gap));
  for (let i = 0; i < n; i++) {
    const a0 = i * step, a1 = a0 + seg;
    const pts = [];
    for (let j = 0; j <= 4; j++) {
      const a = a0 + ((a1 - a0) * j) / 4;
      pts.push(V(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius));
    }
    g.strokePoints(pts, false, false);
  }
}

export class GameScene extends Phaser.Scene {
  constructor() { super("Game"); }

  /* ======================= lifecycle ======================= */

  create() {
    this.session = ctx.session || null;
    this.save = ctx.save || (this.session && this.session.save) || null;
    this.dpr = 1; this.W = 960; this.H = 640;
    this.topInset = 60; this.bottomInset = 64;
    this.layout = null;
    this.palette = paletteForLevel(1);
    this.placeIdx = 0;
    this.moveToken = 0;
    this.animTargets = [];
    this.press = null;
    this.views = { troupes: new Map(), mats: [], gates: [], rocks: [] };
    this.riverFronts = [];
    this.previewActive = false;
    this.lastReject = null;
    this.pendingResize = false;
    this.resizeRaf = 0;
    this.unsubs = [];
    this.handlers = [];
    this.fireflies = null;
    this.burst = null;
    this.riverLanes = [];
    this._prevLitPips = null;
    this.motion = new MotionDirector(this);
    this.ready = false;

    bakeCommon(this);
    ensureHexTexture(this);
    bakeProps(this);

    this.world = this.add.container(0, 0);
    this.buildLayers();
    this.bindInput();
    this.subscribe();

    this.applyViewport(true);

    this._onWinResize = () => this.scheduleResize();
    window.addEventListener("resize", this._onWinResize);
    window.addEventListener("orientationchange", this._onWinResize);
    if (typeof ResizeObserver !== "undefined") {
      this.ro = new ResizeObserver(() => this.scheduleResize());
      const stage = document.getElementById("stage");
      if (stage) this.ro.observe(stage);
    }
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.cleanup());
    window.__scene = this;
    if (window.__app && typeof window.__app.onSceneCreated === "function") window.__app.onSceneCreated();
  }

  buildLayers() {
    this.layers = {};
    const order = ["bg", "ground", "river", "mat", "prop", "ambient", "troupe", "preview", "fx", "ui", "vignette"];
    for (const name of order) {
      const c = this.add.container(0, 0);
      this.world.add(c);
      this.layers[name] = c;
    }
    this.staticG = this.add.graphics();
    this.layers.bg.add(this.staticG);
    this.gridG = this.add.container(0, 0);
    this.layers.ground.add(this.gridG);
    this.riverG = this.add.graphics();
    this.layers.river.add(this.riverG);
    this.dynRiver = this.add.container(0, 0);
    this.layers.river.add(this.dynRiver);
    this.dynProps = this.add.container(0, 0);
    this.layers.prop.add(this.dynProps);
    this.dynMats = this.add.container(0, 0);
    this.layers.mat.add(this.dynMats);
    this.dynTroupes = this.add.container(0, 0);
    this.layers.troupe.add(this.dynTroupes);
    this.previewG = this.add.graphics();
    this.layers.preview.add(this.previewG);
    this.fxG = this.add.graphics();
    this.layers.fx.add(this.fxG);
    this.pipsG = this.add.graphics();
    this.layers.ui.add(this.pipsG);
    this.fedLabel = this.add.text(0, 0, "lanterns fed", {
      fontFamily: FONT, fontSize: "9px", color: "#FBF1DC", fontStyle: "bold",
    }).setOrigin(0.5, 0.5).setAlpha(0.62);
    this.fedLabel.setResolution(2);
    this.layers.ui.add(this.fedLabel);
    this.dynLabels = this.add.container(0, 0);
    this.layers.ui.add(this.dynLabels);
    this.vignetteImg = this.add.image(0, 0, "vignette").setOrigin(0, 0).setAlpha(0.88);
    this.layers.vignette.add(this.vignetteImg);
  }

  subscribe() {
    const s = this.session;
    if (!s) return;
    const add = (type, fn) => { this.unsubs.push(s.on(type, fn)); };
    add("level", () => { this.clearPress(); this.applyViewport(true); });
    add("state", () => {
      if (!this.session.state) return;
      if (this.session.animBusy) { this.previewG.clear(); this.previewActive = false; return; }
      this.syncState();
      if (this.pendingResize) this.applyViewport();
    });
    add("move", (p) => this.onMove(p));
    add("hover", () => this.syncPreview());
    add("reject", (p) => this.onReject(p));
    add("confirm", () => this.syncPreview());
    add("win", () => this.onWin());
    add("whistle", (p) => this.onWhistle(p));
    add("hint", (p) => { if (this.motion) this.motion.hintFlash(p); });
  }

  cleanup() {
    for (const [target, type, fn, opts] of this.handlers) {
      try { target.removeEventListener(type, fn, opts); } catch (e) {}
    }
    this.handlers = [];
    for (const u of this.unsubs) { try { u(); } catch (e) {} }
    this.unsubs = [];
    if (this._onWinResize) {
      window.removeEventListener("resize", this._onWinResize);
      window.removeEventListener("orientationchange", this._onWinResize);
      this._onWinResize = null;
    }
    if (this.ro) { try { this.ro.disconnect(); } catch (e) {} this.ro = null; }
    if (this.resizeRaf) { cancelAnimationFrame(this.resizeRaf); this.resizeRaf = 0; }
    if (window.__scene === this) window.__scene = null;
  }

  reducedMotion() {
    return !!(this.save && this.save.settings && this.save.settings.reduced);
  }

  /* Pixel angle towards the next cell in this troupe's travel direction, so
     arrows and rolls always point at the cell the rules will actually step to. */
  troupeAngle(head, dir) {
    const L = this.layout;
    const d = DIRS[dir] || DIRS[0];
    const [hx, hy] = hexToPixel(L, head[0], head[1]);
    const [nx, ny] = hexToPixel(L, head[0] + d[0], head[1] + d[1]);
    return Math.atan2(ny - hy, nx - hx);
  }

  /* ======================= layout / viewport ======================= */

  scheduleResize() {
    if (this.resizeRaf) return;
    this.resizeRaf = requestAnimationFrame(() => {
      this.resizeRaf = 0;
      this.applyViewport();
    });
  }

  /* Rebuild the board after shop/settings changes (shape, pattern, panda,
     large symbols, reduced motion, custom artwork). */
  refreshAppearance() {
    if (!this.session || !this.session.state) return;
    this.clearPress();
    this.applyViewport(true);
  }

  applyViewport(force = false) {
    if (!this.sys || !this.game) return;
    if (this.session && this.session.animBusy && !force) { this.pendingResize = true; return; }
    const stage = document.getElementById("stage");
    const rect = stage ? stage.getBoundingClientRect() : null;
    const W = Math.max(240, Math.round((rect && rect.width) || window.innerWidth || 960));
    const H = Math.max(320, Math.round((rect && rect.height) || window.innerHeight || 640));
    const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    const bw = Math.max(1, Math.round(W * dpr)), bh = Math.max(1, Math.round(H * dpr));
    if (this.scale.width !== bw || this.scale.height !== bh) this.scale.resize(bw, bh);
    const canvas = this.game.canvas;
    if (canvas) {
      canvas.style.width = W + "px";
      canvas.style.height = H + "px";
      if (!canvas.hasAttribute("aria-label")) canvas.setAttribute("aria-label", "Lantern Tumble game board");
      if (!canvas.hasAttribute("role")) canvas.setAttribute("role", "img");
    }
    this.W = W; this.H = H; this.dpr = dpr;
    this.world.setScale(dpr);
    this.measureInsets();
    this.pendingResize = false;
    this.fullBuild();
  }

  measureInsets() {
    const rectOf = (id) => {
      const el = document.getElementById(id);
      return el ? el.getBoundingClientRect() : null;
    };
    const stageEl = document.getElementById("stage");
    const stageRect = stageEl ? stageEl.getBoundingClientRect() : { top: 0, bottom: this.H };
    const hudR = rectOf("hud");
    const dockR = rectOf("dock");
    const top = hudR ? Math.max(0, hudR.bottom - stageRect.top) : 0;
    const bottom = dockR ? Math.max(0, stageRect.bottom - dockR.top) : 0;
    this.topInset = Math.min(this.H * 0.28, top + 6);
    this.bottomInset = Math.min(this.H * 0.26, bottom + 2);
  }

  /* ======================= build ======================= */

  fullBuild() {
    this.moveToken++;
    this.clearPress();
    if (this.tweens) this.tweens.killAll();
    if (this.motion) this.motion.reset();
    this.animTargets = [];
    this.views = { troupes: new Map(), mats: [], gates: [], rocks: [] };
    this.riverFronts = [];
    this.riverLanes = [];
    this._prevLitPips = null;
    this.previewActive = false;
    for (const c of [this.dynRiver, this.dynMats, this.dynProps, this.dynTroupes, this.dynLabels]) c.removeAll(true);
    this.previewG.clear();
    this.pipsG.clear();
    this.fxG.clear();
    if (this.fireflies) { this.fireflies.destroy(); this.fireflies = null; }
    this.burst = null;
    // drop transient FX sprites but keep the persistent fxG graphics object
    for (const c of this.layers.fx.list.slice()) {
      if (c !== this.fxG) this.layers.fx.remove(c, true);
    }
    this.layers.ambient.removeAll(true);

    const s = this.session && this.session.state;
    const cols = s ? s.cols : 6;
    const rows = s ? s.rows : 7;
    const matCount = s && s.mats ? s.mats.length : 4;
    const level = this.session ? this.session.level : 1;
    this.layout = computeLayout({
      W: this.W, H: this.H, cols, rows, matCount,
      topInset: this.topInset, bottomInset: this.bottomInset,
      lanes: s && s.rivers ? s.rivers.length : 1,
    });
    this.placeIdx = paletteIndexForLevel(level);
    this.palette = paletteForLevel(level);

    this.buildScenery();
    if (s) this.buildGrid(s);
    else this.gridG.removeAll(true);
    this.buildFireflies();
    this.buildBurst();
    if (s) this.syncState();
    this.ready = !!s;
    const app = window.__app;
    if (app) {
      app.sceneReady = true;
      if (s) { app.level = level; app.ready = true; }
    }
  }

  buildScenery() {
    const { W, H, layout: L, palette: P } = this;
    const g = this.staticG, rg = this.riverG;
    g.clear(); rg.clear();
    if (!L) return;

    // sky
    g.fillStyle(0xffffff, 1);
    g.fillLinearGradient(0, 0, 0, H, [
      { color: P.sky[0], offset: 0 },
      { color: P.sky[1], offset: 0.4 },
      { color: P.sky[2], offset: 0.72 },
      { color: P.sky[0], offset: 1 },
    ]);
    g.fillRect(0, 0, W, H);

    // festival glow on the horizon
    g.fillRadialGradient(W * 0.5, H * 0.2, 8, Math.max(W, H) * 0.62, [
      { color: P.horizon, alpha: 0.24, offset: 0 },
      { color: P.horizon, alpha: 0.07, offset: 0.55 },
      { color: P.horizon, alpha: 0, offset: 1 },
    ]);
    g.fillRect(0, 0, W, H);

    // stars
    const starTop = Math.min(H * 0.44, L.meadowTop + 14);
    for (let i = 0; i < 88; i++) {
      const x = hash01(i * 3 + 1) * W;
      const y = hash01(i * 3 + 2) * starTop;
      const rr = 0.5 + hash01(i * 7 + 5) * 1.25;
      const a = 0.18 + hash01(i * 11 + 3) * 0.62;
      g.fillStyle(0xfffae2, a);
      g.fillCircle(x, y, rr);
    }

    // moon and its halo
    const mx = W - clamp(W * 0.12, 44, 92);
    const my = Math.max(this.topInset + 34, 46);
    const mr = clamp(W * 0.022, 13, 22);
    g.fillRadialGradient(mx, my, mr * 0.4, mr * 4.8, [
      { color: P.moonHalo, alpha: 0.4, offset: 0 },
      { color: P.moonHalo, alpha: 0.12, offset: 0.5 },
      { color: P.moonHalo, alpha: 0, offset: 1 },
    ]);
    g.fillCircle(mx, my, mr * 4.8);
    g.fillStyle(P.moon, 0.96);
    g.fillCircle(mx, my, mr);
    g.fillStyle(P.moonHalo, 0.22);
    g.fillCircle(mx + mr * 0.28, my - mr * 0.2, mr * 0.26);
    g.fillCircle(mx - mr * 0.32, my + mr * 0.3, mr * 0.16);

    // two layers of hills
    const ridge = (base, amp, phase, freq) => {
      const pts = [];
      const n = 26;
      for (let i = 0; i <= n; i++) {
        const x = -20 + ((W + 40) * i) / n;
        const t = x / Math.max(1, W);
        const y = base - amp * (0.55 + 0.45 * Math.sin(t * Math.PI * freq + phase)) - Math.sin(t * Math.PI * 2.7 + phase * 2) * amp * 0.28;
        pts.push(V(x, y));
      }
      pts.push(V(W + 20, H + 10), V(-20, H + 10));
      return pts;
    };
    g.fillStyle(P.hillsFar, 0.95);
    g.fillPoints(ridge(L.meadowTop - 8, 30, 0.4, 1.4), true, true);
    g.fillStyle(P.hillsNear, 0.98);
    g.fillPoints(ridge(L.meadowTop + 6, 22, 2.1, 1.9), true, true);

    // grassy ground below the meadow crest
    const crest = [];
    const cn = 24;
    for (let i = 0; i <= cn; i++) {
      const x = -20 + ((W + 40) * i) / cn;
      const t = x / Math.max(1, W);
      crest.push(V(x, L.meadowTop - 6 - Math.sin(t * Math.PI) * 10 - Math.sin(t * Math.PI * 3) * 3));
    }
    const groundPts = crest.concat([V(W + 20, H + 10), V(-20, H + 10)]);
    g.fillStyle(0xffffff, 1);
    g.fillLinearGradient(0, L.meadowTop - 12, 0, H, [
      { color: P.ground[0], offset: 0 },
      { color: P.ground[1], offset: 0.42 },
      { color: P.ground[2], offset: 1 },
    ]);
    g.fillPoints(groundPts, true, true);
    g.lineStyle(2.5, P.horizon, 0.2);
    g.strokePoints(crest, false, false);

    // lantern light spilling over the meadow
    g.fillStyle(0xffffff, 1);
    g.fillLinearGradient(0, L.meadowTop - 8, 0, L.meadowBottom, [
      { color: 0xf7ce6e, alpha: 0.14, offset: 0 },
      { color: 0xf7ce6e, alpha: 0.04, offset: 0.6 },
      { color: 0xf7ce6e, alpha: 0, offset: 1 },
    ]);
    g.fillRect(0, L.meadowTop - 8, W, Math.max(0, L.meadowBottom - L.meadowTop + 16));

    const inZone = (x, y, r, pad) =>
      x > r.x - pad && x < r.x + r.w + pad && y > r.y - pad && y < r.y + r.h + pad;
    const offPlay = (x, y, pad) =>
      inZone(x, y, L.meadow, pad) || inZone(x, y, L.matBand, pad) ||
      inZone(x, y, L.river, pad) || (L.rail ? inZone(x, y, L.rail, pad) : false);

    // grass tufts away from the play area
    for (let i = 0; i < 28; i++) {
      const x = hash01(i * 9301 + 49297) * W;
      const y = L.meadowTop + 10 + hash01(i * 41 + 7) * Math.max(10, H - L.meadowTop - 18);
      if (offPlay(x, y, 5)) continue;
      g.lineStyle(1.4, 0x9ed4a8, 0.2);
      g.strokePoints([V(x, y), V(x - 2.4, y - 6)], false, false);
      g.strokePoints([V(x, y), V(x + 2.4, y - 5)], false, false);
    }

    // a few glowing night flowers
    const flowerCols = [0xf7ce3e, 0xe07bb0, 0xf7ce3e];
    for (let i = 0; i < 9; i++) {
      const x = 24 + hash01(i * 73 + 9) * (W - 48);
      const y = L.meadowTop + 24 + hash01(i * 91 + 17) * Math.max(8, H - L.meadowTop - 80);
      if (offPlay(x, y, 8)) continue;
      const col = flowerCols[i % 3];
      g.fillRadialGradient(x, y, 0, 9, [
        { color: col, alpha: 0.3, offset: 0 },
        { color: col, alpha: 0, offset: 1 },
      ]);
      g.fillCircle(x, y, 9);
      g.fillStyle(col, 0.9);
      g.fillCircle(x, y, 2.3);
    }

    // bamboo clusters in the side margins (desktop / tablet)
    this.drawMarginBamboo();

    // vignette overlay
    this.vignetteImg.setDisplaySize(W, H).setAlpha(0.88);

    // river trough (needs the level state for lane count)
    const s = this.session && this.session.state;
    if (!s) return;
    const R_ = L.river;
    const capH = clamp(R_.h * 0.28, 10, 18);
    rg.fillStyle(0x060c22, 0.5);
    rg.fillRoundedRect(R_.x + 3, R_.y + 6, R_.w - 6, R_.h + 2, 14);
    rg.fillStyle(0xffffff, 1);
    rg.fillLinearGradient(0, R_.y, 0, R_.y + R_.h, [
      { color: P.water[0], offset: 0 },
      { color: P.water[1], offset: 0.45 },
      { color: P.water[2], offset: 1 },
    ]);
    rg.fillRoundedRect(R_.x, R_.y, R_.w, R_.h, 10);
    rg.lineStyle(1.5, shadeNum(P.water[0], 0.45), 0.75);
    rg.strokeRoundedRect(R_.x, R_.y, R_.w, R_.h, 10);
    rg.lineStyle(2, 0xffffff, 0.2);
    rg.lineBetween(R_.x + 8, R_.y + 2, R_.x + R_.w - 8, R_.y + 2);
    // shimmer
    rg.lineStyle(1.2, 0xffffff, 0.075);
    const shimTop = R_.y + capH + 3;
    const shimBottom = R_.y + R_.h - 4;
    for (let i = 0; i < 6; i++) {
      const yy = shimTop + ((shimBottom - shimTop) * i) / 5;
      for (let x = R_.x + 10; x < R_.x + R_.w - 22; x += 18 + (i % 3) * 4) rg.lineBetween(x, yy, x + 9, yy);
    }
    // lane separators
    const lanes = Math.max(1, s.rivers.length);
    const laneW = (R_.w - 10) / lanes;
    rg.lineStyle(1, shadeNum(P.water[0], 0.35), 0.22);
    for (let li = 1; li < lanes; li++) {
      const lx = R_.x + 5 + li * laneW;
      rg.lineBetween(lx - 3, R_.y + capH - 2, lx - 3, R_.y + R_.h - 3);
    }
  }

  buildGrid(s) {
    const L = this.layout, P = this.palette;
    this.gridG.removeAll(true);
    if (!L) return;
    const sc = (L.R / HEX_TEX.r) / TEX_SCALE;
    for (let r = 0; r < s.rows; r++) {
      for (let q = 0; q < s.cols; q++) {
        const [x, y] = hexToPixel(L, q, r);
        const n = r * s.cols + q;
        const tint = P.tileTint[(n + r) % P.tileTint.length];
        const img = this.add.image(x, y, "hex_tile").setScale(sc).setTint(tint);
        this.gridG.add(img);
      }
    }
  }

  drawMarginBamboo() {
    const L = this.layout, P = this.palette, g = this.staticG, W = this.W, H = this.H;
    const leftEdge = L.meadow.x - 14;
    const boardRight = L.meadow.x + L.meadow.w;
    const rightEdge = Math.max(boardRight, L.rail ? L.rail.x + L.rail.w : 0) + 14;
    const sides = [];
    if (leftEdge > 56) sides.push({ x0: 18, x1: leftEdge - 18, dir: 1 });
    if (W - rightEdge > 56) sides.push({ x0: rightEdge + 18, x1: W - 18, dir: -1 });
    if (!sides.length) return;
    const baseY = Math.min(H - this.bottomInset - 8, L.meadowBottom + 16);
    const stalkBack = shadeNum(P.ground[1], 0.06);
    const stalkFront = shadeNum(P.ground[0], 0.22);
    const leafDark = shadeNum(P.ground[0], -0.08);
    const leafLight = shadeNum(P.ground[0], 0.2);
    for (const side of sides) {
      const width = side.x1 - side.x0;
      const count = Math.max(2, Math.min(4, Math.round(width / 58)));
      for (let i = 0; i < count; i++) {
        const x = side.x0 + (width * (i + 0.5)) / count + (hash01(i * 31 + side.dir * 7 + 3) - 0.5) * width * 0.24;
        const bh = clamp(H * (0.3 + hash01(i * 17 + 5) * 0.16), 110, 280);
        const sway = (hash01(i * 23 + 9) - 0.5) * 26;
        const topX = x + sway;
        const topY = baseY - bh;
        // shadowed back stalk
        g.lineStyle(clamp(L.R * 0.2, 4.5, 9), stalkBack, 0.9);
        g.strokePoints([V(x, baseY), V(x + sway * 0.35, baseY - bh * 0.5), V(topX, topY)], false, false);
        // lit front highlight
        g.lineStyle(clamp(L.R * 0.06, 1.4, 2.8), stalkFront, 0.55);
        g.strokePoints([V(x - 1.6, baseY), V(x + sway * 0.35 - 1.6, baseY - bh * 0.5), V(topX - 1.2, topY)], false, false);
        // leaf fans
        for (let l = 0; l < 5; l++) {
          const t = 0.38 + l * 0.13;
          const lx = x + sway * t + (l % 2 ? 1 : -1) * (5 + l * 1.4);
          const ly = baseY - bh * t;
          const rot = (l % 2 ? 0.55 : -0.55) + (hash01(i * 13 + l * 7 + 1) - 0.5) * 0.4;
          const len = clamp(L.R * 0.55, 16, 30);
          const pts = ellipsePtsLocal(lx, ly + len * 0.2, len * 0.5, len * 0.17, rot, 14);
          g.fillStyle(l % 2 ? leafLight : leafDark, 0.8);
          g.fillPoints(pts, true, true);
        }
        // nodes
        g.lineStyle(1.2, shadeNum(P.ground[1], -0.3), 0.6);
        for (let n = 1; n <= 4; n++) {
          const t = n / 5;
          const nx = x + sway * t, ny = baseY - bh * t;
          g.lineBetween(nx - 4, ny, nx + 4, ny - 1.5);
        }
      }
    }
  }

  buildFireflies() {
    if (!this.layout || this.reducedMotion()) return;
    const L = this.layout;
    const top = L.meadowTop, bottom = L.meadowBottom;
    if (bottom - top < 24) return;
    const e = this.add.particles(0, 0, "spark", {
      x: { min: L.meadow.x, max: L.meadow.x + L.meadow.w },
      y: { min: top, max: bottom },
      lifespan: { min: 2600, max: 4600 },
      speed: { min: 4, max: 16 },
      angle: { min: 0, max: 360 },
      scale: { start: 0.5, end: 0.72 },
      alpha: { start: 0.78, end: 0 },
      tint: this.palette.spark,
      blendMode: "ADD",
      frequency: 300,
      quantity: 1,
      maxAliveParticles: 16,
    });
    this.layers.ambient.add(e);
    this.fireflies = e;
  }

  buildBurst() {
    if (!this.motion) return;
    this.motion.buildEmitters();
    this.burst = this.motion.emitters ? this.motion.emitters.burst : null;
  }

  makeLabel(x, y, text, sizeCss, opts = {}) {
    const t = this.add.text(x, y, text, {
      fontFamily: FONT,
      fontSize: Math.max(6, sizeCss).toFixed(1) + "px",
      color: opts.color || "#FBF1DC",
      fontStyle: opts.fontStyle || "normal",
    });
    const o = opts.origin || [0.5, 0.5];
    t.setOrigin(o[0], o[1]);
    t.setResolution(2);
    if (opts.alpha != null) t.setAlpha(opts.alpha);
    return t;
  }

  /* ======================= state → views ======================= */

  syncState() {
    const s = this.session && this.session.state;
    if (!s || !this.layout) return;
    const wantMats = Math.max(1, s.mats.length);
    if (this.layout.nMats !== wantMats) {
      const prevMats = this.layout.nMats;
      this.fullBuild();
      if (wantMats > prevMats && this.motion) {
        const mv = this.views.mats[wantMats - 1];
        if (mv) this.motion.playSpareMat(mv);
      }
      return;
    }
    if (this.motion) this.motion.syncClear();
    for (const o of this.animTargets) { try { this.tweens.killTweensOf(o); } catch (e) {} }
    this.animTargets = [];
    for (const c of [this.dynRiver, this.dynMats, this.dynProps, this.dynTroupes, this.dynLabels]) c.removeAll(true);
    this.views = { troupes: new Map(), mats: [], gates: [], rocks: [] };
    this.riverFronts = [];
    this.riverLanes = [];
    this.previewG.clear();
    this.pipsG.clear();

    this.buildRiverLights(s);
    this.buildProps(s);
    this.buildMats(s);
    this.buildTroupes(s);
    this.syncPips(s);
    this.syncPreview();
  }

  buildRiverLights(s) {
    const L = this.layout, P = this.palette;
    const R_ = L.river;
    const x0 = R_.x, x1 = R_.x + R_.w, y = R_.y, hh = R_.h;
    const capH = clamp(hh * 0.28, 10, 18);
    const lanes = Math.max(1, s.rivers.length);
    const laneW = (x1 - x0 - 10) / lanes;
    const show = 5;
    let r = Math.min((hh - capH - 8) / 2, (laneW - 10) / (show * 2.1));
    r = Math.max(7, Math.min(21, r));
    const cy = y + capH + r + 1;
    const shape = (this.save && this.save.shape) || "round";
    const largeSym = !!(this.save && this.save.settings && this.save.settings.largeSym);
    const reduced = this.reducedMotion();

    const left = s.rivers.reduce((a, l) => a + l.length, 0);
    const leftLbl = this.makeLabel(x1 - 10, y + 4, left + " left", 10, { origin: [1, 0], color: "#FFFFFF", alpha: 0.85, fontStyle: "bold" });
    this.dynLabels.add(leftLbl);

    s.rivers.forEach((line, li) => {
      if (!line.length) return;
      const lx = x0 + 5 + li * laneW;
      const front = line[0];
      const fx = lx + r + 3;
      const hex = colNum(front.c);
      const sc = r / (LANTERN_TEX.r * TEX_SCALE);
      const maxShow = Math.min(show, line.length);
      let step = 2 * r * 0.9 + 7;
      if (maxShow > 1) {
        const fitStep = (laneW - r * 1.8 - 3.5) / (maxShow - 1);
        if (fitStep > 0) step = Math.min(step, fitStep);
      }

      // water glow + reflection
      const glow = this.add.image(fx, cy + r * 0.18, "glow")
        .setTint(hex).setBlendMode(Phaser.BlendModes.ADD)
        .setDisplaySize(r * 9, r * 4.4).setAlpha(0.48);
      this.dynRiver.add(glow);
      this.animTargets.push(glow);
      if (!reduced) {
        this.tweens.add({
          targets: glow, alpha: { from: 0.4, to: 0.6 },
          duration: 1500 + (li % 3) * 220, yoyo: true, repeat: -1, ease: "Sine.easeInOut",
        });
      }

      // dashed gold ring marking the NEXT lantern
      const ring = this.add.graphics();
      dashedCircle(ring, fx, cy, r + 4, 4, 3, 2.2, 0xf7ce3e, 0.95);
      this.dynRiver.add(ring);

      // lantern images live in a gently bobbing lane container so pops and
      // follower slides animate in lane-local coordinates
      const bob = this.add.container(0, 0);
      this.dynRiver.add(bob);
      const imgs = [];
      const queue = line.map(c => c.c);
      for (let i = 0; i < maxShow; i++) {
        const x = fx + step * i;
        if (i > 0 && x > lx + laneW - r * 0.8 + 0.5) break;
        const key = ensureLanternTexture(this, shape, line[i].c, largeSym, false);
        const img = this.add.image(x, cy, key)
          .setOrigin(0.5, LANTERN_TEX.originY)
          .setScale(i === 0 ? sc : sc * 0.78)
          .setAlpha(i === 0 ? 1 : 0.94);
        bob.add(img);
        imgs.push(img);
      }
      if (!reduced && imgs.length) {
        this.tweens.add({
          targets: bob, y: -Math.max(1.6, r * 0.11),
          duration: 1500 + li * 240, yoyo: true, repeat: -1, ease: "Sine.easeInOut",
          delay: 200 + li * 130,
        });
        this.animTargets.push(bob);
      }

      const next = this.makeLabel(fx, y + 2, "NEXT", 9, { origin: [0.5, 0.5], color: "#F7CE3E", fontStyle: "bold" });
      this.dynLabels.add(next);

      const entry = { x: fx, y: cy, r, colour: front.c, img: imgs[0] || null, glow, used: false, lane: null };
      const lane = {
        li, queue, imgs, fx, cy, r, sc, step, showCount: imgs.length,
        bob, glow, ring, nextLbl: next, entry, shape, largeSym, lx, laneW,
      };
      entry.lane = lane;
      this.riverFronts.push(entry);
      this.riverLanes.push(lane);
    });
  }

  buildProps(s) {
    const L = this.layout;
    const k = L.R / ROCK_TEX.unit;
    for (const rock of s.rocks) {
      const [px, py] = hexToPixel(L, rock[0], rock[1]);
      const img = this.add.image(px, py, "rock").setDisplaySize(ROCK_TEX.w * k, ROCK_TEX.h * k);
      this.dynProps.add(img);
      this.views.rocks.push(img);
    }
    const gk = L.R / GATE_TEX.unit;
    for (const g of s.gates) {
      const [px, py] = hexToPixel(L, g.q, g.r);
      const frame = this.add.image(px, py, "gate_frame").setDisplaySize(GATE_TEX.w * gk, GATE_TEX.h * gk);
      this.dynProps.add(frame);
      this.animTargets.push(frame);
      const badge = this.add.graphics();
      this.dynProps.add(badge);
      const text = this.makeLabel(px, py + 0.5, g.open ? "" : String(g.need), Math.max(8, 12 * gk), {
        color: "#3A2A20", fontStyle: "bold",
      });
      this.dynLabels.add(text);
      const view = {
        g, px, py, k: gk, frame, badge, text,
        draw: () => {
          badge.clear();
          const r = 9 * gk;
          badge.fillStyle(g.open ? 0x3fae5a : 0xfbf1dc, 1);
          badge.fillCircle(px, py, r);
          badge.lineStyle(1.4 * gk, 0x3a2a20, 1);
          badge.strokeCircle(px, py, r);
          if (g.open) {
            text.setVisible(false);
            badge.lineStyle(Math.max(1.8, 2.4 * gk), 0x0d2a16, 1);
            badge.strokePoints([V(px - r * 0.42, py + r * 0.02), V(px - r * 0.1, py + r * 0.38), V(px + r * 0.48, py - r * 0.34)], false, false);
          } else {
            text.setVisible(true).setText(String(g.need)).setColor("#3A2A20");
            badge.fillStyle(0xffffff, 0.25);
            badge.fillCircle(px - r * 0.25, py - r * 0.3, r * 0.32);
          }
        },
      };
      view.draw();
      this.views.gates.push(view);
    }
  }

  buildMats(s) {
    const L = this.layout;
    const scene = this;
    const pat = (this.save && this.save.pattern) || "plain";
    const matKey = ensureMatTexture(scene, pat);
    const variant = (this.save && this.save.panda) || "classic";
    const pandaBox = L.matPandaPx * 1.15;

    s.mats.forEach((m, i) => {
      const [cx, cy] = matSlotCenter(L, i);
      const cont = this.add.container(cx, cy);
      const shadow = this.add.image(0, L.matH * 0.36, "shadow").setDisplaySize(L.matW * 1.26, L.matH * 1.1).setAlpha(0.55);
      cont.add(shadow);
      const img = this.add.image(0, 0, matKey).setDisplaySize(L.matW, L.matH);
      cont.add(img);
      const freeTxt = this.makeLabel(0, L.matH * 0.12, "free", Math.max(9, Math.min(15, L.matH * 0.26)), {
        color: "#5b4326", alpha: 0.62, fontStyle: "bold",
      });
      cont.add(freeTxt);
      const panda = this.add.image(0, L.pandaLocalY, ensurePandaTexture(scene, variant, m.colour || "red"))
        .setOrigin(0.5, PANDA_TEX.originY)
        .setDisplaySize(pandaBox, pandaBox)
        .setVisible(false);
      cont.add(panda);
      const pips = this.add.graphics();
      cont.add(pips);
      this.dynMats.add(cont);

      const view = {
        i, cont, shadow, img, freeTxt, panda, pips,
        pandaKey: null, occupied: false,
        pandaBaseX: panda.scaleX, pandaBaseY: panda.scaleY,
        setOccupant: (colour, size, carried, showPanda) => {
          view.occupied = !!colour;
          if (!colour) {
            panda.setVisible(false);
            panda.setPosition(0, L.pandaLocalY).setAlpha(1).setScale(view.pandaBaseX, view.pandaBaseY);
            freeTxt.setVisible(true);
            pips.clear();
            view.pandaKey = null;
            return;
          }
          const key = ensurePandaTexture(scene, variant, colour);
          if (view.pandaKey !== key) {
            panda.setTexture(key);
            panda.setDisplaySize(pandaBox, pandaBox);
            view.pandaKey = key;
            view.pandaBaseX = panda.scaleX;
            view.pandaBaseY = panda.scaleY;
          }
          freeTxt.setVisible(false);
          panda.setPosition(0, L.pandaLocalY).setAlpha(1).setScale(view.pandaBaseX, view.pandaBaseY);
          panda.setVisible(!!showPanda);
          view.setCarried(carried, CAP[size] || 2);
        },
        setCarried: (carried, cap) => {
          const g = pips;
          g.clear();
          if (!view.occupied) return;
          cap = Math.max(1, cap || 2);
          const y = L.matH * 0.24;
          const sp = clamp(L.matW * 0.1, 7, 12);
          const start = -((cap - 1) * sp) / 2;
          for (let j = 0; j < cap; j++) {
            const x = start + j * sp;
            const on = j < carried;
            if (on) { g.fillStyle(0xfff3c4, 0.4); g.fillCircle(x, y, Math.max(3.6, sp * 0.5)); }
            g.fillStyle(on ? 0xf7ce3e : 0x3a2a20, on ? 1 : 0.25);
            g.fillEllipse(x, y, sp * 0.62, sp * 0.74);
            g.lineStyle(1, 0x3a2a20, on ? 0.95 : 0.4);
            g.strokeEllipse(x, y, sp * 0.62, sp * 0.74);
            g.fillStyle(on ? 0x8a6a2a : 0x3a2a20, on ? 1 : 0.3);
            g.fillRect(x - sp * 0.2, y - sp * 0.46, sp * 0.4, sp * 0.14);
          }
        },
        setPandaVisible: (v) => { if (view.occupied) panda.setVisible(!!v); },
        pulse: () => {
          if (scene.reducedMotion()) return;
          scene.tweens.add({ targets: cont, scaleX: 1.045, scaleY: 1.045, duration: 120, yoyo: true, ease: "Quad.easeOut" });
        },
        bounce: () => {
          if (scene.reducedMotion()) return;
          panda.setScale(view.pandaBaseX * 0.86, view.pandaBaseY * 0.86);
          scene.tweens.add({ targets: panda, scaleX: view.pandaBaseX, scaleY: view.pandaBaseY, duration: 300, ease: "Back.easeOut" });
        },
      };
      view.setOccupant(m.colour, m.size, m.carried, m.troupeId != null);
      this.animTargets.push(cont, panda);
      this.views.mats.push(view);
    });
  }

  buildTroupes(s) {
    const L = this.layout;
    const variant = (this.save && this.save.panda) || "classic";
    const pandaPx = L.R * 1.9;
    const sorted = s.troupes.slice().sort((a, b) => a.head[1] - b.head[1] || a.head[0] - b.head[0] || a.id - b.id);
    for (const t of sorted) {
      const cells = cellsOf(t);
      const cellPx = cells.map(c => hexToPixel(L, c[0], c[1]));
      const [hx, hy] = cellPx[0];
      const hexCol = colNum(t.colour);
      const cont = this.add.container(hx, hy);

      // connector line behind the pandas
      const lineG = this.add.graphics();
      cont.add(lineG);
      if (cellPx.length > 1) {
        lineG.lineStyle(Math.max(3, L.R * 0.16), hexCol, 0.8);
        lineG.strokePoints(cellPx.map(p => V(p[0] - hx, p[1] - hy)).reverse(), false, false);
      }

      const pandaKey = ensurePandaTexture(this, variant, t.colour);
      const kBlanket = L.R / BLANKET_TEX.unit;
      const angle = this.troupeAngle(t.head, t.dir);
      const pandas = [], blankets = [], shadows = [];
      for (let i = cellPx.length - 1; i >= 0; i--) {
        const lx = cellPx[i][0] - hx, ly = cellPx[i][1] - hy;
        const sh = this.add.image(lx, ly + L.R * 0.46, "shadow")
          .setDisplaySize(L.R * 1.05, L.R * 0.4).setAlpha(0.42);
        cont.add(sh);
        shadows.push(sh);
        const img = this.add.image(lx, ly, pandaKey)
          .setOrigin(0.5, PANDA_TEX.originY)
          .setDisplaySize(pandaPx, pandaPx)
          .setRotation(angle * 0.18)
          .setVisible(!t.sleepy);
        img.baseScale = img.scaleX;
        img.baseX = lx;
        img.baseY = ly;
        img.baseRot = angle * 0.18;
        cont.add(img);
        pandas.push(img);
        const bl = this.add.image(lx, ly, "blanket")
          .setDisplaySize(BLANKET_TEX.w * kBlanket, BLANKET_TEX.h * kBlanket)
          .setRotation(angle * 0.2)
          .setVisible(!!t.sleepy);
        cont.add(bl);
        blankets.push(bl);
      }

      // direction arrow at the head
      const arrowG = this.add.graphics();
      cont.add(arrowG);
      const a = angle;
      const ox = Math.cos(a) * L.R * 0.6, oy = Math.sin(a) * L.R * 0.6;
      const len = L.R * 1.02, w = L.R * 0.3;
      const arrowPts = [
        [len, 0], [len - L.R * 0.44, -w], [len - L.R * 0.44, -w * 0.42], [0, -w * 0.42],
        [0, w * 0.42], [len - L.R * 0.44, w * 0.42], [len - L.R * 0.44, w],
      ].map(([x, y]) => V(ox + x * Math.cos(a) - y * Math.sin(a), oy + x * Math.sin(a) + y * Math.cos(a)));
      arrowG.fillStyle(hexCol, 1);
      arrowG.fillPoints(arrowPts, true, true);
      arrowG.lineStyle(Math.max(1.4, L.R * 0.1), 0x14203f, 1);
      arrowG.strokePoints(arrowPts, true, true);
      arrowG.setVisible(!t.sleepy);

      this.dynTroupes.add(cont);

      // idle bob for awake pandas
      if (!t.sleepy && !this.reducedMotion()) {
        pandas.forEach((img, idx) => {
          const baseY = img.y;
          this.tweens.add({
            targets: img, y: baseY - L.R * 0.055,
            duration: 920 + idx * 90 + (t.id % 3) * 60,
            yoyo: true, repeat: -1, ease: "Sine.easeInOut",
            delay: Math.floor(hash01(t.id * 13 + idx) * 380),
          });
          this.animTargets.push(img);
        });
      }
      this.animTargets.push(cont);

      this.views.troupes.set(t.id, {
        t, id: t.id, colour: t.colour, hexCol, dir: t.dir, size: t.size,
        cont, lineG, shadows, pandas, blankets, arrowG, cellPx, pandaPx, sleepy: !!t.sleepy,
      });
    }
  }

  syncPips(s) {
    const g = this.pipsG;
    g.clear();
    const ss = this.session && this.session.startState;
    if (!ss || !s || !this.layout) { this.fedLabel.setVisible(false); this._prevLitPips = null; return; }
    let init = 0;
    for (const t of ss.troupes) init += CAP[t.size] || 2;
    const left = s.rivers.reduce((a, l) => a + l.length, 0);
    const fed = Math.max(0, init - left);
    const pct = init ? Math.min(1, fed / init) : 0;
    const y = this.layout.progressY;
    const pipsX = this.layout.pipsX;
    const pipsW = this.layout.pipsW;
    this.fedLabel.setPosition(pipsX, y - 12).setVisible(true);
    const n = 12;
    const gap = Math.max(9, Math.min(24, (pipsW - 110) / n));
    let lit = 0;
    for (let i = 0; i < n; i++) {
      const x = pipsX + (i - (n - 1) / 2) * gap;
      const on = (i + 1) / n <= pct + 1e-9;
      if (on) lit++;
      if (on) { g.fillStyle(0xfff3c4, 0.35); g.fillCircle(x, y, 5.6); }
      g.fillStyle(on ? 0xf7ce3e : 0xfbf1dc, on ? 1 : 0.16);
      g.fillEllipse(x, y, 6.4, 7.8);
      g.lineStyle(0.9, 0x3a2a20, on ? 1 : 0.22);
      g.strokeEllipse(x, y, 6.4, 7.8);
      g.fillStyle(on ? 0x8a6a2a : 0x8d95a3, on ? 1 : 0.3);
      g.fillRect(x - 2.1, y - 5, 4.2, 1.6);
    }
    if (this._prevLitPips != null && lit > this._prevLitPips && this.motion) {
      this.motion.pulsePips(this._prevLitPips, lit);
    }
    this._prevLitPips = lit;
  }

  /* ======================= preview ======================= */

  syncPreview() {
    const g = this.previewG;
    g.clear();
    this.previewActive = false;
    const s = this.session && this.session.state;
    if (!s || !this.layout || !this.session.canAct) return;
    const pv = this.session.previewId();
    const id = pv != null ? pv : this.session.pendingConfirm;
    if (id == null) return;
    const t = s.troupes.find(x => x.id === id);
    if (!t || t.sleepy) return;
    const L = this.layout;
    const headPx = hexToPixel(L, t.head[0], t.head[1]);

    // soft ring on the active troupe
    g.lineStyle(Math.max(2, L.R * 0.1), 0xffe9a8, 0.5);
    g.strokeCircle(headPx[0], headPx[1], L.R * 0.78);

    const a = this.troupeAngle(t.head, t.dir);
    // confirm-mode armed arrow
    if (this.session.pendingConfirm === id) {
      const ex = headPx[0] + Math.cos(a) * L.R * 2.4;
      const ey = headPx[1] + Math.sin(a) * L.R * 2.4;
      g.lineStyle(Math.max(2.5, L.R * 0.14), 0xf7ce3e, 0.95);
      dashedLine(g, headPx[0], headPx[1], ex, ey, 8, 6);
      g.fillStyle(0xf7ce3e, 1);
      g.fillCircle(ex, ey, L.R * 0.4);
      g.lineStyle(2, 0x14203f, 1);
      g.strokeCircle(ex, ey, L.R * 0.4);
    }

    // free path + blocker
    const occ = occSet(s, t.id);
    const free = [];
    let blocker = null;
    for (const c of pathCells(s, t)) {
      if (occ.has(keyCell(c))) { blocker = c; break; }
      free.push(c);
    }
    const freePx = free.map(c => hexToPixel(L, c[0], c[1]));
    if (freePx.length) {
      g.lineStyle(Math.max(2.4, L.R * 0.13), 0xf7ce3e, 0.9);
      let px = headPx[0], py = headPx[1];
      for (const p of freePx) {
        dashedLine(g, px, py, p[0], p[1], Math.max(6, L.R * 0.28), Math.max(4, L.R * 0.2));
        px = p[0]; py = p[1];
      }
    }
    if (blocker) {
      const [bx, by] = hexToPixel(L, blocker[0], blocker[1]);
      g.lineStyle(Math.max(2.4, L.R * 0.12), 0xff6b5a, 0.75);
      g.strokeCircle(bx, by, L.R * 0.56);
      g.lineStyle(Math.max(3, L.R * 0.15), 0xff6b5a, 0.98);
      const d = L.R * 0.3;
      g.lineBetween(bx - d, by - d, bx + d, by + d);
      g.lineBetween(bx + d, by - d, bx - d, by + d);
    } else if (freePx.length) {
      const [lx, ly] = freePx[freePx.length - 1];
      g.lineStyle(Math.max(2.4, L.R * 0.12), 0xf7ce3e, 0.95);
      g.strokeCircle(lx, ly, L.R * 0.62);
      const mi = s.mats.findIndex(m => m.troupeId == null);
      if (mi >= 0) {
        const [cx, cy] = matSlotCenter(L, mi);
        g.lineStyle(Math.max(2.2, L.matH * 0.06), 0xf7ce3e, 0.85);
        g.strokeEllipse(cx, cy, L.matW * 1.08, L.matH * 1.22);
      }
    }
    this.previewActive = true;
  }

  /* ======================= input ======================= */

  bindInput() {
    const canvas = this.game.canvas;
    const add = (target, type, fn, opts) => {
      target.addEventListener(type, fn, opts);
      this.handlers.push([target, type, fn, opts]);
    };
    add(canvas, "pointerdown", (e) => this.onPointerDown(e), { passive: false });
    add(canvas, "pointermove", (e) => this.onPointerMove(e), { passive: true });
    add(canvas, "pointerup", (e) => this.onPointerUp(e), { passive: true });
    add(canvas, "pointercancel", (e) => this.onPointerCancel(e), { passive: true });
    add(canvas, "pointerleave", (e) => this.onPointerLeave(e), { passive: true });
    add(canvas, "contextmenu", (e) => e.preventDefault());
    add(window, "keydown", (e) => this.onKeyDown(e));
  }

  evtPos(e) {
    const rect = this.game.canvas.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  hitTroupe(x, y) {
    const s = this.session && this.session.state;
    if (!s || !this.layout) return null;
    const [q, r] = pixelToHex(this.layout, x, y);
    for (const t of s.troupes) {
      for (const c of cellsOf(t)) if (c[0] === q && c[1] === r) return t;
    }
    return null;
  }

  clearPress() {
    if (this.press) {
      try { this.game.canvas.releasePointerCapture(this.press.pid); } catch (e) {}
      this.press = null;
    }
  }

  onPointerDown(e) {
    if (e.isPrimary === false) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (!this.session || !this.session.state) return;
    const [x, y] = this.evtPos(e);
    const t = this.hitTroupe(x, y);
    if (!t) {
      this.press = null;
      if (e.pointerType === "mouse") this.session.setHover(null);
      return;
    }
    if (e.cancelable) e.preventDefault();
    this.press = { pid: e.pointerId, tid: t.id, touch: e.pointerType !== "mouse" };
    try { this.game.canvas.setPointerCapture(e.pointerId); } catch (err) {}
    if (this.session.canAct) this.session.setHover(t.id);
  }

  onPointerMove(e) {
    if (this.press) return;
    if (e.pointerType && e.pointerType !== "mouse") return;
    if (!this.session || !this.session.state) return;
    const [x, y] = this.evtPos(e);
    const t = this.hitTroupe(x, y);
    this.session.setHover(t ? t.id : null);
  }

  onPointerUp(e) {
    const p = this.press;
    if (!p || p.pid !== e.pointerId) return;
    this.press = null;
    try { this.game.canvas.releasePointerCapture(e.pointerId); } catch (err) {}
    const s = this.session;
    if (!s || !s.state) return;
    if (p.touch) {
      // One tap is enough; the pressed troupe is remembered even if the finger
      // drifted before lifting.
      if (s.canAct) s.tryMove(p.tid);
      if (s.canAct || s.pendingConfirm == null) s.setHover(null);
    } else {
      const [x, y] = this.evtPos(e);
      const t = this.hitTroupe(x, y);
      if (t && t.id === p.tid) { if (s.canAct) s.tryMove(p.tid); }
      else s.setHover(t ? t.id : null);
    }
  }

  onPointerCancel(e) {
    if (this.press && this.press.pid === e.pointerId) this.clearPress();
  }

  onPointerLeave(e) {
    if (this.press) return;
    if (e.pointerType && e.pointerType !== "mouse") return;
    if (this.session) this.session.setHover(null);
  }

  onKeyDown(e) {
    const s = this.session;
    if (!s || !s.state) return;
    const gameScreen = document.getElementById("gameScreen");
    if (!gameScreen || !gameScreen.classList.contains("active")) return;
    const ae = document.activeElement;
    const tag = ae && ae.tagName ? ae.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (tag === "BUTTON" && (e.key === "Enter" || e.key === " ")) return;
    for (const mid of ["winDlg", "stuckDlg", "restartDlg", "tooltip", "pauseDlg", "resetDlg"]) {
      const dlg = document.getElementById(mid);
      if (dlg && !dlg.hidden) return;
    }
    const key = e.key;
    if (e.ctrlKey || e.metaKey) {
      if (key.toLowerCase() === "z") {
        e.preventDefault();
        if (s.undo()) this.clearPress();
      }
      return;
    }
    if (e.altKey) return;
    if (key === "ArrowRight" || key === "ArrowDown") { e.preventDefault(); s.cycleFocus(1); }
    else if (key === "ArrowLeft" || key === "ArrowUp") { e.preventDefault(); s.cycleFocus(-1); }
    else if (key === "Enter" || key === " ") {
      if (s.focusId != null) { e.preventDefault(); if (s.canAct) s.tryMove(s.focusId); }
      else if (key === "Enter") { e.preventDefault(); s.cycleFocus(1); }
    } else if (key === "u" || key === "U") { if (s.undo()) this.clearPress(); }
    else if (key === "h" || key === "H") {
      e.preventDefault();
      if (ctx.requestHint) ctx.requestHint();
    } else if (key === "r" || key === "R") {
      e.preventDefault();
      this.clearPress();
      if (ctx.requestRestart) ctx.requestRestart("key");
      else if (s.restart()) this.clearPress();
    } else if (key === "Escape") { s.clearPreview(); this.clearPress(); }
  }

  /* ======================= motion director hooks ======================= */

  onMove(payload) {
    if (!this.motion) {
      if (this.session && this.session.animBusy) this.session.finishMove();
      return;
    }
    this.motion.playMove(payload, () => {
      const session = this.session;
      if (!session || !session.animBusy) return;
      session.finishMove();
      if (this.pendingResize) this.applyViewport();
    });
  }

  setGateOpen(ev) {
    if (this.motion) this.motion.openGate(ev);
  }

  animReveal(ev) {
    const view = this.views.troupes.get(ev.troupeId);
    if (this.motion) this.motion.revealTroupe(view);
  }

  onReject(p) {
    this.lastReject = p;
    if (this.motion) this.motion.reject(p);
  }

  onWin() {
    if (this.motion) this.motion.win();
    else audio.win();
  }

  onWhistle(payload) {
    const finish = () => {
      const session = this.session;
      if (!session || !session.animBusy) return;
      session.finishWhistle();
      if (this.pendingResize) this.applyViewport();
    };
    if (!this.motion) { finish(); return; }
    this.motion.playWhistle(payload, finish);
  }
}
