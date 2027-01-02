// Procedural texture baker. Every sprite in the game is drawn with Phaser
// Graphics in logical CSS pixels, scaled 2x and baked with generateTexture
// so the art stays crisp on high-DPI screens without shipping image files.
import Phaser from "phaser";
import { COLOURS } from "../engine/index.js";

export const TEX_SCALE = 2;

/* Texture geometry shared with the scene (all logical CSS px). */
export const LANTERN_TEX = { w: 64, h: 84, cx: 32, cy: 38, r: 17, originY: 38 / 84 };
export const PANDA_TEX = { w: 72, h: 72, ax: 36, ay: 39, s: 2, originY: 39 / 72 };
export const ROCK_TEX = { w: 56, h: 52, cx: 28, cy: 26, unit: 22 };
export const GATE_TEX = { w: 32, h: 32, cx: 16, cy: 16, unit: 22 };
export const BLANKET_TEX = { w: 32, h: 24, cx: 16, cy: 12, unit: 20 };
export const HEX_TEX = { w: 116, h: 128, cx: 58, cy: 64, r: 56 };
export const MAT_TEX = { w: 160, h: 72 };
/* White, tintable FX sprites (sizes in logical CSS px). */
export const FX_TEX = { ring: 96, star: 48, star4: 36, dust: 48, petal: 28 };

const OUTLINE = 0x3a2a20;
const V = (x, y) => new Phaser.Math.Vector2(x, y);

/* ---------- geometry helpers ---------- */

/* Sample a path spec (M/L/Q/C segments, absolute local coordinates) into
   points. map(x, y) converts local coordinates into texture space. */
function pathPts(spec, map = V, steps = 8) {
  const out = [];
  let cur = [0, 0];
  for (const seg of spec) {
    const op = seg[0];
    if (op === "M" || op === "L") {
      cur = [seg[1], seg[2]];
      out.push(map(cur[0], cur[1]));
    } else if (op === "Q") {
      const c0 = cur, c1 = [seg[1], seg[2]], p1 = [seg[3], seg[4]];
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        out.push(map(u * u * c0[0] + 2 * u * t * c1[0] + t * t * p1[0], u * u * c0[1] + 2 * u * t * c1[1] + t * t * p1[1]));
      }
      cur = p1;
    } else if (op === "C") {
      const c0 = cur, c1 = [seg[1], seg[2]], c2 = [seg[3], seg[4]], p1 = [seg[5], seg[6]];
      for (let i = 1; i <= steps; i++) {
        const t = i / steps, u = 1 - t;
        const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
        out.push(map(a * c0[0] + b * c1[0] + c * c2[0] + d * p1[0], a * c0[1] + b * c1[1] + c * c2[1] + d * p1[1]));
      }
      cur = p1;
    }
  }
  return out;
}

function ellipsePts(cx, cy, rx, ry, rot = 0, n = 24) {
  const out = [], cr = Math.cos(rot), sr = Math.sin(rot);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * rx, y = Math.sin(a) * ry;
    out.push(V(cx + x * cr - y * sr, cy + x * sr + y * cr));
  }
  return out;
}

