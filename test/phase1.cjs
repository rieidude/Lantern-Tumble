// Phase 1 browser tests: real GameScene, input, hit-testing, previews and HUD.
// Requires Playwright (e.g. NODE_PATH=/tmp/pwrun/node_modules) and a static
// server for the repo root on http://localhost:8123:
//   python3 -m http.server 8123 --directory . &
//   NODE_PATH=/tmp/pwrun/node_modules node test/phase1.cjs
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.env.GAME_URL || process.env.V2_URL || "http://localhost:8123/";
const SHOTS = process.env.V2_SHOTS || "/tmp/v2-phase1";
const SAVE_KEY = "lanternTumble.save.v1";
fs.mkdirSync(SHOTS, { recursive: true });

const checks = [];
let groupName = "";
function group(name) { groupName = name; console.log("\n== " + name + " =="); }
function check(name, cond, extra) {
  const ok = !!cond;
  checks.push({ group: groupName, name, ok, extra: extra == null ? "" : String(extra) });
  console.log((ok ? "  ok   " : "  FAIL ") + name + (!ok && extra != null ? "  [" + extra + "]" : ""));
}

function makeSave(over = {}) {
  const base = {
    version: 1, unlocked: 100, stars: {}, bamboo: 120, coins: 0,
    helpers: { spare: 3, whistle: 3, hint: 3 },
    ownedShapes: ["round"], ownedPatterns: ["plain"], ownedPandas: ["classic"],
    shape: "round", pattern: "plain", panda: "classic",
    settings: { music: true, sound: true, vibrate: true, confirm: false, largeSym: false, reduced: true, customPanda: false },
    streak: 0, lastNightly: "",
    seenTips: { trio: true, rocks: true, sleepy: true, gates: true, misty: true, twin: true },
    current: { mode: "journey", level: 1, moves: [] },
    endlessBest: 0, savedAt: 1,
  };
  return { ...base, ...over, settings: { ...base.settings, ...(over.settings || {}) } };
}

async function openGame(browser, opts = {}) {
  const { viewport = { width: 1000, height: 720 }, dpr = 1, mobile = false, save = null, level = 1 } = opts;
  const context = await browser.newContext({
    viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch: mobile,
  });
  if (save) {
    await context.addInitScript(({ key, data }) => {
      try { localStorage.setItem(key, JSON.stringify(data)); } catch (e) {}
    }, { key: SAVE_KEY, data: save });
  }
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto(BASE + "?level=" + level, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__app && window.__app.ready && window.__app.loaded && window.__scene && window.__scene.ready &&
      window.__session && window.__session.state && !window.__session.loading,
    null, { timeout: 60000 }
  );
  return { context, page, errors };
}

async function headPixel(page, id) {
  return page.evaluate((tid) => {
    const s = window.__session;
    const t = s.state.troupes.find(x => x.id === tid);
    const L = window.__scene.layout;
    const rect = document.querySelector("#stage canvas").getBoundingClientRect();
    return {
      x: rect.left + L.originX + (t.head[0] + ((t.head[1] & 1) ? 0.5 : 0)) * L.hexW,
      y: rect.top + L.originY + t.head[1] * 1.5 * L.R,
    };
  }, id);
}

async function clickHead(page, id) {
  const p = await headPixel(page, id);
  await page.mouse.click(p.x, p.y);
}

async function emptyCellPixel(page) {
  return page.evaluate(() => {
    const s = window.__session.state;
    const sc = window.__scene;
    const L = sc.layout;
    const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
    const occ = new Set();
    for (const t of s.troupes) for (let i = 0; i < t.size; i++) {
      const d = DIRS[t.dir] || DIRS[0];
      occ.add((t.head[0] - d[0] * i) + "," + (t.head[1] - d[1] * i));
    }
    for (const r of s.rocks) occ.add(r[0] + "," + r[1]);
    for (const g of s.gates) occ.add(g.q + "," + g.r);
    const rect = document.querySelector("#stage canvas").getBoundingClientRect();
    const canvas = document.querySelector("#stage canvas");
    for (let r = 0; r < s.rows; r++) for (let q = 0; q < s.cols; q++) {
      if (occ.has(q + "," + r)) continue;
      const x = rect.left + L.originX + (q + ((r & 1) ? 0.5 : 0)) * L.hexW;
      const y = rect.top + L.originY + r * 1.5 * L.R;
      if (document.elementFromPoint(x, y) === canvas) return { x, y, q, r };
    }
    return null;
  });
}

