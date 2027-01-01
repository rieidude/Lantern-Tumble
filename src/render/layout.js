// Pure layout + pointy-top hex maths (no Phaser, no DOM) so it can be unit
// tested in Node and shared by the renderer and the hit-testing code.
// Geometry matches the legacy renderer (HANDOFF.md §8): odd-r offset hexes,
// R = circumradius, hexW = sqrt(3)R, row pitch = 1.5R.
export const SQ3 = Math.sqrt(3);
export const DIR_ANGLE = [0, 1, 2, 3, 4, 5].map(i => (-i * Math.PI) / 3);

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/* All sizes are CSS pixels. topInset / bottomInset are the areas covered by
   the DOM HUD and bottom dock so the board never hides underneath them.

   Two compositions share one contract:
   - "stack" (portrait / narrow): river on top, board in the middle, mats
     along the bottom, with the river and mat band shrinking toward their
     floors when doing so grows the board.
   - "rail" (wide / landscape): the board gets the full height beside a
     right-hand rail holding the river above a grid of tea mats, so wide
     screens use their horizontal room instead of squeezing the board. */
export function computeLayout({ W, H, cols, rows, matCount = 4, topInset = 60, bottomInset = 60, lanes = 1 }) {
  const pad = clamp(W * 0.03, 8, 20);
  const nMats = Math.max(1, matCount);
  const spanW = SQ3 * (cols + 0.5);
  const spanH = 1.5 * rows + 0.5;

  const stack = buildStack({ W, H, nMats, topInset, bottomInset, pad, spanW, spanH });
  const rail = buildRail({ W, H, nMats, topInset, bottomInset, pad, spanW, spanH, lanes });
  const useRail = !!(rail && rail.R > stack.R * 1.12 + 0.5);
  return useRail ? rail : stack;
}

function buildStack({ W, H, nMats, topInset, bottomInset, pad, spanW, spanH }) {
  const gap = clamp(H * 0.014, 6, 14);
  const availW = Math.max(40, W - pad * 2 - 6);
  const maxR = 78;

  /* ---- mats along the bottom: keep the width-bound mat size ---- */
  const slotW = Math.min((W - pad * 2 - 8) / nMats, 190);
  const rowX = (W - slotW * nMats) / 2;
  const matWw = Math.min(slotW - 10, 150);
  const preferredRiverH = Math.round(clamp(H * 0.13, 56, 108));
  const preferredMatBandH = Math.round(clamp(H * 0.19, 88, 170));
  /* Only reclaim mat-band height that the mats were not using anyway. */
  const matBandFloor = Math.min(
    preferredMatBandH,
    Math.max(88, Math.ceil(24 + 0.84 * Math.max(30, matWw))),
  );

  const availHFor = (riverH, matBandH) =>
    Math.max(24, H - topInset - bottomInset - riverH - matBandH - gap * 2);
  const RFor = (riverH, matBandH) =>
    clamp(Math.min(availHFor(riverH, matBandH) / spanH, availW / spanW), 7, maxR);

  let riverH = preferredRiverH;
  let matBandH = preferredMatBandH;
  const widthLimit = clamp(Math.min(availW / spanW, maxR), 7, maxR);
  /* When the grid is height-limited, first shorten the river band, then
     reclaim unused mat-band padding, stopping as soon as the grid fits the
     available width (or both bands reach their floors). */
  if (RFor(riverH, matBandH) < widthLimit - 1e-9) {
    riverH = 56;
    if (RFor(riverH, matBandH) < widthLimit - 1e-9) matBandH = matBandFloor;
  }

  const river = {
    x: pad,
    y: Math.ceil(topInset),
    w: W - pad * 2,
    h: riverH,
  };
  const matBand = {
    x: pad,
    y: Math.floor(H - bottomInset - matBandH),
    w: W - pad * 2,
    h: matBandH,
  };

  /* ---- meadow: fit the grid between the two bands ---- */
  const meadowTop = river.y + river.h + gap;
  const meadowBottom = matBand.y - gap;
  const availH = Math.max(24, meadowBottom - meadowTop);
  const R = clamp(Math.min(availH / spanH, availW / spanW), 7, maxR);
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
    mode: "stack",
    W, H, pad, topInset, bottomInset,
    river, meadow, matBand, rail: null,
    R, hexW, hexH, originX, originY, spanW, spanH,
    meadowTop, meadowBottom,
    nMats, slotW, rowX, matW, matH, matPandaPx, pandaLocalY, matY, progressY,
    matCols: nMats, matRows: 1, matRowPitch: 0, gridCenterX: W / 2,
    pipsX: W / 2, pipsW: W,
  };
}