function starPts(cx, cy, outer, inner, points = 5) {
  const out = [];
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const r = i % 2 ? inner : outer;
    out.push(V(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
  }
  return out;
}

function fillPoly(g, pts) { g.fillPoints(pts, true, true); }
function strokePoly(g, pts) { g.strokePoints(pts, true, true); }

function shadeNum(hex, amt) {
  const r = (hex >> 16) & 255, gr = (hex >> 8) & 255, b = hex & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return (f(r) << 16) | (f(gr) << 8) | f(b);
}

function hexNum(hex) { return parseInt(String(hex).replace("#", ""), 16); }

/* ---------- texture canvas ---------- */
function bakeTexture(scene, key, w, h, draw) {
  if (scene.textures.exists(key)) return key;
  const g = scene.make.graphics({ x: 0, y: 0, add: false });
  g.scaleCanvas(TEX_SCALE, TEX_SCALE);
  draw(g, w, h);
  g.generateTexture(key, Math.round(w * TEX_SCALE), Math.round(h * TEX_SCALE));
  g.destroy();
  return key;
}

/* ---------- shared sprites ---------- */
export function bakeCommon(scene) {
  bakeTexture(scene, "spark", 24, 24, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillRadialGradient(12, 12, 0, 12, [
      { color: 0xffffff, alpha: 1, offset: 0 },
      { color: 0xffffff, alpha: 0.55, offset: 0.35 },
      { color: 0xffffff, alpha: 0, offset: 1 },
    ]);
    g.fillCircle(12, 12, 12);
  });

  bakeTexture(scene, "glow", 96, 96, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillRadialGradient(48, 48, 0, 48, [
      { color: 0xffffff, alpha: 0.9, offset: 0 },
      { color: 0xffffff, alpha: 0.34, offset: 0.42 },
      { color: 0xffffff, alpha: 0, offset: 1 },
    ]);
    g.fillCircle(48, 48, 48);
  });

  bakeTexture(scene, "shadow", 96, 44, (g) => {
    g.fillStyle(0x000000, 1);
    g.fillRadialGradient(48, 22, 2, 46, [
      { color: 0x000000, alpha: 0.55, offset: 0 },
      { color: 0x000000, alpha: 0.24, offset: 0.5 },
      { color: 0x000000, alpha: 0, offset: 1 },
    ]);
    g.fillEllipse(48, 22, 96, 44);
  });

  bakeTexture(scene, "vignette", 256, 256, (g) => {
    g.fillStyle(0x000000, 1);
    g.fillRadialGradient(128, 128, 64, 196, [
      { color: 0x000000, alpha: 0, offset: 0 },
      { color: 0x000000, alpha: 0.26, offset: 0.62 },
      { color: 0x000000, alpha: 0.62, offset: 1 },
    ]);
    g.fillRect(0, 0, 256, 256);
  });

  /* ---------- motion / FX sprites (white so images can tint them) ---------- */
  bakeTexture(scene, "fx_ring", FX_TEX.ring, FX_TEX.ring, (g) => {
    g.fillStyle(0xffffff, 1);
    g.fillRadialGradient(48, 48, 27, 48, [
      { color: 0xffffff, alpha: 0, offset: 0 },
      { color: 0xffffff, alpha: 0.5, offset: 0.58 },
      { color: 0xffffff, alpha: 0.18, offset: 0.8 },
      { color: 0xffffff, alpha: 0, offset: 1 },
    ]);
    g.fillCircle(48, 48, 48);
    g.lineStyle(5.5, 0xffffff, 0.95);
    g.strokeCircle(48, 48, 37);
    g.lineStyle(2, 0xffffff, 0.65);
    g.strokeCircle(48, 48, 43);
  });

  bakeTexture(scene, "fx_star", FX_TEX.star, FX_TEX.star, (g) => {
    const pts = [];
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 === 0 ? 21 : 9;
      pts.push(V(24 + Math.cos(a) * rr, 24 + Math.sin(a) * rr));
    }
    g.fillStyle(0xffffff, 0.5);
    g.fillRadialGradient(24, 24, 2, 24, [
      { color: 0xffffff, alpha: 0.55, offset: 0 },
      { color: 0xffffff, alpha: 0.16, offset: 0.6 },
      { color: 0xffffff, alpha: 0, offset: 1 },
    ]);
    g.fillCircle(24, 24, 24);
    g.fillStyle(0xffffff, 1);
    g.fillPoints(pts, true, true);
  });

  bakeTexture(scene, "fx_star4", FX_TEX.star4, FX_TEX.star4, (g) => {
    const c = 18, long = 17, short = 4.2;
    const pts = [];
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rr = i % 2 === 0 ? long : short;
      pts.push(V(c + Math.cos(a) * rr, c + Math.sin(a) * rr));
    }
    g.fillStyle(0xffffff, 0.95);
    g.fillPoints(pts, true, true);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(c, c, 3);
  });

  bakeTexture(scene, "fx_dust", FX_TEX.dust, FX_TEX.dust, (g) => {
    const puffs = [[24, 28, 15], [14, 32, 10], [35, 33, 11], [24, 20, 9]];
    for (const [x, y, r] of puffs) {
      g.fillStyle(0xffffff, 0.55);
      g.fillRadialGradient(x, y, 0, r, [
        { color: 0xffffff, alpha: 0.62, offset: 0 },
        { color: 0xffffff, alpha: 0, offset: 1 },
      ]);
      g.fillCircle(x, y, r);
    }
  });

  bakeTexture(scene, "fx_petal", FX_TEX.petal, FX_TEX.petal, (g) => {
    g.fillStyle(0xffffff, 0.96);
    g.fillEllipse(14, 14, 22, 12);
    g.fillStyle(0xffffff, 0.4);
    g.fillEllipse(12, 12, 12, 5);
  });
}

/* ---------- hex tile ---------- */
function hexPts(cx, cy, r) {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    out.push(V(cx + r * Math.cos(a), cy + r * Math.sin(a)));
  }
  return out;
}

export function ensureHexTexture(scene) {
  return bakeTexture(scene, "hex_tile", HEX_TEX.w, HEX_TEX.h, (g) => {
    const { cx, cy, r } = HEX_TEX;
    // soft drop shadow underneath the pad
    g.fillStyle(0x000000, 0.3);
    fillPoly(g, hexPts(cx, cy + 3, r));

    // grassy pad, lit from the top-left
    g.fillStyle(0xffffff, 1);
    g.fillLinearGradient(cx, cy - r, cx, cy + r, [
      { color: 0x6aa072, offset: 0 },
      { color: 0x4c7c53, offset: 0.62 },
      { color: 0x3a6443, offset: 1 },
    ]);
    fillPoly(g, hexPts(cx, cy, r));

    // warm centre highlight
    g.fillStyle(0xffffff, 1);
    g.fillRadialGradient(cx - r * 0.18, cy - r * 0.22, r * 0.08, r * 1.06, [
      { color: 0xc9f0c4, alpha: 0.32, offset: 0 },
      { color: 0xc9f0c4, alpha: 0.06, offset: 0.58 },
      { color: 0xc9f0c4, alpha: 0, offset: 1 },
    ]);
    fillPoly(g, hexPts(cx, cy, r));

    // grass blades
    g.lineStyle(1.4, 0xbaecbc, 0.24);
    const tufts = [
      [-r * 0.42, r * 0.18], [r * 0.3, -r * 0.36], [r * 0.18, r * 0.46], [-r * 0.16, -r * 0.54],
    ];
    for (const [dx, dy] of tufts) {
      const x = cx + dx, y = cy + dy;
      g.strokePoints([V(x, y), V(x - 2.2, y - 6.4)], false, false);
      g.strokePoints([V(x, y), V(x + 2.1, y - 5)], false, false);
    }

    // ruler edge
    g.lineStyle(1.5, 0x0b1a2e, 0.38);
    strokePoly(g, hexPts(cx, cy, r - 0.8));
  });
}

