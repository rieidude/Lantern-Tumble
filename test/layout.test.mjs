// Pure layout + hex maths tests (no browser required).
import test from "node:test";
import assert from "node:assert/strict";
import {
  computeLayout, hexToPixel, pixelToHex, matSlotCenter, DIR_ANGLE, clamp, SQ3,
} from "../src/render/layout.js";

test("hexToPixel and pixelToHex round-trip for every cell of an 8x11 grid", () => {
  const L = computeLayout({ W: 1200, H: 800, cols: 8, rows: 11, matCount: 4, topInset: 70, bottomInset: 66 });
  assert.ok(L.R > 7 && L.R <= 78);
  for (let r = 0; r < 11; r++) {
    for (let q = 0; q < 8; q++) {
      const [x, y] = hexToPixel(L, q, r);
      const back = pixelToHex(L, x, y);
      assert.deepEqual(back, [q, r], "round trip for cell " + q + "," + r);
    }
  }
});

test("points near a hex centre stay inside that hex", () => {
  const L = computeLayout({ W: 1000, H: 760, cols: 6, rows: 7, matCount: 4, topInset: 64, bottomInset: 62 });
  for (let r = 0; r < 7; r++) {
    for (let q = 0; q < 6; q++) {
      const [x, y] = hexToPixel(L, q, r);
      // 45% of the circumradius is well inside the inradius (0.866 R)
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + 0.2;
        const got = pixelToHex(L, x + Math.cos(a) * L.R * 0.45, y + Math.sin(a) * L.R * 0.45);
        assert.deepEqual(got, [q, r], "sample " + i + " of cell " + q + "," + r);
      }
    }
  }
});

test("pointy-top geometry: odd rows shift right by half a hex", () => {
  const L = computeLayout({ W: 900, H: 700, cols: 6, rows: 7, matCount: 4, topInset: 60, bottomInset: 60 });
  assert.ok(Math.abs(L.hexW - SQ3 * L.R) < 1e-9);
  assert.ok(Math.abs(L.hexH - 2 * L.R) < 1e-9);
  const [x0, y0] = hexToPixel(L, 0, 0);
  const [x1, y1] = hexToPixel(L, 0, 1);
  const [x2, y2] = hexToPixel(L, 0, 2);
  assert.ok(Math.abs((x1 - x0) - L.hexW * 0.5) < 1e-9);
  assert.ok(Math.abs((x2 - x0)) < 1e-9);
  assert.ok(Math.abs((y1 - y0) - 1.5 * L.R) < 1e-9);
  assert.ok(Math.abs((y2 - y0) - 3 * L.R) < 1e-9);
});

