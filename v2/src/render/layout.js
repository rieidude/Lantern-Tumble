// Pure layout + pointy-top hex maths (no Phaser, no DOM) so it can be unit
// tested in Node and shared by the renderer and the hit-testing code.
// Geometry matches the legacy renderer (HANDOFF.md §8): odd-r offset hexes,
// R = circumradius, hexW = sqrt(3)R, row pitch = 1.5R.
export const SQ3 = Math.sqrt(3);
export const DIR_ANGLE = [0, 1, 2, 3, 4, 5].map(i => (-i * Math.PI) / 3);

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* All sizes are CSS pixels. topInset / bottomInset are the areas covered by
   the DOM HUD and bottom dock so the board never hides underneath them. */
export function computeLayout({ W, H, cols, rows, matCount = 4, topInset = 60, bottomInset = 60 }) {
  const pad = clamp(W * 0.03, 8, 20);

  /* ---- river band (top) ---- */
  const river = {
    x: pad,
    y: Math.round(topInset),
    w: W - pad * 2,
    h: Math.round(clamp(H * 0.13, 56, 108)),
  };

  /* ---- tea-mat band (bottom) ---- */
  const matBandH = Math.round(clamp(H * 0.19, 88, 170));
  const matBand = { x: pad, y: Math.round(H - bottomInset - matBandH), w: W - pad * 2, h: matBandH };

  /* ---- meadow: fit the grid between the two bands ---- */
  const gap = clamp(H * 0.014, 6, 14);
  const meadowTop = river.y + river.h + gap;
  const meadowBottom = matBand.y - gap;
  const availH = Math.max(24, meadowBottom - meadowTop);
  const availW = Math.max(40, W - pad * 2 - 6);
  const spanW = SQ3 * (cols + 0.5);
  const spanH = 1.5 * rows + 0.5;
  const R = clamp(Math.min(availH / spanH, availW / spanW), 7, 78);
  const hexW = SQ3 * R;
  const hexH = 2 * R;
  const meadow = {
    x: pad + 3 + (availW - spanW * R) / 2,
    y: meadowTop + (availH - spanH * R) / 2,
    w: spanW * R,
    h: spanH * R,
  };
  const originX = meadow.x + hexW / 2;
  const originY = meadow.y + R;

  /* ---- mats: fit all slots, keep room for the progress pips ---- */
  const nMats = Math.max(1, matCount);
  const slotW = Math.min((W - pad * 2 - 8) / nMats, 190);
  const rowX = (W - slotW * nMats) / 2;
  const progressY = matBand.y + matBand.h - 11;
  const matAreaH = matBand.h - 24;
  const matW = Math.max(30, Math.min(slotW - 10, matAreaH / 0.84, 150));
  const matH = matW * 0.45;                 // 72 / 160 texture aspect
  const matPandaPx = matW * 0.58;
  const pandaLocalY = -(matH * 0.5 + matPandaPx * 0.12);
  const topExtent = -(pandaLocalY - matPandaPx * 0.5);
  const botExtent = matH * 0.5 + 6;
  const groupH = topExtent + botExtent;
  const matY = matBand.y + 4 + Math.max(0, (matAreaH - groupH) / 2) + topExtent;

  return {
    W, H, pad, topInset, bottomInset,
    river, meadow, matBand,
    R, hexW, hexH, originX, originY, spanW, spanH,
    meadowTop, meadowBottom,
    nMats, slotW, rowX, matW, matH, matPandaPx, pandaLocalY, matY, progressY,
  };
}

export function hexToPixel(L, q, r) {
  return [L.originX + (q + ((r & 1) ? 0.5 : 0)) * L.hexW, L.originY + r * 1.5 * L.R];
}

/* Exact cube-rounding inverse of hexToPixel (ported from legacy index.html). */
export function pixelToHex(L, x, y) {
  const fz = (y - L.originY) / (1.5 * L.R);
  const fx = (x - L.originX) / L.hexW;
  const q = fx - fz / 2, z = fz, yy = -q - z;
  let rx = Math.round(q), ry = Math.round(yy), rz = Math.round(z);
  const dx = Math.abs(rx - q), dy = Math.abs(ry - yy), dz = Math.abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  // "+ 0" normalises -0 so callers can compare cells with deepEqual
  return [rx + ((rz - (rz & 1)) / 2) + 0, rz + 0];
}

export function matSlotCenter(L, i) {
  return [L.rowX + L.slotW * (i + 0.5), L.matY];
}