/* ---------- panda ---------- */
function drawPandaAccessory(g, variant, colour, P, k) {
  const lw = (w) => w * k;
  if (variant === "bamboo") {
    // stalk curving up from the right ear
    g.lineStyle(lw(1.5), 0x3f8f4f, 1);
    g.strokePoints(pathPts([["M", 1, -12], ["Q", 4, -15, 7, -18]], P), false, false);
    g.fillStyle(0x57a863, 1);
    g.lineStyle(lw(1), OUTLINE, 1);
    for (const [x, y, rx, ry, rot] of [[6, -16.5, 4.2, 2, 0.7], [3, -14, 3.6, 1.9, -0.5]]) {
      const c = P(x, y);
      const pts = ellipsePts(c.x, c.y, rx * k, ry * k, rot, 18);
      fillPoly(g, pts);
      strokePoly(g, pts);
    }
  } else if (variant === "bow") {
    const loop = (sx) => pathPts([
      ["M", 0, -12.6],
      ["Q", 4 * sx, -16.4, 7 * sx, -13.6],
      ["Q", 6.4 * sx, -12.4, 7 * sx, -9.6],
      ["Q", 3.4 * sx, -10.6, 0, -12.6],
    ], P);
    g.fillStyle(0xe5432d, 1);
    g.lineStyle(lw(1), OUTLINE, 1);
    for (const sx of [-1, 1]) {
      const pts = loop(sx);
      fillPoly(g, pts);
      strokePoly(g, pts);
    }
    const c = P(0, -12.6);
    g.fillStyle(0xf7ce3e, 1);
    g.fillCircle(c.x, c.y, 1.9 * k);
    g.strokeCircle(c.x, c.y, 1.9 * k);
  } else if (variant === "star") {
    const c = P(0, 3.2);
    const pts = starPts(c.x, c.y, 4.6 * k, 2.1 * k, 5);
    g.fillStyle(0xf7ce3e, 1);
    g.lineStyle(lw(1), OUTLINE, 1);
    fillPoly(g, pts);
    strokePoly(g, pts);
  } else if (variant === "lantern") {
    g.lineStyle(lw(1), OUTLINE, 1);
    g.strokePoints(pathPts([["M", -8.5, -0.5], ["Q", -11, 3, -11.5, 5]], P), false, false);
    const c = P(-11.5, 7.4);
    g.fillStyle(colour, 1);
    g.fillCircle(c.x, c.y, 3.4 * k);
    g.strokeCircle(c.x, c.y, 3.4 * k);
    g.fillStyle(0xf7ce3e, 1);
    g.fillCircle(c.x, c.y, 1.3 * k);
  }
}

function drawPanda(g, variant, colour) {
  const { ax, ay, s: k } = PANDA_TEX;
  const P = (x, y) => V(ax + x * k, ay + y * k);
  const lw = (w) => w * k;
  const ell = (x, y, rx, ry, color, alpha = 1, rot = 0) => {
    g.fillStyle(color, alpha);
    const c = P(x, y);
    if (rot) fillPoly(g, ellipsePts(c.x, c.y, rx * k, ry * k, rot, 20));
    else g.fillEllipse(c.x, c.y, rx * 2 * k, ry * 2 * k);
  };
  const strokedEll = (x, y, rx, ry, color, width, rot = 0) => {
    const c = P(x, y);
    g.lineStyle(width * k, color, 1);
    if (rot) strokePoly(g, ellipsePts(c.x, c.y, rx * k, ry * k, rot, 20));
    else g.strokeEllipse(c.x, c.y, rx * 2 * k, ry * 2 * k);
  };

  // round body wearing the scarf
  ell(0, 4, 11, 7, OUTLINE);
  ell(0, 4, 9.5, 5.6, 0xe8e0ce);
  ell(0, 4.5, 9.8, 5.9, colour);
  ell(0, 6.2, 9.8, 4.4, 0x000000, 0.18);

  // head
  const head = P(0, -4);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(head.x, head.y, 8.5 * k);
  g.lineStyle(lw(1.3), OUTLINE, 1);
  g.strokeCircle(head.x, head.y, 8.5 * k);

  // ears
  for (const sx of [-1, 1]) {
    const e = P(sx * 5.2, -9.5);
    g.fillStyle(0x1a1a1a, 1);
    g.fillCircle(e.x, e.y, 2.6 * k);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(e.x, e.y, 1.4 * k);
  }

  // eye patches + highlights
  for (const sx of [-1, 1]) {
    ell(sx * 3.4, -4.6, 2.2, 3, 0x1a1a1a, 1, sx * 0.25);
    const hl = P(sx * 3.4, -5.2);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(hl.x, hl.y, 0.8 * k);
  }

  // mouth
  const m0 = P(-2.2, -1.2), m1 = P(2.2, -1.2);
  g.lineStyle(lw(1.2), OUTLINE, 1);
  g.strokePoints([m0, m1], false, false);

  // scarf band
  const scarf = pathPts([
    ["M", -8, -1],
    ["Q", 0, 2.6, 8, -1],
    ["L", 8, 2],
    ["Q", 0, 5.4, -8, 2],
    ["L", -8, -1],
  ], P);
  g.fillStyle(colour, 1);
  g.lineStyle(lw(1.2), OUTLINE, 1);
  fillPoly(g, scarf);
  strokePoly(g, scarf);

  drawPandaAccessory(g, variant, colour, P, k);
}