test("layout keeps the board, river and mats inside the HUD/dock safe area on common screens", () => {
  const cases = [
    { W: 1200, H: 800, cols: 8, rows: 11, matCount: 4, topInset: 68, bottomInset: 62 },
    { W: 390, H: 844, cols: 8, rows: 11, matCount: 4, topInset: 98, bottomInset: 74 },
    { W: 820, H: 1180, cols: 8, rows: 11, matCount: 4, topInset: 66, bottomInset: 64 },
    { W: 360, H: 640, cols: 6, rows: 7, matCount: 4, topInset: 74, bottomInset: 66 },
    { W: 800, H: 480, cols: 6, rows: 7, matCount: 4, topInset: 56, bottomInset: 54 },
    { W: 1100, H: 780, cols: 8, rows: 11, matCount: 3, topInset: 67, bottomInset: 60 },
    { W: 844, H: 390, cols: 8, rows: 11, matCount: 3, topInset: 67, bottomInset: 70, lanes: 2 },
  ];
  for (const c of cases) {
    const L = computeLayout(c);
    const label = c.W + "x" + c.H + " " + c.cols + "x" + c.rows + " mats" + c.matCount + " " + L.mode;
    const safeBottom = c.H - c.bottomInset;
    assert.ok(L.R >= 7 && L.R <= 78, label + " R=" + L.R);
    assert.ok(L.mode === "stack" || L.mode === "rail", label + " mode");

    // river sits inside the safe area and fits the screen
    assert.ok(L.river.x >= -0.01 && L.river.x + L.river.w <= c.W + 0.01, label + " river width");
    assert.ok(L.river.y >= c.topInset - 0.01, label + " river top");
    assert.ok(L.river.y + L.river.h <= safeBottom + 0.01, label + " river bottom");
    assert.ok(L.river.h >= 56 && L.river.h <= 108, label + " river height");

    // board stays inside the safe area, never under the DOM chrome
    assert.ok(L.meadow.x >= -0.01 && L.meadow.x + L.meadow.w <= c.W + 0.01, label + " meadow width");
    assert.ok(L.meadow.y >= c.topInset - 0.01, label + " meadow top");
    assert.ok(L.meadow.y + L.meadow.h <= safeBottom + 0.01, label + " meadow bottom");

    // mat band + every mat slot stay on screen
    assert.ok(L.matBand.y >= 0 && L.matBand.y + L.matBand.h <= safeBottom + 0.01, label + " mat band");
    assert.ok(L.matBand.x >= 0 && L.matBand.x + L.matBand.w <= c.W + 0.01, label + " mat band width");
    assert.ok(L.pipsX >= L.matBand.x && L.pipsX <= L.matBand.x + L.matBand.w, label + " pips x");
    for (let i = 0; i < L.nMats; i++) {
      const [cx, cy] = matSlotCenter(L, i);
      assert.ok(cx - L.matW / 2 >= -0.01 && cx + L.matW / 2 <= c.W + 0.01, label + " mat " + i + " x");
      assert.ok(cy - L.matH / 2 >= L.matBand.y - 0.01, label + " mat " + i + " top");
      assert.ok(cy + L.matH / 2 <= L.matBand.y + L.matBand.h + 0.01, label + " mat " + i + " bottom");
      assert.ok(L.matW >= 30 && L.matW <= 150, label + " mat width");
      assert.ok(Math.abs(L.matH - L.matW * 0.45) < 1e-9, label + " mat aspect");
    }
    const pandaTop = L.matY + L.pandaLocalY - L.matPandaPx * 0.5;
    assert.ok(pandaTop >= L.matBand.y - 1, label + " panda top clears band");
    assert.ok(L.progressY > L.matY + L.matH / 2, label + " pips below mats");
    assert.ok(L.progressY < L.matBand.y + L.matBand.h, label + " pips inside band");

    if (L.mode === "stack") {
      assert.ok(L.meadowTop > L.river.y + L.river.h, label + " meadow starts below river");
      assert.ok(L.meadowBottom <= L.matBand.y + 0.01, label + " meadow ends above mats");
      assert.ok(L.meadow.y >= L.meadowTop - 0.01, label + " meadow y");
      assert.ok(L.meadow.y + L.meadow.h <= L.meadowBottom + 0.01, label + " meadow bottom inside band");
      assert.ok(L.matCols === L.nMats && L.matRows === 1, label + " stack mats in one row");
      assert.ok(L.matY - L.matBand.y > L.matBand.h * 0.2, label + " panda fits in band");
      const [first] = matSlotCenter(L, 0);
      const [last] = matSlotCenter(L, L.nMats - 1);
      assert.ok(first < last, label + " mats ordered left to right");
    } else {
      assert.ok(L.rail && L.rail.x >= L.meadow.x + L.meadow.w - 0.01, label + " rail right of board");
      assert.ok(L.river.x >= L.meadow.x + L.meadow.w - 0.01, label + " river clear of board");
      assert.ok(L.matBand.x >= L.meadow.x + L.meadow.w - 0.01, label + " mats clear of board");
      assert.ok(L.rail.x + L.rail.w <= c.W + 0.01 && L.rail.y >= c.topInset - 0.01 &&
        L.rail.y + L.rail.h <= safeBottom + 0.01, label + " rail inside safe area");
      assert.ok(L.matCols >= 1 && L.matRows >= 1 && L.matCols * L.matRows >= L.nMats, label + " mat grid");
      assert.ok(L.rowX >= L.rail.x - 0.01 && L.rowX + L.matCols * L.slotW <= L.rail.x + L.rail.w + 0.01,
        label + " mat grid fits rail");
      for (let r = 0; r < L.matRows; r++) {
        const idx = [];
        for (let i = 0; i < L.nMats; i++) if (Math.floor(i / L.matCols) === r) idx.push(i);
        const xs = idx.map(i => matSlotCenter(L, i)[0]);
        const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
        assert.ok(Math.abs(mean - L.pipsX) < 1e-6, label + " mat row " + r + " centred");
        for (let j = 1; j < xs.length; j++) {
          assert.ok(Math.abs(xs[j] - xs[j - 1] - L.slotW) < 1e-6, label + " mat row " + r + " gap");
        }
        if (r > 0) {
          const dy = matSlotCenter(L, idx[0])[1] - matSlotCenter(L, idx[0] - L.matCols)[1];
          assert.ok(Math.abs(dy - L.matRowPitch) < 1e-6, label + " mat row pitch");
        }
      }
    }
  }
});