async function info(page) {
  return page.evaluate(() => {
    const s = window.__session;
    const st = s.state;
    const sc = window.__scene;
    return {
      level: s.level, moves: s.moves, status: st.status, animBusy: s.animBusy, loading: s.loading,
      left: st.rivers.reduce((a, l) => a + l.length, 0),
      freeMats: st.mats.filter(m => m.troupeId == null).length,
      carried: st.mats.reduce((a, m) => a + (m.carried || 0), 0),
      undo: s.undoStack.length, history: s.history.slice(),
      hovered: s.hovered, focusId: s.focusId, pendingConfirm: s.pendingConfirm,
      previewId: s.previewId(), previewActive: sc.previewActive,
      solution: s.solution ? s.solution.slice() : null,
      troupes: st.troupes.length, cols: st.cols, rows: st.rows,
      viewTroupes: sc.views.troupes.size, viewMats: sc.views.mats.length,
      url: location.search,
      hud: {
        level: document.getElementById("levelLabel").textContent,
        place: document.getElementById("placeLabel").textContent,
        left: document.getElementById("hudLeft").textContent,
        mats: document.getElementById("hudMats").textContent,
        moves: document.getElementById("hudMoves").textContent,
        undoDisabled: document.getElementById("btnUndo").disabled,
        restartDisabled: document.getElementById("btnRestart").disabled,
      },
      winHidden: document.getElementById("winDlg").hidden,
      winText: document.getElementById("winText").textContent,
      winStars: document.getElementById("winStars").textContent,
      winNextText: document.getElementById("winNext").textContent,
      stuckHidden: document.getElementById("stuckDlg").hidden,
      loadingHidden: document.getElementById("loading").hidden,
      dockHint: document.getElementById("dockHint").textContent,
      toast: document.getElementById("toast").textContent,
      toastShown: document.getElementById("toast").classList.contains("show"),
      activeTag: document.activeElement ? document.activeElement.tagName : "",
    };
  });
}

async function snapshot(page) {
  return page.evaluate(() => JSON.stringify(window.__session.state));
}

async function waitIdle(page, timeout = 30000) {
  await page.waitForFunction(() => window.__session && !window.__session.animBusy && !window.__session.loading, null, { timeout });
}

async function waitLevel(page, n) {
  await page.waitForFunction((lv) => {
    const s = window.__session, sc = window.__scene, app = window.__app;
    return app && app.loaded && app.level === lv && s && s.level === lv && !s.loading && sc && sc.ready &&
      sc.views.troupes.size === s.state.troupes.length &&
      document.getElementById("levelLabel").textContent === "Level " + lv;
  }, n, { timeout: 60000 });
}

/* ============================ scenarios ============================ */