/* ---------- custom panda artwork (panda.png, Settings toggle) ---------- */
let customPandaImg = null;
let customPandaActive = false;
let customPandaVersion = 0;

export function setCustomPandaImage(img) {
  customPandaImg = img || null;
  customPandaActive = !!img;
  customPandaVersion++;
}
export function clearCustomPandaImage() {
  customPandaImg = null;
  customPandaActive = false;
  customPandaVersion++;
}
export function hasCustomPandaImage() {
  return !!(customPandaActive && customPandaImg);
}

function bakeCustomPandaTexture(scene, colourId) {
  const col = COLOURS.find(c => c.id === colourId) || COLOURS[0];
  const key = "panda_custom_" + customPandaVersion + "_" + colourId;
  if (scene.textures.exists(key)) return key;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(PANDA_TEX.w * TEX_SCALE);
    canvas.height = Math.round(PANDA_TEX.h * TEX_SCALE);
    const c = canvas.getContext("2d");
    if (!c) return null;
    c.scale(TEX_SCALE, TEX_SCALE);
    const { ax, ay, s: k } = PANDA_TEX;
    /* Same placement as the legacy drawPanda custom branch: a 30x30 local
       image centred at (0, 1.5) with the team-colour scarf painted on top. */
    c.drawImage(customPandaImg, ax - 15 * k, ay - 13.5 * k, 30 * k, 30 * k);
    const X = x => ax + x * k, Y = y => ay + y * k;
    c.beginPath();
    c.moveTo(X(-6.5), Y(-1.5));
    c.quadraticCurveTo(X(0), Y(1.6), X(6.5), Y(-1.5));
    c.lineTo(X(6.5), Y(1.4));
    c.quadraticCurveTo(X(0), Y(4.4), X(-6.5), Y(1.4));
    c.closePath();
    c.fillStyle = col.hex;
    c.fill();
    c.strokeStyle = "#3A2A20";
    c.lineWidth = 1.2 * k;
    c.stroke();
    const tex = scene.textures.addCanvas(key, canvas);
    if (!tex) return null;
    return key;
  } catch (e) {
    return null;
  }
}

export function ensurePandaTexture(scene, variant = "classic", colourId = "red", procedural = false) {
  if (!procedural && hasCustomPandaImage()) {
    const key = bakeCustomPandaTexture(scene, colourId);
    if (key) return key;
  }
  const col = COLOURS.find(c => c.id === colourId) || COLOURS[0];
  const key = "panda_" + variant + "_" + colourId;
  return bakeTexture(scene, key, PANDA_TEX.w, PANDA_TEX.h, (g) => {
    drawPanda(g, variant, hexNum(col.hex));
  });
}