test("layout auto-adjusts: wide screens use a side rail and portrait screens reclaim band space", () => {
  const wide = computeLayout({ W: 1280, H: 800, cols: 8, rows: 11, matCount: 3, topInset: 67, bottomInset: 99 });
  assert.equal(wide.mode, "rail");
  assert.ok(wide.R > 32, "wide rail grows the 8x11 grid (R=" + wide.R + ")");
  assert.ok(wide.meadow.h >= 560, "wide board uses most of the safe height");

  const landscape = computeLayout({ W: 844, H: 390, cols: 8, rows: 11, matCount: 3, topInset: 67, bottomInset: 70, lanes: 2 });
  assert.equal(landscape.mode, "rail");
  assert.ok(landscape.R >= 13, "landscape phone gets a usable 8x11 grid (R=" + landscape.R + ")");
  assert.ok(landscape.river.w >= 324, "rail is wide enough for twin river lanes");
  assert.ok(landscape.matW >= 60, "landscape mats stay tappable");

  const phone = computeLayout({ W: 390, H: 844, cols: 8, rows: 11, matCount: 3, topInset: 130, bottomInset: 129 });
  assert.equal(phone.mode, "stack");
  assert.ok(phone.R > 20, "portrait phone grid grows when bands contract (R=" + phone.R + ")");
  assert.equal(phone.river.h, 56, "portrait river contracts to its floor first");
  assert.ok(phone.matW >= 105, "portrait mats keep their width-bound size");

  const small = computeLayout({ W: 800, H: 560, cols: 8, rows: 11, matCount: 3, topInset: 102, bottomInset: 99 });
  assert.equal(small.mode, "rail");
  assert.ok(small.R > 18, "short laptop window gets a rail and a bigger grid (R=" + small.R + ")");
});

test("layout scales monotonically: a bigger screen gives a bigger grid", () => {
  const a = computeLayout({ W: 390, H: 844, cols: 6, rows: 7, matCount: 4, topInset: 90, bottomInset: 70 });
  const b = computeLayout({ W: 820, H: 1180, cols: 6, rows: 7, matCount: 4, topInset: 66, bottomInset: 64 });
  assert.ok(b.R > a.R);
  assert.ok(b.matW >= a.matW);
});

test("matSlotCenter lays out centred rows in stack and centred grids in rail mode", () => {
  for (let n = 1; n <= 6; n++) {
    const stack = computeLayout({ W: 390, H: 844, cols: 6, rows: 7, matCount: n, topInset: 130, bottomInset: 129 });
    assert.equal(stack.mode, "stack");
    assert.equal(stack.nMats, n);
    const first = matSlotCenter(stack, 0)[0];
    const last = matSlotCenter(stack, n - 1)[0];
    assert.ok(Math.abs((first + last) / 2 - 390 / 2) < 1e-6, "stack mats centred for n=" + n);
    if (n > 1) {
      const step = matSlotCenter(stack, 1)[0] - first;
      assert.ok(step > 0);
      for (let i = 1; i < n; i++) {
        const d = matSlotCenter(stack, i)[0] - matSlotCenter(stack, i - 1)[0];
        assert.ok(Math.abs(d - step) < 1e-6);
      }
    }
    for (let i = 0; i < n; i++) {
      const [cx, cy] = matSlotCenter(stack, i);
      assert.ok(cx - stack.matW / 2 >= 0 && cx + stack.matW / 2 <= 390, "stack mat fits for n=" + n);
      assert.ok(cy === stack.matY);
    }

    const rail = computeLayout({ W: 1000, H: 760, cols: 6, rows: 7, matCount: n, topInset: 67, bottomInset: 99 });
    assert.equal(rail.mode, "rail");
    assert.equal(rail.nMats, n);
    for (let i = 0; i < n; i++) {
      const [cx, cy] = matSlotCenter(rail, i);
      assert.ok(cx - rail.matW / 2 >= 0 && cx + rail.matW / 2 <= 1000, "rail mat fits for n=" + n + " slot " + i);
      assert.ok(cy >= rail.matBand.y && cy <= rail.matBand.y + rail.matBand.h, "rail mat inside band");
      const row = Math.floor(i / rail.matCols), col = i % rail.matCols;
      const count = Math.min(rail.matCols, n - row * rail.matCols);
      assert.ok(Math.abs(cx - (rail.gridCenterX + (col - (count - 1) / 2) * rail.slotW)) < 1e-6, "rail slot x");
      assert.ok(Math.abs(cy - (rail.matY + row * rail.matRowPitch)) < 1e-6, "rail slot y");
    }
  }
});

