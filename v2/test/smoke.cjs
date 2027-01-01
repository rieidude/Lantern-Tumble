// Browser smoke test for the v2 game page (Phase 1 GameScene).
// Requires Playwright (e.g. NODE_PATH=/tmp/pwrun/node_modules) and a static
// server for the repo root on http://localhost:8123:
//   python3 -m http.server 8123 --directory . &
//   NODE_PATH=/tmp/pwrun/node_modules node v2/test/smoke.cjs
const { chromium } = require("playwright");

(async () => {
  const url = process.env.V2_URL || "http://localhost:8123/v2/?level=1";
  const shotPath = process.env.V2_SHOT || "/tmp/v2-phase1-smoke.png";
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  const checks = [];
  const check = (name, cond, extra) => checks.push({ name, ok: !!cond, extra: extra == null ? "" : String(extra) });

  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__app && window.__app.ready && window.__app.loaded && window.__scene && window.__scene.ready &&
      window.__session && window.__session.state && !window.__session.loading,
    null, { timeout: 60000 }
  );

  const probe = await page.evaluate(async () => {
    const eng = await import(location.origin + "/v2/src/engine/index.js");
    const app = window.__app, s = window.__session, st = s.state, sc = window.__scene;
    const c = document.querySelector("#stage canvas");
    const left = st.rivers.reduce((a, l) => a + l.length, 0);
    const caps = st.troupes.reduce((a, t) => a + (eng.CAP[t.size] || 0), 0);
    return {
      phaser: app.phaser, renderer: app.renderer, worker: app.worker, level: app.level, error: app.error,
      url: location.search,
      state: {
        troupes: st.troupes.length, left, caps, mats: st.mats.length, status: st.status,
        solution: s.solution ? s.solution.length : 0, cols: st.cols, rows: st.rows,
      },
      scene: {
        W: sc.W, H: sc.H, dpr: sc.dpr, R: sc.layout ? sc.layout.R : 0,
        troupes: sc.views.troupes.size, mats: sc.views.mats.length,
        gates: sc.views.gates.length, rocks: sc.views.rocks.length,
        layers: Object.keys(sc.layers).length,
        worldScale: sc.world ? sc.world.scaleX : 0,
        textures: ["hex_tile", "shadow", "spark", "glow", "vignette", "mat_plain", "blanket", "rock", "gate_frame"]
          .every(k => sc.textures.exists(k)),
      },
      canvas: c ? { w: c.width, h: c.height, cssW: c.getBoundingClientRect().width, cssH: c.getBoundingClientRect().height } : null,
      inner: { w: window.innerWidth, h: window.innerHeight },
      hud: {
        level: document.getElementById("levelLabel").textContent,
        place: document.getElementById("placeLabel").textContent,
        left: document.getElementById("hudLeft").textContent,
        mats: document.getElementById("hudMats").textContent,
        moves: document.getElementById("hudMoves").textContent,
      },
      loadingHidden: document.getElementById("loading").hidden,
    };
  });

  check("page boots with zero page/console errors", errors.length === 0, errors.join(" | "));
  check("boot has no error flag and URL is ?level=1", probe.error === null && probe.url === "?level=1", probe.error + " / " + probe.url);
  check("Phaser 4.3.0 is running", probe.phaser === "4.3.0", probe.phaser);
  check("WebGL renderer active", probe.renderer === "webgl", probe.renderer);
  check("module worker started", probe.worker === true);
  check("level 1 generated: 4 troupes, 10 lanterns, 4 mats, 5x5, 4-move solution",
    probe.state.troupes === 4 && probe.state.left === 10 && probe.state.caps === 10 && probe.state.mats === 4 &&
      probe.state.cols === 5 && probe.state.rows === 5 && probe.state.solution === 4 && probe.state.status === "playing",
    JSON.stringify(probe.state));
  check("scene exposes the live layout and views",
    probe.scene.W === 1100 && probe.scene.H === 760 && probe.scene.dpr === 1 && probe.scene.R > 7 &&
      probe.scene.troupes === 4 && probe.scene.mats === 4 && probe.scene.gates === 0 && probe.scene.rocks === 0 &&
      probe.scene.layers === 11 && probe.scene.worldScale === 1,
    JSON.stringify(probe.scene));
  check("procedural textures are baked", probe.scene.textures === true);
  check("canvas matches the viewport at DPR 1",
    !!probe.canvas && probe.canvas.w === 1100 && probe.canvas.h === 760 &&
      probe.canvas.cssW === 1100 && probe.canvas.cssH === 760 &&
      probe.inner.w === 1100 && probe.inner.h === 760,
    JSON.stringify(probe.canvas));
  check("HUD shows initial level 1 values",
    probe.hud.level === "Level 1" && probe.hud.place === "Bamboo Hollow" &&
      probe.hud.left === "10" && probe.hud.mats === "4" && probe.hud.moves === "0",
    JSON.stringify(probe.hud));
  check("loading overlay is hidden", probe.loadingHidden === true);

  const shot = await page.screenshot({ path: shotPath });
  check("desktop screenshot captured (non-trivial content)", shot.length > 30000, shot.length + " bytes -> " + shotPath);

  await page.setViewportSize({ width: 420, height: 760 });
  await page.waitForFunction(() => {
    const c = document.querySelector("#stage canvas");
    const sc = window.__scene;
    return c && c.width === 420 && c.height === 760 && sc.W === 420 && sc.H === 760 &&
      sc.layout && Math.abs(sc.layout.W - 420) < 0.01 && sc.dpr === 1;
  }, null, { timeout: 20000 });
  const resized = await page.evaluate(() => {
    const c = document.querySelector("#stage canvas");
    const sc = window.__scene;
    const hud = document.getElementById("hud").getBoundingClientRect();
    return {
      cw: c.width, ch: c.height,
      cssW: c.getBoundingClientRect().width, cssH: c.getBoundingClientRect().height,
      sceneW: sc.W, sceneH: sc.H, layoutW: sc.layout.W, layoutH: sc.layout.H, R: sc.layout.R,
      troupes: sc.views.troupes.size, mats: sc.views.mats.length, layers: Object.keys(sc.layers).length,
      hudH: hud.height,
    };
  });
  check("canvas + scene + layout follow a resize to phone size",
    resized.cw === 420 && resized.ch === 760 && resized.cssW === 420 && resized.cssH === 760 &&
      resized.sceneW === 420 && resized.sceneH === 760 && resized.layoutW === 420 && resized.layoutH === 760 &&
      resized.troupes === 4 && resized.mats === 4 && resized.layers === 11 && resized.hudH > 0 && resized.R < probe.scene.R,
    JSON.stringify(resized));
  const phoneShot = await page.screenshot({ path: shotPath.replace(/\.png$/, "-phone.png") });
  check("phone screenshot captured (non-trivial content)", phoneShot.length > 15000, phoneShot.length + " bytes");
  check("no errors after resize", errors.length === 0, errors.join(" | "));

  await browser.close();
  let pass = 0;
  for (const c of checks) {
    if (c.ok) pass++;
    console.log((c.ok ? "PASS" : "FAIL") + " — " + c.name + (c.extra && !c.ok ? "  [" + c.extra + "]" : ""));
  }
  console.log(pass + "/" + checks.length + " checks passed");
  process.exit(pass === checks.length ? 0 : 1);
})().catch(err => { console.error(err); process.exit(1); });