/* ---------- token symbols (drawn on lanterns) ---------- */
function drawSymbol(g, sym, ox, oy, k, colour) {
  const P = (x, y) => V(ox + x * k, oy + y * k);
  const line = (w, alpha = 1) => g.lineStyle(w * k, OUTLINE, alpha);
  if (sym === "wave") {
    line(1.7);
    for (const pts of [
      pathPts([["M", -5, 1], ["Q", -2.5, -3, 0, 1], ["Q", 2.5, 5, 5, 1]], P),
      pathPts([["M", -5, 4.5], ["Q", -2.5, 0.5, 0, 4.5], ["Q", 2.5, 8.5, 5, 4.5]], P),
    ]) g.strokePoints(pts, false, false);
    return;
  }
  let pts, fill = true;
  if (sym === "flame") {
    pts = pathPts([
      ["M", 0, -5.5], ["Q", 4, -1, 4.2, 2.2], ["Q", 4.6, 5, 0, 5.6],
      ["Q", -4.6, 5, -4.2, 2.2], ["Q", -4, -1, 0, -5.5],
    ], P);
  } else if (sym === "star") {
    const c = P(0, 0);
    pts = starPts(c.x, c.y, 5.6 * k, 2.2 * k, 5);
  } else if (sym === "leaf") {
    pts = pathPts([["M", 0, -5.5], ["Q", 5, -1, 0, 5.5], ["Q", -5, -1, 0, -5.5]], P);
  } else if (sym === "drop") {
    pts = pathPts([
      ["M", 0, -5.5], ["C", 4, 0, 4.5, 2.5, 0, 5.5], ["C", -4.5, 2.5, -4, 0, 0, -5.5],
    ], P);
  } else if (sym === "moon") {
    pts = [];
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * (0.35 + 1.3 * (i / 16));
      pts.push(P(Math.cos(a) * 5, Math.sin(a) * 5));
    }
    for (let i = 1; i <= 14; i++) {
      const a = Math.PI * (1.35 - 0.9 * (i / 14));
      pts.push(P(1.5 + Math.cos(a) * 4.2, -0.5 + Math.sin(a) * 4.2));
    }
  } else if (sym === "sun") {
    const c = P(0, 0);
    g.fillStyle(colour, 1);
    g.lineStyle(1.5 * k, OUTLINE, 1);
    g.fillCircle(c.x, c.y, 3.4 * k);
    g.strokeCircle(c.x, c.y, 3.4 * k);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      g.strokePoints([P(Math.cos(a) * 4.7, Math.sin(a) * 4.7), P(Math.cos(a) * 6.4, Math.sin(a) * 6.4)], false, false);
    }
    return;
  } else if (sym === "blossom") {
    g.lineStyle(1.3 * k, OUTLINE, 1);
    g.fillStyle(colour, 1);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const c = P(Math.cos(a) * 3.4, Math.sin(a) * 3.4);
      g.fillCircle(c.x, c.y, 2.9 * k);
      g.strokeCircle(c.x, c.y, 2.9 * k);
    }
    const c = P(0, 0);
    g.fillStyle(0xfbf1dc, 1);
    g.fillCircle(c.x, c.y, 1.5 * k);
    g.strokeCircle(c.x, c.y, 1.5 * k);
    return;
  } else if (sym === "acorn") {
    /* Brown lanterns: a nut with a darker cap and a stem. */
    const c = P(0, 0);
    const body = ellipsePts(c.x, c.y + 1.7 * k, 3.5 * k, 4.2 * k, 0, 20);
    g.fillStyle(colour, 1);
    g.lineStyle(1.3 * k, OUTLINE, 1);
    fillPoly(g, body);
    strokePoly(g, body);
    const cap = ellipsePts(c.x, c.y - 2.6 * k, 4.2 * k, 1.9 * k, 0, 20);
    g.fillStyle(shadeNum(colour, -0.4), 1);
    fillPoly(g, cap);
    strokePoly(g, cap);
    g.lineStyle(1.5 * k, OUTLINE, 1);
    g.strokePoints([P(0, -4), P(0.7, -5.8)], false, false);
    return;
  } else if (sym === "shell") {
    /* Sand lanterns: a scallop fan with three lobes. */
    const fan = [];
    fan.push(P(0, 4.8));
    fan.push(P(-4.5, -0.4));
    const lobes = 3;
    for (let i = 0; i < lobes; i++) {
      const x0 = -4.5 + (9 * i) / lobes;
      const x1 = -4.5 + (9 * (i + 1)) / lobes;
      const mid = (x0 + x1) / 2;
      for (let j = 1; j <= 6; j++) {
        const t = j / 6, u = 1 - t;
        fan.push(P(
          u * u * x0 + 2 * u * t * mid + t * t * x1,
          u * u * -0.4 + 2 * u * t * -3.8 + t * t * -0.4,
        ));
      }
    }
    fan.push(P(4.5, -0.4));
    fan.push(P(0, 4.8));
    pts = fan;
  } else {
    pts = starPts(ox, oy, 5.2 * k, 2.2 * k, 5);
  }
  if (!pts) return;
  if (fill) {
    g.fillStyle(colour, 1);
    g.lineStyle(1.4 * k, OUTLINE, 1);
    fillPoly(g, pts);
    strokePoly(g, pts);
  }
}