function buildRail({ W, H, nMats, topInset, bottomInset, pad, spanW, spanH, lanes = 1 }) {
  const lanesN = Math.max(1, (lanes | 0) || 1);
  const stageH = H - topInset - bottomInset;
  if (stageH < 96) return null;

  /* Right-hand rail: wide enough for five lanterns per lane and a
     comfortable mat grid, but never more than the screen can spare. */
  const riverNeedW = 10 + lanesN * 162;
  let railW = clamp(Math.max(W * 0.30, 236, riverNeedW), 236, 380);
  railW = Math.min(railW, Math.max(200, W * 0.44));
  railW = Math.min(railW, W - pad * 2 - 150);
  if (railW < 180) return null;

  const colGap = clamp(W * 0.024, 16, 36);
  const vMargin = clamp(H * 0.018, 6, 16);
  const availBoardW = Math.max(40, W - pad * 2 - colGap - railW);
  const availBoardH = Math.max(24, stageH - vMargin * 2);
  const R = clamp(Math.min(availBoardH / spanH, availBoardW / spanW), 7, 78);
  if (R <= 7.01) return null;

  const hexW = SQ3 * R;
  const hexH = 2 * R;
  const boardW = spanW * R;
  const boardH = spanH * R;
  const totalW = boardW + colGap + railW;
  const startX = (W - totalW) / 2;
  const meadow = {
    x: startX,
    y: topInset + vMargin + (availBoardH - boardH) / 2,
    w: boardW,
    h: boardH,
  };
  const railX = startX + boardW + colGap;
  const originX = meadow.x + hexW / 2;
  const originY = meadow.y + R;

  /* River above the mat grid, vertically centred as one rail block. */
  let riverH = Math.round(clamp(stageH * 0.13, 56, 92));
  const riverGap = clamp(H * 0.016, 8, 16);
  const rowGap = clamp(railW * 0.035, 8, 14);
  const pipsDrop = 28;
  const pipsPadBottom = 12;
  const gridInnerW = railW - 8;
  const gridCenterX = railX + railW / 2;

  const pickGrid = (rH) => {
    const maxGridH = stageH - rH - riverGap - pipsDrop - pipsPadBottom - 2;
    if (maxGridH < 20) return null;
    const minGroupH = 0.8096 * 30 + 6;
    let best = null;
    const maxCols = Math.min(nMats, 6);
    for (let c = 1; c <= maxCols; c++) {
      const rws = Math.ceil(nMats / c);
      const slotW = gridInnerW / c;
      const byW = Math.min(slotW - 10, 150);
      if (byW < 30) continue;
      if (rws * minGroupH + (rws - 1) * rowGap > maxGridH) continue;
      const byH = ((maxGridH - (rws - 1) * rowGap) / rws - 6) / 0.8096;
      if (byH < 30) continue;
      const matW = Math.min(byW, byH, 150);
      const better = !best || matW > best.matW + 0.01 ||
        (Math.abs(matW - best.matW) <= 0.01 &&
          (rws < best.rows || (rws === best.rows && c > best.cols)));
      if (better) best = { cols: c, rows: rws, slotW, matW };
    }
    return best;
  };

  let rH = riverH;
  let grid = pickGrid(rH);
  if (!grid) {
    rH = 56;
    grid = pickGrid(rH);
  }
  if (!grid) return null;

  const matCols = grid.cols;
  const matRows = grid.rows;
  const slotW = grid.slotW;
  const matW = grid.matW;
  const matH = matW * 0.45;
  const matPandaPx = matW * 0.58;
  const pandaLocalY = -(matH * 0.5 + matPandaPx * 0.12);
  const topExtent = -(pandaLocalY - matPandaPx * 0.5);
  const botExtent = matH * 0.5 + 6;
  const groupH = topExtent + botExtent;
  const gridH = matRows * groupH + (matRows - 1) * rowGap;
  const matRowPitch = groupH + rowGap;
  const contentH = rH + riverGap + gridH + pipsDrop + pipsPadBottom;
  const blockTop = topInset + Math.max(0, (stageH - contentH) / 2);

  const river = { x: railX, y: blockTop, w: railW, h: rH };
  const gridTop = river.y + rH + riverGap;
  const matY = gridTop + topExtent;
  const gridBottom = gridTop + gridH;
  const progressY = gridBottom + pipsDrop;
  const matBand = {
    x: railX,
    y: gridTop - 2,
    w: railW,
    h: progressY + pipsPadBottom - (gridTop - 2),
  };
  const rail = {
    x: railX,
    y: river.y,
    w: railW,
    h: matBand.y + matBand.h - river.y,
  };
  const rowX = gridCenterX - (matCols * slotW) / 2;

  return {
    mode: "rail",
    W, H, pad, topInset, bottomInset,
    river, meadow, matBand, rail,
    R, hexW, hexH, originX, originY, spanW, spanH,
    meadowTop: meadow.y,
    meadowBottom: meadow.y + meadow.h,
    nMats, slotW, rowX, matW, matH, matPandaPx, pandaLocalY, matY, progressY,
    matCols, matRows, matRowPitch, gridCenterX,
    pipsX: gridCenterX, pipsW: railW,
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

/* Mats sit in one centred row in stack mode and in a centred grid in rail
   mode; both are described by matCols / slotW / matY / matRowPitch. */
export function matSlotCenter(L, i) {
  const cols = Math.max(1, L.matCols || L.nMats || 1);
  const row = Math.floor(i / cols);
  const col = i % cols;
  const rowStart = row * cols;
  const count = Math.min(cols, L.nMats - rowStart);
  const cx = L.gridCenterX + (col - (count - 1) / 2) * L.slotW;
  const cy = L.matY + row * (L.matRowPitch || 0);
  return [cx, cy];
}