test("hex directions match the six pointy-top angles and clamp works", () => {
  assert.equal(DIR_ANGLE.length, 6);
  const expect = [0, -Math.PI / 3, -2 * Math.PI / 3, -Math.PI, -4 * Math.PI / 3, -5 * Math.PI / 3];
  DIR_ANGLE.forEach((a, i) => assert.ok(Math.abs(a - expect[i]) < 1e-12));

  // Parity-aware neighbour deltas: the same pixel direction uses different
  // (q,r) offset steps on even and odd rows.
  const evenRow = [[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]];
  const oddRow = [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]];
  const L = computeLayout({ W: 900, H: 700, cols: 6, rows: 7, matCount: 4, topInset: 60, bottomInset: 60 });
  for (const [q, r, deltas] of [[2, 2, evenRow], [2, 3, oddRow]]) {
    const [x, y] = hexToPixel(L, q, r);
    deltas.forEach((d, i) => {
      const [nx, ny] = hexToPixel(L, q + d[0], r + d[1]);
      const dist = Math.hypot(nx - x, ny - y);
      assert.ok(Math.abs(dist - SQ3 * L.R) < 1e-9, "neighbour distance row " + r + " dir " + i);
      const ang = Math.atan2(ny - y, nx - x);
      const diff = Math.atan2(Math.sin(ang - DIR_ANGLE[i]), Math.cos(ang - DIR_ANGLE[i]));
      assert.ok(Math.abs(diff) < 1e-9, "neighbour angle row " + r + " dir " + i);
    });
  }

  // The legacy engine DIRS list (frozen for board parity) does not always
  // match DIR_ANGLE: in offset coords the same step lands at a different
  // pixel angle depending on row parity, and two diagonal steps (dir 1 on
  // even rows, dir 4 on odd rows) span 3R. The scene derives angles from
  // actual cell pixels, so these steps are drawn along their real direction.
  const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const expectByRow = {
    2: { ang: [0, -Math.PI / 6, -Math.PI / 3, Math.PI, 2 * Math.PI / 3, Math.PI / 3], dist: [SQ3, 3, SQ3, SQ3, SQ3, SQ3] },
    3: { ang: [0, -Math.PI / 3, -2 * Math.PI / 3, Math.PI, 5 * Math.PI / 6, 2 * Math.PI / 3], dist: [SQ3, SQ3, SQ3, SQ3, 3, SQ3] },
  };
  for (const [q, r] of [[2, 2], [2, 3]]) {
    const [x, y] = hexToPixel(L, q, r);
    const exp = expectByRow[r];
    DIRS.forEach((d, i) => {
      const [nx, ny] = hexToPixel(L, q + d[0], r + d[1]);
      const dist = Math.hypot(nx - x, ny - y) / L.R;
      const ang = Math.atan2(ny - y, nx - x);
      assert.ok(Math.abs(dist - exp.dist[i]) < 1e-9, "DIRS distance row " + r + " dir " + i);
      const diff = Math.atan2(Math.sin(ang - exp.ang[i]), Math.cos(ang - exp.ang[i]));
      assert.ok(Math.abs(diff) < 1e-9, "DIRS angle row " + r + " dir " + i);
    });
  }

  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-2, 0, 3), 0);
  assert.equal(clamp(2, 0, 3), 2);
});