/* ---------- lantern ---------- */
function lanternOutlinePts(shape, cx, cy, r) {
  const P = (x, y) => V(cx + x * r, cy + y * r);
  if (shape === "star") {
    return starPts(cx, cy, r, r * 0.45, 5);
  }
  if (shape === "moon") {
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      pts.push(P(Math.cos(a), Math.sin(a)));
    }
    // invert the bite by drawing the outer circle then clipping visually:
    // a crescent made of an outer arc plus an inner arc from the other circle.
    pts.length = 0;
    let a0 = 0.42, a1 = Math.PI * 2 - 0.42; // leave a wedge where the bite sits
    for (let i = 0; i <= 22; i++) {
      const a = a0 + (a1 - a0) * (i / 22);
      pts.push(P(Math.cos(a), Math.sin(a)));
    }
    // inner bite arc (circle centre (0.38,-0.25), radius 0.78) reversed
    const bx = 0.38, by = -0.25, br = 0.78;
    // find intersections angles roughly: just sweep the inner arc between the wedge ends
    const startA = Math.atan2(0 - by, Math.cos(a1) - bx);
    const endA = Math.atan2(Math.sin(a0) - by, Math.cos(a0) - bx);
    let d = endA - startA;
    while (d < 0) d += Math.PI * 2;
    // choose the short way that stays inside the outer circle
    if (d > Math.PI) d -= Math.PI * 2;
    for (let i = 1; i < 18; i++) {
      const a = startA + (d * i) / 18;
      pts.push(P(bx + Math.cos(a) * br, by + Math.sin(a) * br));
    }
    return pts;
  }
  if (shape === "petal") {
    const pts = [];
    const petal = i => {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      return [Math.cos(a) * 0.58, Math.sin(a) * 0.58];
    };
    const p0 = petal(0);
    pts.push(P(p0[0], p0[1]));
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
      const p = petal(i), pn = petal(i + 1);
      const c = [Math.cos(a + Math.PI / 5) * 1.02, Math.sin(a + Math.PI / 5) * 1.02];
      const cur = [P(p[0], p[1]), P(c[0], c[1]), P(pn[0], pn[1])];
      for (let j = 1; j <= 6; j++) {
        const t = j / 6, u = 1 - t;
        pts.push(V(u * u * cur[0].x + 2 * u * t * cur[1].x + t * t * cur[2].x, u * u * cur[0].y + 2 * u * t * cur[1].y + t * t * cur[2].y));
      }
    }
    return pts;
  }
  if (shape === "diamond") {
    return pathPts([
      ["M", 0, -1], ["Q", 0.36, -0.36, 0.76, 0], ["Q", 0.36, 0.36, 0, 1],
      ["Q", -0.36, 0.36, -0.76, 0], ["Q", -0.36, -0.36, 0, -1],
    ], P);
  }
  if (shape === "fish") return ellipsePts(cx + r * 0.1, cy, r * 0.72, r * 0.5, 0, 24);
  return ellipsePts(cx, cy, r, r * 0.82, 0, 26);
}

function paperFill(g, cx, cy, r, hex, misty) {
  g.fillStyle(0xffffff, 1);
  if (misty) {
    g.fillLinearGradient(cx, cy - r, cx, cy + r, [
      { color: 0xb6c0ce, offset: 0 },
      { color: 0x87919f, offset: 1 },
    ]);
  } else {
    g.fillRadialGradient(cx - r * 0.16, cy - r * 0.24, r * 0.04, r * 1.34, [
      { color: 0xfff6ce, offset: 0 },
      { color: hex, offset: 0.34 },
      { color: shadeNum(hex, -0.32), offset: 1 },
    ]);
  }
}

function drawLanternTexture(g, shape, col, largeSym = false) {
  const { cx, cy, r } = LANTERN_TEX;
  const misty = !col;
  const hex = col ? hexNum(col.hex) : 0x9aa4b2;

  // wooden cap
  const cap = [V(cx - r * 0.44, cy - r - 3), V(cx + r * 0.44, cy - r - 3), V(cx + r * 0.3, cy - r - 6), V(cx - r * 0.3, cy - r - 6)];
  g.fillStyle(0x4a3427, 1);
  fillPoly(g, cap);
  g.lineStyle(1.2, 0x2a1d14, 1);
  strokePoly(g, cap);
  g.fillStyle(0x5c4231, 1);
  g.fillRect(cx - r * 0.3, cy - r - 6, r * 0.6, 2);

  // paper body with a warm glow from the flame inside
  if (shape === "fish") {
    const tail = pathPts([
      ["M", -0.28, 0], ["L", -0.92, -0.5], ["Q", -0.74, 0, -0.92, 0.5], ["L", -0.28, 0],
    ], (x, y) => V(cx + x * r, cy + y * r));
    paperFill(g, cx, cy, r, hex, misty);
    fillPoly(g, tail);
    g.lineStyle(1.4, OUTLINE, 1);
    strokePoly(g, tail);
    paperFill(g, cx, cy, r, hex, misty);
    g.fillEllipse(cx + r * 0.1, cy, r * 1.44, r);
    g.lineStyle(1.4, OUTLINE, 1);
    g.strokeEllipse(cx + r * 0.1, cy, r * 1.44, r);
    g.fillStyle(0xfbf1dc, 1);
    g.fillCircle(cx + r * 0.54, cy - r * 0.14, r * 0.12);
    g.lineStyle(1, OUTLINE, 1);
    g.strokeCircle(cx + r * 0.54, cy - r * 0.14, r * 0.12);
  } else {
    paperFill(g, cx, cy, r, hex, misty);
    const body = lanternOutlinePts(shape, cx, cy, r);
    fillPoly(g, body);
    g.lineStyle(1.4, OUTLINE, 1);
    strokePoly(g, body);
  }

  if (shape === "petal" || shape === "diamond") {
    // centre details
    g.fillStyle(0xfbf1dc, 1);
    g.lineStyle(1, OUTLINE, 1);
    if (shape === "petal") {
      g.fillCircle(cx, cy, r * 0.22);
      g.strokeCircle(cx, cy, r * 0.22);
    } else {
      g.lineStyle(1, OUTLINE, 0.4);
      g.strokePoints([V(cx, cy - r * 0.7), V(cx, cy + r * 0.7)], false, false);
      g.strokePoints([V(cx - r * 0.56, cy), V(cx + r * 0.56, cy)], false, false);
    }
  }

  // paper ribs + highlight
  g.lineStyle(1, 0xffffff, 0.18);
  for (let i = -1; i <= 1; i++) {
    g.strokePoints(pathPts([["M", i * 0.42, -0.7], ["Q", i * 0.52, 0, i * 0.42, 0.68]], (x, y) => V(cx + x * r, cy + y * r)), false, false);
  }
  g.fillStyle(0xffffff, 0.3);
  fillPoly(g, ellipsePts(cx - r * 0.34, cy - r * 0.3, r * 0.3, r * 0.17, -0.55, 18));

  // wooden foot + tassel
  g.fillStyle(0x4a3427, 1);
  g.fillRoundedRect(cx - r * 0.36, cy + r * 0.72, r * 0.72, r * 0.22, 3);
  g.lineStyle(1, 0x2a1d14, 1);
  g.strokeRoundedRect(cx - r * 0.36, cy + r * 0.72, r * 0.72, r * 0.22, 3);
  g.lineStyle(1.6, 0xc94f5d, 1);
  g.lineBetween(cx, cy + r * 0.94, cx, cy + r * 1.18);

  if (misty) {
    g.fillStyle(0xdfe8f2, 0.72);
    g.fillEllipse(cx, cy, r * 2.1, r * 1.6);
    // "?" mark
    const q = [];
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI * (0.9 - (1.45 * i) / 14);
      q.push(V(cx + Math.cos(a) * 4.2, cy - 1.2 + Math.sin(a) * 4));
    }
    q.push(V(cx, cy + 2.2));
    q.push(V(cx, cy + 3.4));
    g.lineStyle(2.1, OUTLINE, 1);
    g.strokePoints(q, false, false);
    g.fillStyle(OUTLINE, 1);
    g.fillCircle(cx, cy + 6.2, 1.3);
  } else {
    drawSymbol(g, col.sym, cx, cy, largeSym ? 1.25 : 1, hex);
  }
}