async function scenarioA(browser) {
  group("A. desktop DPR2 render, hover preview, resize, stuck dialog");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 1100, height: 760 }, dpr: 2, save: makeSave({ settings: { reduced: true } }), level: 1,
  });
  const base = await info(page);
  const probe = await page.evaluate(() => {
    const sc = window.__scene, c = document.querySelector("#stage canvas");
    const L = sc.layout;
    const rect = c.getBoundingClientRect();
    return {
      phaser: window.__app.phaser, renderer: window.__app.renderer, worker: window.__app.worker, err: window.__app.error,
      cw: c.width, ch: c.height, cssW: rect.width, cssH: rect.height,
      W: sc.W, H: sc.H, dpr: sc.dpr, worldScale: sc.world.scaleX, R: L.R,
      layers: Object.keys(sc.layers).length,
      views: { troupes: sc.views.troupes.size, mats: sc.views.mats.length },
      textures: ["hex_tile", "shadow", "spark", "glow", "vignette", "mat_plain", "blanket", "rock", "gate_frame"]
        .every(k => sc.textures.exists(k)),
    };
  });
  check("A: boots clean: Phaser 4.3 webgl, worker, no app error",
    errors.length === 0 && probe.phaser === "4.3.0" && probe.renderer === "webgl" && probe.worker === true && probe.err === null,
    errors.join(" | ") + " " + probe.phaser + "/" + probe.renderer);
  check("A: canvas backing store is DPR2 (2200x1520) and CSS size 1100x760",
    probe.cw === 2200 && probe.ch === 1520 && probe.cssW === 1100 && probe.cssH === 760,
    JSON.stringify(probe));
  check("A: scene world scales by DPR and builds 11 layers + 4 troupes + 4 mats",
    probe.W === 1100 && probe.H === 760 && probe.dpr === 2 && probe.worldScale === 2 && probe.R > 7 &&
      probe.layers === 11 && probe.views.troupes === 4 && probe.views.mats === 4 && probe.textures === true,
    JSON.stringify(probe));
  check("A: initial HUD values",
    base.hud.level === "Level 1" && base.hud.place === "Bamboo Hollow" && base.hud.left === "10" &&
      base.hud.mats === "4" && base.hud.moves === "0" && base.hud.undoDisabled === true,
    JSON.stringify(base.hud));

  const hoverId = base.solution[0];
  const hp = await headPixel(page, hoverId);
  await page.mouse.move(hp.x, hp.y);
  await page.waitForFunction((id) => window.__session.hovered === id && window.__scene.previewActive === true, hoverId, { timeout: 10000 });
  let s = await info(page);
  check("A: mouse hover highlights the troupe and draws its preview",
    s.hovered === hoverId && s.previewId === hoverId && s.previewActive === true,
    JSON.stringify({ hovered: s.hovered, pv: s.previewActive, id: hoverId }));
  const hoverShot = await page.screenshot({ path: SHOTS + "/01-desktop-dpr2-hover.png" });
  check("A: DPR2 hover screenshot non-trivial", hoverShot.length > 40000, hoverShot.length);

  const emp = await emptyCellPixel(page);
  await page.mouse.move(emp.x, emp.y);
  await page.waitForFunction(() => window.__session.hovered === null && window.__scene.previewActive === false, null, { timeout: 10000 });
  s = await info(page);
  check("A: moving to an empty hex clears hover + preview", s.hovered === null && s.previewActive === false, JSON.stringify({ h: s.hovered, pv: s.previewActive }));

  await page.setViewportSize({ width: 900, height: 680 });
  await page.waitForFunction(() => {
    const c = document.querySelector("#stage canvas");
    const sc = window.__scene;
    return c && c.width === 1800 && c.height === 1360 && sc.W === 900 && sc.H === 680 &&
      sc.dpr === 2 && sc.layout && Math.abs(sc.layout.W - 900) < 0.01 && !window.__session.animBusy;
  }, null, { timeout: 25000 });
  const resized = await page.evaluate(() => {
    const sc = window.__scene, L = sc.layout;
    const c = document.querySelector("#stage canvas");
    const rect = c.getBoundingClientRect();
    return {
      cw: c.width, ch: c.height, cssW: rect.width, cssH: rect.height,
      W: sc.W, H: sc.H, dpr: sc.dpr, worldScale: sc.world.scaleX, R: L.R,
      troupes: sc.views.troupes.size, mats: sc.views.mats.length,
      hudH: document.getElementById("hud").getBoundingClientRect().height,
      dockH: document.getElementById("dock").getBoundingClientRect().height,
    };
  });
  check("A: resize to 900x680 rebuilds canvas, scene and layout at DPR2",
    resized.cw === 1800 && resized.ch === 1360 && resized.cssW === 900 && resized.cssH === 680 &&
      resized.W === 900 && resized.H === 680 && resized.dpr === 2 && resized.worldScale === 2 &&
      resized.R > 7 && resized.R < probe.R && resized.troupes === 4 && resized.mats === 4 &&
      resized.hudH > 0 && resized.dockH > 0,
    JSON.stringify(resized));
  await page.screenshot({ path: SHOTS + "/01-desktop-dpr2-resized.png" });

  await page.evaluate(() => window.__session.emit("stuck"));
  await page.waitForFunction(() => !document.getElementById("stuckDlg").hidden, null, { timeout: 5000 });
  s = await info(page);
  check("A: stuck event opens the stuck dialog", s.stuckHidden === false, s.stuckHidden);
  await page.click("#stuckUndo");
  await page.waitForFunction(() => document.getElementById("stuckDlg").hidden, null, { timeout: 5000 });
  check("A: stuck dialog undo/restart button closes it", (await info(page)).stuckHidden === true);
  check("A: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioB(browser) {
  group("B. mouse + keyboard play, undo/restart, busy gate, win -> next level");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 1000, height: 720 }, dpr: 1, save: makeSave({ settings: { reduced: true }, coins: 100 }), level: 1,
  });
  const start = await info(page);
  const startJson = await snapshot(page);
  const sol = start.solution;
  check("B: level 1 initial state + HUD",
    start.level === 1 && start.moves === 0 && start.left === 10 && start.troupes === 4 && start.freeMats === 4 &&
      start.undo === 0 && start.status === "playing" && start.url === "?level=1" &&
      start.hud.level === "Level 1" && start.hud.place === "Bamboo Hollow" && start.hud.left === "10" &&
      start.hud.mats === "4" && start.hud.moves === "0" && start.hud.undoDisabled === true && start.hud.restartDisabled === false,
    JSON.stringify(start.hud));
  check("B: level 1 solution is [1,3,2,4]", Array.isArray(sol) && sol.join(",") === "1,3,2,4", JSON.stringify(sol));

  // hover preview with real mouse
  const hp = await headPixel(page, sol[0]);
  await page.mouse.move(hp.x, hp.y);
  await page.waitForFunction((id) => window.__session.hovered === id && window.__scene.previewActive === true, sol[0], { timeout: 8000 });
  let s = await info(page);
  check("B: hovering a troupe shows its preview", s.hovered === sol[0] && s.previewId === sol[0] && s.previewActive === true, JSON.stringify({ h: s.hovered, pv: s.previewActive }));
  await page.screenshot({ path: SHOTS + "/02-flow-hover.png" });
  const emp = await emptyCellPixel(page);
  await page.mouse.move(emp.x, emp.y);
  await page.waitForFunction(() => window.__session.hovered === null && window.__scene.previewActive === false, null, { timeout: 8000 });
  check("B: moving to an empty hex clears the preview", (await info(page)).previewActive === false);

  // first move by real mouse click
  await clickHead(page, sol[0]);
  await waitIdle(page);
  s = await info(page);
  const key1 = await snapshot(page);
  check("B: mouse click moves the first troupe and updates the HUD",
    s.moves === 1 && s.undo === 1 && s.history.join(",") === String(sol[0]) && s.left === 8 &&
      s.hud.moves === "1" && s.hud.left === "8" && s.hud.undoDisabled === false && s.animBusy === false,
    JSON.stringify({ moves: s.moves, left: s.left, hud: s.hud, hist: s.history }));

  // undo button
  await page.click("#btnUndo");
  await page.waitForFunction(() => window.__session.moves === 0 && !window.__session.animBusy, null, { timeout: 8000 });
  s = await info(page);
  check("B: Undo button restores the start position",
    (await snapshot(page)) === startJson && s.undo === 0 && s.moves === 0 &&
      s.hud.moves === "0" && s.hud.left === "10" && s.hud.undoDisabled === true,
    JSON.stringify(s.hud));

  // restart button at 0 moves is a safe no-op
  await page.click("#btnRestart");
  await page.waitForTimeout(100);
  check("B: Restart at the start keeps the level ready",
    (await snapshot(page)) === startJson && (await info(page)).animBusy === false);

  // deterministic busy gate: a second tryMove in the same tick is rejected
  const gate = await page.evaluate((ids) => {
    const s = window.__session;
    const r1 = s.tryMove(ids[0]);
    const r2 = s.tryMove(ids[1]);
    const r3 = s.tryMove(ids[0]);
    return { r1, r2, r3, busy: s.animBusy, moves: s.moves };
  }, [sol[0], sol[1]]);
  check("B: input is gated while animating",
    gate.r1.ok === true && gate.r2.ok === false && gate.r2.reason === "busy" &&
      gate.r3.ok === false && gate.r3.reason === "busy" && gate.busy === true && gate.moves === 1,
    JSON.stringify(gate));
  await waitIdle(page);
  s = await info(page);
  check("B: only the first gated move landed",
    s.moves === 1 && s.history.join(",") === String(sol[0]) && s.left === 8,
    JSON.stringify({ moves: s.moves, hist: s.history, left: s.left }));

  // second move via API, then undo with the U key (compare to state after move 1)
  await page.evaluate((id) => window.__session.tryMove(id), sol[1]);
  await waitIdle(page);
  s = await info(page);
  check("B: solution step 2 advances the board",
    s.moves === 2 && s.history.join(",") === sol.slice(0, 2).join(",") && s.undo === 2,
    JSON.stringify({ moves: s.moves, hist: s.history }));
  await page.keyboard.press("u");
  await page.waitForFunction(() => window.__session.moves === 1 && !window.__session.animBusy, null, { timeout: 8000 });
  s = await info(page);
  check("B: U key undoes one move (back to the state after move 1)",
    (await snapshot(page)) === key1 && s.moves === 1 && s.hud.moves === "1" && s.previewActive === false,
    JSON.stringify({ moves: s.moves, keyOk: (await snapshot(page)) === key1 }));

  // Ctrl+Z: play step 2 again by mouse then undo with Ctrl+Z
  await clickHead(page, sol[1]);
  await waitIdle(page);
  s = await info(page);
  check("B: mouse click plays solution step 2", s.moves === 2 && s.history.join(",") === sol.slice(0, 2).join(","), JSON.stringify(s.history));
  await page.keyboard.press("Control+z");
  await page.waitForFunction(() => window.__session.moves === 1 && !window.__session.animBusy, null, { timeout: 8000 });
  check("B: Ctrl+Z undoes the move", (await snapshot(page)) === key1 && (await info(page)).moves === 1);

  // R key restarts: an uncleared level after a move asks for the 25-coin charge first
  await page.keyboard.press("r");
  await page.waitForFunction(() => !document.getElementById("restartDlg").hidden, null, { timeout: 8000 });
  await page.click("#restartYes");
  await page.waitForFunction(() => window.__session.moves === 0 && !window.__session.animBusy && !window.__session.loading, null, { timeout: 15000 });
  s = await info(page);
  check("B: R key restarts the level",
    (await snapshot(page)) === startJson && s.moves === 0 && s.hud.moves === "0" && s.hud.left === "10" && s.hud.undoDisabled === true,
    JSON.stringify(s.hud));

  // keyboard focus cycling + Enter / Space / Escape
  await page.mouse.click(emp.x, emp.y);
  const awakeIds = await page.evaluate(() => window.__session.state.troupes.filter(t => !t.sleepy).map(t => t.id).sort((a, b) => a - b));
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((id) => window.__session.focusId === id && window.__scene.previewActive === true, awakeIds[0], { timeout: 8000 });
  s = await info(page);
  check("B: ArrowRight focuses the first awake troupe and shows its preview",
    s.focusId === awakeIds[0] && s.hovered === null && s.previewActive === true && s.previewId === awakeIds[0],
    JSON.stringify({ focus: s.focusId, pv: s.previewActive }));
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((id) => window.__session.focusId === id, awakeIds[1], { timeout: 8000 });
  check("B: ArrowRight cycles focus", (await info(page)).focusId === awakeIds[1]);
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction((id) => window.__session.focusId === id, awakeIds[0], { timeout: 8000 });
  check("B: ArrowLeft cycles focus back", (await info(page)).focusId === awakeIds[0]);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__session.focusId === null && window.__scene.previewActive === false, null, { timeout: 8000 });
  check("B: Escape clears the keyboard preview", (await info(page)).focusId === null && (await info(page)).previewActive === false);

  // focus the solution's first troupe then send with Enter
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((id) => window.__session.focusId === id, awakeIds[0], { timeout: 8000 });
  if (awakeIds[0] !== sol[0]) {
    const presses = awakeIds.indexOf(sol[0]);
    for (let i = 0; i < presses; i++) await page.keyboard.press("ArrowRight");
    await page.waitForFunction((id) => window.__session.focusId === id, sol[0], { timeout: 8000 });
  }
  await page.keyboard.press("Enter");
  await waitIdle(page);
  s = await info(page);
  check("B: Enter sends the focused troupe",
    s.moves === 1 && s.history.join(",") === String(sol[0]) && (await snapshot(page)) === key1,
    JSON.stringify({ moves: s.moves, hist: s.history }));
  await page.keyboard.press("u");
  await page.waitForFunction(() => window.__session.moves === 0 && !window.__session.animBusy, null, { timeout: 8000 });
  check("B: undo clears focus + preview", (await snapshot(page)) === startJson && (await info(page)).previewActive === false);

  // Space sends the focused troupe too
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction((id) => window.__session.focusId === id, awakeIds[0], { timeout: 8000 });
  if (awakeIds[0] !== sol[0]) {
    const presses = awakeIds.indexOf(sol[0]);
    for (let i = 0; i < presses; i++) await page.keyboard.press("ArrowRight");
    await page.waitForFunction((id) => window.__session.focusId === id, sol[0], { timeout: 8000 });
  }
  await page.keyboard.press(" ");
  await waitIdle(page);
  check("B: Space sends the focused troupe", (await info(page)).moves === 1 && (await snapshot(page)) === key1);
  await page.keyboard.press("r");
  await page.waitForFunction(() => !document.getElementById("restartDlg").hidden, null, { timeout: 8000 });
  await page.click("#restartYes");
  await page.waitForFunction(() => window.__session.moves === 0 && !window.__session.animBusy && !window.__session.loading, null, { timeout: 15000 });

  // play the whole level with real mouse clicks
  for (const id of sol) {
    await clickHead(page, id);
    await waitIdle(page);
  }
  await page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 10000 });
  s = await info(page);
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), SAVE_KEY);
  check("B: full solution wins the level",
    s.status === "win" && s.moves === 4 && s.left === 0 && s.history.join(",") === sol.join(",") &&
      s.hud.moves === "4" && s.hud.left === "0" && s.winHidden === false,
    JSON.stringify({ status: s.status, moves: s.moves, left: s.left, hist: s.history }));
  check("B: win dialog states moves, stars and next button",
    /Level 1 cleared in 4 moves/.test(s.winText) && s.winStars === "\u2605\u2605\u2605" && s.winNextText === "Next level",
    JSON.stringify({ text: s.winText, stars: s.winStars, next: s.winNextText }));
  check("B: save records stars, unlock, bamboo reward and next journey position",
    !!saved && saved.stars["1"] === 3 && saved.unlocked >= 2 && saved.current && saved.current.mode === "journey" &&
      saved.current.level === 2 && Array.isArray(saved.current.moves) && saved.current.moves.length === 0 &&
      saved.bamboo === 145,
    JSON.stringify(saved && { stars: saved.stars, unlocked: saved.unlocked, current: saved.current, bamboo: saved.bamboo }));
  const winShot = await page.screenshot({ path: SHOTS + "/03-flow-win.png" });
  check("B: win screenshot non-trivial", winShot.length > 20000, winShot.length);

  // next level
  await page.click("#winNext");
  await waitLevel(page, 2);
  s = await info(page);
  const saved2 = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), SAVE_KEY);
  check("B: Next level loads level 2 cleanly",
    s.level === 2 && s.moves === 0 && s.status === "playing" && s.troupes === 6 && s.left === 16 &&
      s.cols === 5 && s.rows === 5 && s.viewTroupes === 6 && s.viewMats === 4 && s.undo === 0 &&
      s.winHidden === true && s.loadingHidden === true && s.url === "?level=2" &&
      s.hud.level === "Level 2" && s.hud.place === "Bamboo Hollow" && s.hud.left === "16" &&
      s.hud.mats === "4" && s.hud.moves === "0",
    JSON.stringify({ level: s.level, hist: s.history, left: s.left, troupes: s.troupes, hud: s.hud, url: s.url }));
  check("B: save current level follows Next level", !!saved2 && saved2.current && saved2.current.level === 2, JSON.stringify(saved2 && saved2.current));
  await page.screenshot({ path: SHOTS + "/04-flow-level2.png" });
  check("B: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioC(browser) {
  group("C. full-speed (unreduced) move choreography");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 800, height: 560 }, dpr: 1, save: makeSave({ settings: { reduced: false } }), level: 1,
  });
  const start = await info(page);
  const sol = start.solution;
  const p = await headPixel(page, sol[0]);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
  const during = await page.evaluate(() => ({
    busy: window.__session.animBusy, moves: window.__session.moves,
    tweens: window.__scene.tweens.getTweens().length, token: window.__scene.moveToken,
  }));
  check("C: click starts a live animation and gates input",
    during.busy === true && during.moves === 1 && during.tweens > 0,
    JSON.stringify(during));
  const midShot = await page.screenshot({ path: SHOTS + "/05-fullspeed-mid.png" });
  check("C: mid-move screenshot non-trivial", midShot.length > 15000, midShot.length);
  await waitIdle(page, 60000);
  const s = await info(page);
  check("C: unreduced choreography finishes and settles the board",
    s.moves === 1 && s.history.join(",") === String(sol[0]) && s.left === 8 && s.status === "playing" &&
      s.undo === 1 && s.animBusy === false && s.hud.moves === "1" && s.hud.left === "8" && s.previewActive === false,
    JSON.stringify({ moves: s.moves, left: s.left, hist: s.history, hud: s.hud, pv: s.previewActive }));
  await page.screenshot({ path: SHOTS + "/05-fullspeed-done.png" });
  check("C: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioD(browser) {
  group("D. mobile touch layout, tap move, remembered press on drift");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 390, height: 844 }, dpr: 2, mobile: true,
    save: makeSave({ settings: { reduced: true } }), level: 1,
  });
  const base = await info(page);
  const probe = await page.evaluate(() => {
    const sc = window.__scene, s = window.__session.state, L = sc.layout;
    const c = document.querySelector("#stage canvas");
    const rect = c.getBoundingClientRect();
    return {
      cw: c.width, ch: c.height, cssW: rect.width, cssH: rect.height,
      W: sc.W, H: sc.H, dpr: sc.dpr, R: L.R,
      topInset: sc.topInset, bottomInset: sc.bottomInset,
      riverY: L.river.y, riverH: L.river.h, meadowTop: L.meadowTop, meadowBottom: L.meadowBottom,
      matBandY: L.matBand.y, matBandH: L.matBand.h,
      pandaTop: L.matY + L.pandaLocalY - L.matPandaPx * 0.5,
      matY: L.matY, matH: L.matH, progressY: L.progressY,
      hudH: document.getElementById("hud").getBoundingClientRect().height,
      dockH: document.getElementById("dock").getBoundingClientRect().height,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      overflowY: document.documentElement.scrollHeight > window.innerHeight + 1,
    };
  });
  check("D: mobile DPR2 canvas is 780x1688 with scene 390x844",
    probe.cw === 780 && probe.ch === 1688 && probe.cssW === 390 && probe.cssH === 844 &&
      probe.W === 390 && probe.H === 844 && probe.dpr === 2 && probe.R > 7,
    JSON.stringify(probe));
  check("D: layout fits river, meadow and mats inside HUD/dock insets",
    probe.riverY >= probe.topInset - 0.01 && probe.riverY + probe.riverH <= 844 &&
      probe.meadowTop > probe.riverY + probe.riverH && probe.meadowTop >= probe.topInset &&
      probe.meadowBottom <= probe.matBandY + 0.01 &&
      probe.matBandY >= 0 && probe.matBandY + probe.matBandH <= 844 - probe.bottomInset + 1 &&
      probe.pandaTop >= probe.matBandY - 1 &&
      probe.progressY > probe.matY + probe.matH / 2 && probe.progressY < 844 &&
      probe.hudH > 0 && probe.dockH > 0 && !probe.overflowX && !probe.overflowY,
    JSON.stringify(probe));

  const sol = base.solution;
  const hp = await headPixel(page, sol[0]);
  await page.touchscreen.tap(hp.x, hp.y);
  await waitIdle(page);
  let s = await info(page);
  check("D: single touch tap moves the troupe",
    s.moves === 1 && s.history.join(",") === String(sol[0]) && s.left === 8 && s.hud.moves === "1" && s.hud.left === "8",
    JSON.stringify({ moves: s.moves, hist: s.history, left: s.left }));
  const tapShot = await page.screenshot({ path: SHOTS + "/06-mobile-after-tap.png" });
  check("D: mobile screenshot non-trivial", tapShot.length > 25000, tapShot.length);

  // synthetic touch drag: press on head, drift 90px away, release far away -> still sends pressed troupe
  await page.evaluate(() => window.__session.restart());
  await page.waitForFunction(() => window.__session.moves === 0 && !window.__session.animBusy, null, { timeout: 8000 });
  const drag = await page.evaluate((tid) => {
    const s = window.__session;
    const t = s.state.troupes.find(x => x.id === tid);
    const L = window.__scene.layout;
    const rect = document.querySelector("#stage canvas").getBoundingClientRect();
    const x = rect.left + L.originX + (t.head[0] + ((t.head[1] & 1) ? 0.5 : 0)) * L.hexW;
    const y = rect.top + L.originY + t.head[1] * 1.5 * L.R;
    const canvas = document.querySelector("#stage canvas");
    const mk = (type, cx, cy, buttons) => new PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 42, pointerType: "touch", isPrimary: true,
      button: 0, buttons, clientX: cx, clientY: cy,
    });
    canvas.dispatchEvent(mk("pointerdown", x, y, 1));
    const pressed = !!window.__scene.press && window.__scene.press.tid === tid;
    canvas.dispatchEvent(mk("pointermove", x + 90, y + 50, 1));
    const stillPressed = !!window.__scene.press && window.__scene.press.tid === tid;
    canvas.dispatchEvent(mk("pointerup", x + 90, y + 50, 0));
    return { pressed, stillPressed, moves: s.moves, busy: s.animBusy };
  }, sol[0]);
  check("D: touch press is remembered while the finger drifts",
    drag.pressed === true && drag.stillPressed === true && drag.moves === 1 && drag.busy === true,
    JSON.stringify(drag));
  await waitIdle(page);
  s = await info(page);
  check("D: release after drift sends the pressed troupe",
    s.moves === 1 && s.history.join(",") === String(sol[0]) && s.left === 8,
    JSON.stringify({ moves: s.moves, hist: s.history, left: s.left }));

  // tapping empty grass does nothing
  const emp = await emptyCellPixel(page);
  await page.touchscreen.tap(emp.x, emp.y);
  await page.waitForTimeout(150);
  s = await info(page);
  check("D: tapping empty grass changes nothing", s.moves === 1 && s.animBusy === false && s.hovered === null, JSON.stringify({ moves: s.moves, h: s.hovered }));
  check("D: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioE(browser) {
  group("E. confirm mode: first click arms, second sends, Escape disarms");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 900, height: 640 }, dpr: 1,
    save: makeSave({ settings: { reduced: true, confirm: true } }), level: 1,
  });
  const sol = (await info(page)).solution;
  const id = sol[0];
  await clickHead(page, id);
  await page.waitForFunction((tid) => window.__session.pendingConfirm === tid, id, { timeout: 8000 });
  let s = await info(page);
  check("E: first click arms the troupe without moving",
    s.moves === 0 && s.pendingConfirm === id && s.animBusy === false && s.undo === 0,
    JSON.stringify({ moves: s.moves, pend: s.pendingConfirm, busy: s.animBusy }));
  check("E: armed state shows preview, hint and toast",
    s.previewActive === true && /again/i.test(s.dockHint) && s.toastShown && /again/i.test(s.toast),
    JSON.stringify({ hint: s.dockHint, toast: s.toast, pv: s.previewActive }));
  await page.screenshot({ path: SHOTS + "/07-confirm-armed.png" });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => window.__session.pendingConfirm === null, null, { timeout: 5000 });
  s = await info(page);
  check("E: Escape disarms confirm mode",
    s.pendingConfirm === null && s.moves === 0 && s.previewActive === false && !/again/i.test(s.dockHint),
    JSON.stringify({ pend: s.pendingConfirm, pv: s.previewActive, hint: s.dockHint }));
  await clickHead(page, id);
  await page.waitForFunction((tid) => window.__session.pendingConfirm === tid, id, { timeout: 8000 });
  await clickHead(page, id);
  await waitIdle(page);
  s = await info(page);
  check("E: second click sends the armed troupe",
    s.moves === 1 && s.history.join(",") === String(id) && s.left === 8 && s.pendingConfirm === null && !/again/i.test(s.dockHint),
    JSON.stringify({ moves: s.moves, hist: s.history, pend: s.pendingConfirm, hint: s.dockHint }));
  check("E: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioF(browser) {
  group("F. cosmetics: star lanterns, gold mats, bamboo panda, largeSym");
  const save = makeSave({
    ownedShapes: ["round", "star"], ownedPatterns: ["plain", "gold"], ownedPandas: ["classic", "bamboo"],
    shape: "star", pattern: "gold", panda: "bamboo",
    settings: { reduced: true, largeSym: true },
    current: { mode: "journey", level: 5, moves: [] },
  });
  const { context, page, errors } = await openGame(browser, { viewport: { width: 1000, height: 720 }, dpr: 1, save, level: 5 });
  const probe = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene;
    const colours = [...new Set(s.state.troupes.map(t => t.colour))];
    const front = (s.state.rivers.find(l => l.length) || [])[0];
    const keys = [["mat_gold", sc.textures.exists("mat_gold")]];
    for (const c of colours) keys.push(["panda_bamboo_" + c, sc.textures.exists("panda_bamboo_" + c)]);
    if (front && front.c !== "mist") {
      keys.push(["lantern_star_" + front.c + "_xl", sc.textures.exists("lantern_star_" + front.c + "_xl")]);
    }
    return {
      save: { shape: s.save.shape, pattern: s.save.pattern, panda: s.save.panda, largeSym: s.save.settings.largeSym },
      colours, front: front ? front.c : null, keys,
      level: s.level, troupes: s.state.troupes.length, mats: sc.views.mats.length,
      viewTroupes: sc.views.troupes.size,
    };
  });
  check("F: level 5 loads with selected cosmetics",
    errors.length === 0 && probe.level === 5 && probe.save.shape === "star" &&
      probe.save.pattern === "gold" && probe.save.panda === "bamboo" && probe.save.largeSym === true,
    JSON.stringify(probe.save) + " " + errors.join("|"));
  check("F: cosmetic textures baked for every colour on the board",
    probe.keys.length >= 2 && probe.keys.every(([, ok]) => ok),
    JSON.stringify(probe.keys));
  check("F: views match the board",
    probe.viewTroupes === probe.troupes && probe.mats === 4 && probe.troupes > 0,
    JSON.stringify({ vt: probe.viewTroupes, t: probe.troupes, m: probe.mats }));
  const shot = await page.screenshot({ path: SHOTS + "/08-cosmetics.png" });
  check("F: cosmetics screenshot non-trivial", shot.length > 20000, shot.length);
  check("F: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioG(browser) {
  group("G. level 31: rocks, gates, sleeping pandas, reject toast");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 960, height: 680 }, dpr: 1, save: makeSave({ settings: { reduced: true } }), level: 31,
  });
  const probe = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene, st = s.state;
    const sleepy = st.troupes.filter(t => t.sleepy).map(t => t.id);
    return {
      level: s.level, cols: st.cols, rows: st.rows, rocks: st.rocks.length, gates: st.gates.length,
      sleepy, troupes: st.troupes.length, left: st.rivers.reduce((a, l) => a + l.length, 0),
      viewRocks: sc.views.rocks.length, viewGates: sc.views.gates.length, viewTroupes: sc.views.troupes.size,
      solution: s.solution ? s.solution.slice() : null,
    };
  });
  check("G: level 31 board renders 11 troupes, 3 rocks, 1 gate, 2 sleepers, 40 lanterns",
    errors.length === 0 && probe.level === 31 && probe.troupes === 11 && probe.rocks === 3 &&
      probe.gates === 1 && probe.sleepy.length === 2 && probe.viewRocks === 3 && probe.viewGates === 1 &&
      probe.viewTroupes === 11 && probe.left === 40 && Array.isArray(probe.solution) && probe.solution.length > 0,
    JSON.stringify(probe));
  const sleepId = probe.sleepy[0];
  await clickHead(page, sleepId);
  await page.waitForFunction(() => window.__scene.lastReject && window.__scene.lastReject.reason === "sleepy", null, { timeout: 8000 });
  let s = await info(page);
  check("G: tapping a sleeping panda is rejected with a toast",
    s.moves === 0 && s.status === "playing" && s.toastShown && /asleep/i.test(s.toast) &&
      s.animBusy === false && s.hud.undoDisabled === true,
    JSON.stringify({ moves: s.moves, toast: s.toast, shown: s.toastShown }));
  const firstId = probe.solution[0];
  await clickHead(page, firstId);
  await waitIdle(page, 30000);
  s = await info(page);
  check("G: a legal move works on the rocky board",
    s.moves === 1 && s.history.join(",") === String(firstId),
    JSON.stringify({ moves: s.moves, hist: s.history }));
  const shot = await page.screenshot({ path: SHOTS + "/09-level31.png" });
  check("G: level 31 screenshot non-trivial", shot.length > 20000, shot.length);
  check("G: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioH(browser) {
  group("H. level 70: misty twin rivers, 3 mats, big board");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 960, height: 680 }, dpr: 1, save: makeSave({ settings: { reduced: true } }), level: 70,
  });
  const probe = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene, st = s.state;
    return {
      level: s.level, cols: st.cols, rows: st.rows, troupes: st.troupes.length,
      left: st.rivers.reduce((a, l) => a + l.length, 0), mats: st.mats.length,
      rivers: st.rivers.length, fronts: sc.riverFronts.length,
      viewTroupes: sc.views.troupes.size, viewMats: sc.views.mats.length,
      viewRocks: sc.views.rocks.length, viewGates: sc.views.gates.length,
      R: sc.layout.R,
      sleepers: st.troupes.filter(t => t.sleepy).length,
    };
  });
  check("H: level 70 board renders twin rivers + 3 mats at 8x11",
    errors.length === 0 && probe.level === 70 && probe.cols === 8 && probe.rows === 11 &&
      probe.troupes === 11 && probe.left === 44 && probe.mats === 3 && probe.rivers === 2 &&
      probe.fronts === 2 && probe.viewTroupes === 11 && probe.viewMats === 3 &&
      probe.viewRocks === 3 && probe.viewGates === 1 &&
      probe.R > 7 && probe.sleepers === 1,
    JSON.stringify(probe));
  const shot = await page.screenshot({ path: SHOTS + "/10-level70.png" });
  check("H: level 70 screenshot non-trivial", shot.length > 20000, shot.length);
  check("H: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  const scenarios = [scenarioA, scenarioB, scenarioC, scenarioD, scenarioE, scenarioF, scenarioG, scenarioH];
  try {
    for (const fn of scenarios) {
      try {
        await fn(browser);
      } catch (e) {
        check(fn.name + ": completed without throwing", false, String(e && e.message ? e.message.split("\n")[0] : e));
      }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  const pass = checks.filter(c => c.ok).length;
  const failed = checks.filter(c => !c.ok);
  console.log("\n" + pass + "/" + checks.length + " checks passed" + (failed.length ? " — FAILED:" : ""));
  for (const f of failed) console.log("  FAIL [" + f.group + "] " + f.name + (f.extra ? "  [" + f.extra + "]" : ""));
  process.exit(failed.length ? 1 : 0);
})().catch(err => { console.error(err); process.exit(1); });