export function ensureLanternTexture(scene, shape = "round", colourId = "red", largeSym = false, misty = false) {
  const sh = ["round", "petal", "diamond", "moon", "fish", "star"].includes(shape) ? shape : "round";
  const key = misty || colourId === "mist"
    ? "lantern_" + sh + "_mist"
    : "lantern_" + sh + "_" + colourId + (largeSym ? "_xl" : "");
  return bakeTexture(scene, key, LANTERN_TEX.w, LANTERN_TEX.h, (g) => {
    const col = (misty || colourId === "mist") ? null : (COLOURS.find(c => c.id === colourId) || COLOURS[0]);
    drawLanternTexture(g, sh, col, !!largeSym);
  });
}

/* ---------- mat ---------- */
export function ensureMatTexture(scene, pattern = "plain") {
  const pat = ["plain", "check", "ring", "stripe", "dot", "gold"].includes(pattern) ? pattern : "plain";
  const key = "mat_" + pat;
  return bakeTexture(scene, key, MAT_TEX.w, MAT_TEX.h, (g) => {
    const { w, h } = MAT_TEX;
    // rounded straw mat
    g.fillStyle(0xffffff, 1);
    g.fillLinearGradient(0, 4, 0, h - 4, [
      { color: 0xecd196, offset: 0 },
      { color: 0xd9b677, offset: 0.55 },
      { color: 0xbe9556, offset: 1 },
    ]);
    g.fillRoundedRect(4, 5, w - 8, h - 10, 13);
    g.lineStyle(2.2, OUTLINE, 0.9);
    g.strokeRoundedRect(4, 5, w - 8, h - 10, 13);

    // inner border
    g.lineStyle(2, 0x8a6535, 0.55);
    g.strokeRoundedRect(11, 12, w - 22, h - 24, 8);

    // woven straw lines
    g.lineStyle(1, 0x7a5a33, 0.1);
    for (let y = 15; y <= h - 15; y += 4) g.lineBetween(14, y, w - 14, y);

    // woven pattern
    if (pat === "check") {
      g.fillStyle(0x8a6535, 0.22);
      for (let row = 0; row < 5; row++) for (let col = 0; col < 14; col++) {
        if ((row + col) % 2 === 0) g.fillRect(14 + col * 9.5, 14 + row * 8.8, 9.5, 8.8);
      }
    } else if (pat === "ring") {
      g.lineStyle(2.2, 0x8a6535, 0.42);
      for (const rr of [8, 16, 24, 32]) g.strokeEllipse(w / 2, h / 2, rr * 2, rr * 1.72);
      g.lineStyle(2, 0x8a6535, 0.28);
      g.strokeEllipse(w / 2, h / 2, 62, 46);
    } else if (pat === "stripe") {
      g.lineStyle(3, 0x8a6535, 0.3);
      for (let x = 20; x <= w - 20; x += 11) g.lineBetween(x, 14, x, h - 14);
    } else if (pat === "dot") {
      g.fillStyle(0x8a6535, 0.42);
      for (let row = 0; row < 4; row++) for (let col = 0; col < 12; col++) {
        g.fillCircle(19 + col * 11 + (row % 2 ? 5.5 : 0), 19 + row * 11.3, 2.2);
      }
    } else if (pat === "gold") {
      g.lineStyle(3.2, 0xf7ce3e, 0.95);
      g.strokeRoundedRect(13, 13, w - 26, h - 26, 7);
      g.fillStyle(0xf7ce3e, 0.85);
      for (const [fx, fy] of [[20, 20], [w - 20, 20], [20, h - 20], [w - 20, h - 20]]) {
        const pts = starPts(fx, fy, 5, 2.1, 5);
        fillPoly(g, pts);
      }
      g.lineStyle(1.4, 0xf7ce3e, 0.55);
      g.strokeEllipse(w / 2, h / 2, 44, 30);
    } else {
      // corner stitches
      g.lineStyle(2, 0x8a6535, 0.4);
      for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const x = w / 2 + sx * (w / 2 - 20), y = h / 2 + sy * (h / 2 - 17);
        g.strokePoints([V(x - 4, y), V(x, y + 4), V(x + 4, y)], false, false);
      }
    }

    // fringe on the two short ends
    g.lineStyle(1.6, 0x8a6535, 0.55);
    for (let y = 18; y <= h - 18; y += 5) {
      g.lineBetween(2, y, 7, y + 1.2);
      g.lineBetween(w - 2, y, w - 7, y + 1.2);
    }
  });
}

/* ---------- rock, gate, blanket ---------- */
export function bakeProps(scene) {
  bakeTexture(scene, "rock", ROCK_TEX.w, ROCK_TEX.h, (g) => {
    const P = (x, y) => V(ROCK_TEX.cx + x, ROCK_TEX.cy + y);
    const rock = [[-12, 8], [-9, -6], [2, -11], [11, -3], [10, 8]].map(([x, y]) => P(x, y));
    g.fillStyle(0x7a7f8c, 1);
    g.lineStyle(1.5, OUTLINE, 1);
    fillPoly(g, rock);
    strokePoly(g, rock);
    const hi = [[-9, -6], [2, -11], [4, -2], [-6, -1]].map(([x, y]) => P(x, y));
    g.fillStyle(0x9aa0ad, 1);
    fillPoly(g, hi);
    // mossy tuft
    g.fillStyle(0x5d9b62, 0.8);
    g.fillEllipse(ROCK_TEX.cx + 5, ROCK_TEX.cy - 3, 7, 3.4);
  });

  bakeTexture(scene, "gate_frame", GATE_TEX.w, GATE_TEX.h, (g) => {
    const P = (x, y) => V(GATE_TEX.cx + x, GATE_TEX.cy + y);
    // posts
    g.fillStyle(0x3a7d44, 1);
    for (const sx of [-11, 11]) g.fillRoundedRect(GATE_TEX.cx + sx - 2.6, GATE_TEX.cy - 12, 5.2, 24, 2.6);
    // bamboo crossbars
    g.fillStyle(0xe0ae45, 1);
    g.lineStyle(1, 0x8a6535, 0.8);
    for (const sy of [-5.5, 5.5]) {
      g.fillRoundedRect(GATE_TEX.cx - 12.5, GATE_TEX.cy + sy - 1.6, 25, 3.2, 1.6);
    }
    // post highlights
    g.lineStyle(1.2, 0x74c07c, 0.55);
    for (const sx of [-11, 11]) g.lineBetween(GATE_TEX.cx + sx - 1.4, GATE_TEX.cy - 10, GATE_TEX.cx + sx - 1.4, GATE_TEX.cy + 10);
  });

  bakeTexture(scene, "blanket", BLANKET_TEX.w, BLANKET_TEX.h, (g) => {
    const P = (x, y) => V(BLANKET_TEX.cx + x, BLANKET_TEX.cy + y);
    // base
    g.fillStyle(0xe8dcc0, 1);
    g.fillRoundedRect(BLANKET_TEX.cx - 13, BLANKET_TEX.cy - 9, 26, 18, 4);
    // patchwork quilt squares
    const patches = [
      [-12.2, -8.2, 0xc94f5d], [0.4, 0.4, 0x3f7f9e], [-12.2, 0.4, 0xe0ae45], [0.4, -8.2, 0x1597a0],
    ];
    for (const [x, y, col] of patches) {
      g.fillStyle(col, 1);
      g.fillRoundedRect(BLANKET_TEX.cx + x, BLANKET_TEX.cy + y, 11.8, 7.8, 2.6);
    }
    // outline
    g.lineStyle(1.4, OUTLINE, 1);
    g.strokeRoundedRect(BLANKET_TEX.cx - 13, BLANKET_TEX.cy - 9, 26, 18, 4);
    // stitched "z"
    g.lineStyle(1.9, 0xfbf1dc, 1);
    g.strokePoints([P(-3.4, -2.6), P(3.4, -2.6), P(-3.4, 3.4), P(3.4, 3.4)], false, false);
  });
}

export function bakeAll(scene, save) {
  bakeCommon(scene);
  ensureHexTexture(scene);
  bakeProps(scene);
  for (const pat of ["plain", "check", "ring", "stripe", "dot", "gold"]) ensureMatTexture(scene, pat);
  const variant = (save && save.panda) || "classic";
  for (const c of COLOURS) ensurePandaTexture(scene, variant, c.id);
  const shape = (save && save.shape) || "round";
  for (const c of COLOURS) ensureLanternTexture(scene, shape, c.id, !!(save && save.settings && save.settings.largeSym));
}
