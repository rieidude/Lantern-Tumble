/* Lantern Tumble v2 - Phase 5 performance + accessibility audit (and
 * acceptance harness around the shipped runtime).
 *
 * Performance: initial gzip transfer budget (<= 600 KB gzip), WebGL boot,
 * worker generation time, full 8x11 board rebuild, hover-preview JS cost,
 * input -> move-handler latency (p95 < 50 ms), DPR cap at 2, 11 layers.
 * Accessibility: lang/title/viewport/zoom, landmarks & headings, accessible
 * button names, labelled checkboxes, canvas alternatives, dialog semantics
 * (role=dialog / aria-modal / aria-labelledby), live regions, unique ids,
 * keyboard Tab focus-visible + Enter activation + P/Escape pause, WCAG AA
 * contrast for the palette, and phone touch-target sizes.
 *
 * Usage:
 *   NODE_PATH=/tmp/pwrun/node_modules node test/phase5.cjs
 */
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const BASE = process.env.GAME_URL || "http://localhost:8123/";
const ROOT = path.resolve(__dirname, "..");
const SAVE_KEY = "lanternTumble.save.v1";
const ALL_TIPS = { trio: true, rocks: true, sleepy: true, gates: true, misty: true, twin: true };

const checks = [];
let groupName = "";
function group(name) { groupName = name; console.log("\n== " + name + " =="); }
function check(name, cond, extra) {
  const ok = !!cond;
  checks.push({ group: groupName, name, ok, extra: extra == null ? "" : String(extra) });
  console.log((ok ? "  ok   " : "  FAIL ") + name + (!ok && extra != null ? "  [" + extra + "]" : ""));
}

function makeSave(reduced = true) {
  return {
    version: 1, unlocked: 100, stars: {}, bamboo: 120, coins: 0,
    helpers: { spare: 3, whistle: 3, hint: 3 },
    ownedShapes: ["round"], ownedPatterns: ["plain"], ownedPandas: ["classic"],
    shape: "round", pattern: "plain", panda: "classic",
    settings: { music: true, sound: true, vibrate: true, confirm: false, largeSym: false, reduced, customPanda: false },
    streak: 0, lastNightly: "", seenTips: { ...ALL_TIPS },
    current: { mode: "journey", level: 1, moves: [] },
    endlessBest: 0, savedAt: 1,
  };
}

async function openContext(browser, opts = {}) {
  const { viewport = { width: 900, height: 720 }, dpr = 1, mobile = false, hasTouch = false } = opts;
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch });
  await context.addInitScript(({ key, data }) => {
    try {
      if (!sessionStorage.getItem("__v2_seed_done")) {
        localStorage.setItem(key, JSON.stringify(data));
        sessionStorage.setItem("__v2_seed_done", "1");
      }
    } catch (e) {}
  }, { key: SAVE_KEY, data: makeSave() });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errors.push("console: " + m.text());
  });
  return { context, page, errors };
}

async function waitTitle(page, timeout = 60000) {
  await page.waitForFunction(() => {
    const app = window.__app, sc = window.__scene;
    return app && app.screens && app.renderer && sc && app.screen === "titleScreen";
  }, null, { timeout });
  await page.waitForTimeout(120);
}
async function waitGame(page, mode, level, timeout = 90000) {
  await page.waitForFunction(({ mode, level }) => {
    const app = window.__app, s = window.__session, sc = window.__scene;
    return app && app.loaded && !s.loading && s.mode === mode && (level == null || s.level === level) &&
      s.state && sc && sc.ready && app.screen === "gameScreen";
  }, { mode, level }, { timeout });
  await page.waitForTimeout(80);
}
const clickId = (page, id) => page.evaluate((id) => {
  const el = document.getElementById(id);
  if (!el) throw new Error("missing element #" + id);
  el.click();
  return true;
}, id);
const waitIdle = (page, timeout = 60000) => page.waitForFunction(
  () => window.__session && !window.__session.animBusy && !window.__session.loading,
  null, { timeout }
);

function parseHex(hex) {
  const c = String(hex).trim().replace("#", "");
  const full = c.length === 3 ? c.split("").map((x) => x + x).join("") : c;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}
function relLum([r, g, b]) {
  const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a, b) {
  const la = relLum(parseHex(a)), lb = relLum(parseHex(b));
  const hi = Math.max(la, lb), lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/* ============================ performance ============================ */

async function perfSuite(browser) {
  group("Perf: transfer budget, WebGL boot, worker generation, 8x11 board, DPR cap, input latency");

  const swSrc = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const coreMatch = swSrc.match(/const CORE\s*=\s*\[([\s\S]*?)\];/);
  const core = coreMatch ? [...coreMatch[1].matchAll(/"(\.\/[^"]+)"/g)].map((m) => m[1]) : [];
  const installOnly = new Set(["./icon-192.png", "./icon-512.png", "./icon-maskable-512.png", "./vendor/phaser/LICENSE.md"]);
  const initial = [...new Set(core)].filter((u) => u !== "./" && !installOnly.has(u));
  let gz = 0, raw = 0, missing = [];
  let phaserGz = 0;
  for (const u of initial) {
    const f = path.join(ROOT, u.slice(2));
    if (!fs.existsSync(f)) { missing.push(u); continue; }
    const b = fs.readFileSync(f);
    raw += b.length;
    const g = zlib.gzipSync(b, { level: 9 }).length;
    gz += g;
    if (u.includes("phaser.esm.min.js")) phaserGz = g;
  }
  check("P: every initial runtime file exists on disk", missing.length === 0, missing.join(","));
  check("P: initial transfer is within the 600 KB gzip budget (Phaser + game code)",
    gz > 0 && gz <= 600 * 1024,
    (gz / 1024).toFixed(1) + " KB gzip / " + (raw / 1024).toFixed(1) + " KB raw from " + initial.length + " files");
  check("P: vendored Phaser alone is ~411 KB gzip", phaserGz > 350 * 1024 && phaserGz <= 430 * 1024, (phaserGz / 1024).toFixed(1) + " KB gzip");
  console.log("       initial gzip " + (gz / 1024).toFixed(1) + " KB (raw " + (raw / 1024).toFixed(1) + " KB), phaser " + (phaserGz / 1024).toFixed(1) + " KB gzip");

  const { context, page, errors } = await openContext(browser, { viewport: { width: 900, height: 640 } });
  const bootT0 = Date.now();
  await page.goto(BASE, { waitUntil: "load" });
  await waitTitle(page);
  const bootMs = Date.now() - bootT0;
  const boot = await page.evaluate(() => ({
    phaser: window.__app.phaser,
    renderer: window.__app.renderer,
    worker: window.__app.worker,
    screen: window.__app.screen,
    layers: Object.keys(window.__scene.layers).length,
    canvas: (() => { const c = document.querySelector("#stage canvas"); return c ? { w: c.width, h: c.height } : null; })(),
  }));
  check("P: the app boots on Phaser 4.3 WebGL with the level worker running",
    String(boot.phaser).startsWith("4.3") && boot.renderer === "webgl" && boot.worker === true && boot.screen === "titleScreen",
    JSON.stringify(boot));
  check("P: the scene keeps all 11 layers", boot.layers === 11, "layers=" + boot.layers);
  console.log("       title boot (headless SwiftShader) " + bootMs + " ms");
  check("P: title boot completes within 20 s under headless SwiftShader", bootMs < 20000, bootMs + " ms");

  // level 1: worker generation plus first scene build
  const loadT0 = Date.now();
  await clickId(page, "btnPlay");
  await waitGame(page, "journey", 1);
  await waitIdle(page);
  const loadWall = Date.now() - loadT0;
  const gen1 = await page.evaluate(() => ({ genMs: window.__app.genMs, level: window.__session.level, worker: window.__app.worker }));
  check("P: level 1 generates on the worker within 1.5 s", gen1.genMs >= 0 && gen1.genMs < 1500 && gen1.level === 1 && gen1.worker === true,
    JSON.stringify({ genMs: gen1.genMs, wall: loadWall }));
  console.log("       level 1 genMs=" + gen1.genMs + " ms, load wall=" + loadWall + " ms (headless)");

  // largest board 8x11 (level 61): full rebuild + hover-preview JS cost
  await page.evaluate(() => window.__app.startGame(61, "journey"));
  await waitGame(page, "journey", 61);
  await waitIdle(page);
  const big = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene, app = window.__app;
    const t0 = performance.now();
    sc.refreshAppearance();
    const rebuild = performance.now() - t0;
    const t = s.state.troupes.find((x) => !x.sleepy) || s.state.troupes[0];
    s.setHover(t.id);
    const t1 = performance.now();
    for (let i = 0; i < 60; i++) sc.syncPreview();
    const preview = (performance.now() - t1) / 60;
    s.clearPreview();
    return {
      cols: s.state.cols, rows: s.state.rows, genMs: app.genMs, rebuild, preview,
      layers: Object.keys(sc.layers).length,
      troupes: sc.views.troupes.size, stateTroupes: s.state.troupes.length,
      mats: sc.views.mats.length, stateMats: s.state.mats.length,
      riverLanes: sc.riverLanes.length, stateRivers: s.state.rivers.length,
    };
  });
  check("P: the largest board is 8x11 and rebuilds with every view matching the state",
    big.cols === 8 && big.rows === 11 && big.layers === 11 && big.troupes === big.stateTroupes &&
      big.mats === big.stateMats && big.riverLanes === big.stateRivers,
    JSON.stringify(big));
  check("P: full 8x11 board rebuild stays under 1 s in headless SwiftShader", big.rebuild < 1000, big.rebuild.toFixed(1) + " ms");
  check("P: hover-preview JS work stays under the 16 ms frame budget", big.preview < 16, big.preview.toFixed(2) + " ms");
  console.log("       8x11 rebuild " + big.rebuild.toFixed(1) + " ms, preview sync " + big.preview.toFixed(2) + " ms/frame");

  // input -> move handler latency over a handful of real pointer taps
  await page.evaluate(() => window.__scene.refreshAppearance());
  await waitIdle(page);
  const samples = [];
  let latencyMoved = 0;
  for (let i = 0; i < 8; i++) {
    const res = await page.evaluate(async () => {
      const E = await import(new URL("./src/engine/index.js", location.href).href);
      const s = window.__session;
      if (!s.canAct) return null;
      const id = E.movableIds(s.state)[0];
      if (id == null) return null;
      const t = s.state.troupes.find((x) => x.id === id);
      const L = window.__scene.layout;
      const rect = document.querySelector("#stage canvas").getBoundingClientRect();
      const x = rect.left + L.originX + (t.head[0] + ((t.head[1] & 1) ? 0.5 : 0)) * L.hexW;
      const y = rect.top + L.originY + t.head[1] * 1.5 * L.R;
      const cv = document.querySelector("#stage canvas");
      const before = s.moves;
      const t0 = performance.now();
      cv.dispatchEvent(new PointerEvent("pointerdown", { clientX: x, clientY: y, pointerId: 7, pointerType: "mouse", button: 0, isPrimary: true, bubbles: true, cancelable: true }));
      cv.dispatchEvent(new PointerEvent("pointerup", { clientX: x, clientY: y, pointerId: 7, pointerType: "mouse", button: 0, isPrimary: true, bubbles: true, cancelable: true }));
      const dt = performance.now() - t0;
      return { dt, moved: s.moves === before + 1, busy: s.animBusy };
    });
    if (!res) break;
    if (!res.moved) break;
    latencyMoved++;
    samples.push(res.dt);
    await waitIdle(page);
    const status = await page.evaluate(() => window.__session.state.status);
    if (status !== "playing") break;
  }
  samples.sort((a, b) => a - b);
  const p95 = samples.length ? samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1)] : Infinity;
  check("P: pointer taps update the rules synchronously and start the move (input -> animation start)",
    latencyMoved >= 2 && samples.every((v) => v < 100),
    "samples=" + samples.map((v) => v.toFixed(2)).join(","));
  check("P: p95 input -> animation-start latency is under 50 ms", p95 < 50, "p95=" + p95.toFixed(2) + " ms");
  console.log("       input latency samples(ms)=" + samples.map((v) => v.toFixed(2)).join(", ") + " p95=" + p95.toFixed(2));

  // informational: headless frame rate (SwiftShader is not a real GPU)
  const fps = await page.evaluate(() => new Promise((res) => {
    let n = 0;
    const t0 = performance.now();
    const tick = () => {
      n++;
      if (performance.now() - t0 >= 1000) res(Math.round(n * 1000 / (performance.now() - t0)));
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  console.log("       headless SwiftShader rAF rate ~" + fps + " fps (informational; real-device 60 fps needs hardware)");
  check("P: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();

  // DPR cap at 2 on a 3x phone
  const hi = await openContext(browser, { viewport: { width: 390, height: 844 }, dpr: 3, mobile: true, hasTouch: true });
  await hi.page.goto(BASE, { waitUntil: "load" });
  await waitTitle(hi.page);
  await clickId(hi.page, "btnPlay");
  await waitGame(hi.page, "journey", 1);
  const dprInfo = await hi.page.evaluate(() => {
    const cv = document.querySelector("#stage canvas");
    const r = cv.getBoundingClientRect();
    return {
      devicePixelRatio: window.devicePixelRatio,
      sceneDpr: window.__scene.dpr,
      canvasW: cv.width, canvasH: cv.height, cssW: r.width, cssH: r.height,
      ratioX: cv.width / r.width, ratioY: cv.height / r.height,
    };
  });
  check("P: devicePixelRatio is 3 but the backing store is capped at 2x on phones",
    dprInfo.devicePixelRatio === 3 && dprInfo.sceneDpr === 2 &&
      Math.abs(dprInfo.ratioX - 2) < 0.01 && Math.abs(dprInfo.ratioY - 2) < 0.01 &&
      dprInfo.canvasW === 780 && dprInfo.canvasH === 1688,
    JSON.stringify(dprInfo));
  check("P: zero page/console errors on the DPR-capped phone", hi.errors.length === 0, hi.errors.join(" | "));
  await hi.context.close();
}

/* ============================ accessibility ============================ */

async function a11ySuite(browser) {
  group("A11y: landmarks, names, labels, canvas alt, dialogs, live regions, keyboard, focus, contrast, touch targets");
  const { context, page, errors } = await openContext(browser, { viewport: { width: 900, height: 720 } });
  await page.goto(BASE, { waitUntil: "load" });
  await waitTitle(page);

  const base = await page.evaluate(() => {
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
    const screens = [...document.querySelectorAll(".screen")].map((s) => ({ id: s.id, label: s.getAttribute("aria-label") || "" }));
    const modals = [...document.querySelectorAll(".modal")].map((m) => {
      const lb = m.getAttribute("aria-labelledby");
      const target = lb ? document.getElementById(lb) : null;
      return {
        id: m.id, role: m.getAttribute("role"), modal: m.getAttribute("aria-modal"),
        labelledby: lb, labelText: target ? target.textContent.trim() : "",
        hidden: m.hidden, buttons: m.querySelectorAll("button").length,
      };
    });
    const checks = [...document.querySelectorAll("input[type=checkbox]")].map((c) => {
      const lab = c.closest("label");
      return { id: c.id, label: lab ? lab.textContent.trim() : "", aria: c.getAttribute("aria-label") || "" };
    });
    return {
      lang: document.documentElement.lang,
      title: document.title,
      viewport: (document.querySelector('meta[name="viewport"]') || {}).content || "",
      theme: (document.querySelector('meta[name="theme-color"]') || {}).content || "",
      h1: [...document.querySelectorAll("h1")].map((h) => h.textContent.trim()),
      screens, modals, checks, dupIds,
      liveRegions: [...document.querySelectorAll("[aria-live]")].map((el) => ({ id: el.id || el.className, live: el.getAttribute("aria-live"), role: el.getAttribute("role") || "" })),
      noScript: !!document.querySelector("noscript"),
      styleFocusVisible: [...document.styleSheets].some((sh) => {
        try { return [...sh.cssRules].some((r) => r.selectorText && r.selectorText.includes(":focus-visible")); } catch (e) { return false; }
      }),
      imgCount: document.querySelectorAll("img").length,
    };
  });
  check("A: document declares lang, title, viewport (zoom allowed) and theme colour",
    base.lang === "en" && base.title === "Lantern Tumble" && /width=device-width/.test(base.viewport) &&
      !/user-scalable=no|maximum-scale/i.test(base.viewport) && base.theme === "#071021",
    JSON.stringify({ lang: base.lang, title: base.title, viewport: base.viewport, theme: base.theme }));
  check("A: all ids in the DOM are unique", base.dupIds.length === 0, base.dupIds.join(","));
  check("A: every screen is a labelled landmark region (6 screens)",
    base.screens.length === 6 && base.screens.every((s) => s.label.trim().length > 0),
    JSON.stringify(base.screens));
  check("A: the title screen has one h1 naming the game", base.h1.length === 1 && /lantern tumble/i.test(base.h1[0]), JSON.stringify(base.h1));
  check("A: all 7 modal dialogs use role=dialog + aria-modal + existing aria-labelledby",
    base.modals.length === 7 && base.modals.every((m) => m.role === "dialog" && m.modal === "true" &&
      m.labelledby && m.labelText.length > 0 && m.hidden === true && m.buttons >= 1),
    JSON.stringify(base.modals));
  check("A: all 7 settings checkboxes have visible text labels",
    base.checks.length === 7 && base.checks.every((c) => c.label.length > 0 && c.label.length < 120),
    JSON.stringify(base.checks));
  check("A: live regions exist for toasts, announcements and HUD stats",
    base.liveRegions.length >= 3 &&
      base.liveRegions.some((r) => r.id === "toast" && r.role === "status" && r.live === "polite") &&
      base.liveRegions.some((r) => r.id === "ariaLive" && r.live === "polite"),
    JSON.stringify(base.liveRegions));
  check("A: a :focus-visible outline rule is present and the noscript fallback exists",
    base.styleFocusVisible === true && base.noScript === true);
  check("A: no <img> elements without alt text (canvas artwork carries its own labels)", base.imgCount === 0, "imgs=" + base.imgCount);

  // keyboard: Tab focuses Play with a visible outline, Enter starts the game
  await page.keyboard.press("Tab");
  const focus1 = await page.evaluate(() => {
    const a = document.activeElement;
    const cs = getComputedStyle(a);
    return {
      id: a ? a.id : "", tag: a ? a.tagName : "",
      focusVisible: a && a.matches ? a.matches(":focus-visible") : false,
      outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, outlineColor: cs.outlineColor,
    };
  });
  check("A: first Tab reaches Play with a visible 2px focus outline",
    focus1.id === "btnPlay" && focus1.tag === "BUTTON" && focus1.focusVisible === true &&
      focus1.outlineStyle !== "none" && parseFloat(focus1.outlineWidth) >= 2,
    JSON.stringify(focus1));
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.querySelector("#gameScreen.active") && window.__app.loaded, null, { timeout: 60000 });
  await waitGame(page, "journey", 1);
  await waitIdle(page);

  // keyboard: P opens pause and focuses Resume, Escape closes it
  await page.keyboard.press("p");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden, null, { timeout: 10000 });
  const pause = await page.evaluate(() => ({
    shown: !document.getElementById("pauseDlg").hidden,
    focused: document.activeElement ? document.activeElement.id : null,
    role: document.getElementById("pauseDlg").getAttribute("role"),
    modal: document.getElementById("pauseDlg").getAttribute("aria-modal"),
    labelText: document.getElementById("pauseTitle").textContent.trim(),
    info: document.getElementById("pauseInfo").textContent,
  }));
  check("A: P opens the pause dialog, moves focus to Resume and Escape closes it",
    pause.shown && pause.focused === "pauseResume" && pause.role === "dialog" && pause.modal === "true",
    JSON.stringify(pause));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("pauseDlg").hidden, null, { timeout: 10000 });
  check("A: Escape closed the pause dialog", await page.evaluate(() => document.getElementById("pauseDlg").hidden));

  // tour dynamic screens so every generated control/canvas is in the DOM
  await page.evaluate(() => window.__app.showTitle());
  await waitTitle(page);
  await clickId(page, "btnMap");
  await page.waitForFunction(() => document.querySelector("#mapScreen.active"), null, { timeout: 15000 });
  const mapA11y = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll("#mapScreen .node")];
    return {
      count: nodes.length,
      names: nodes.filter((n) => (n.getAttribute("aria-label") || "").trim().length > 0).length,
      buttons: nodes.filter((n) => n.tagName === "BUTTON").length,
    };
  });
  check("A: the journey map renders 100 nodes with accessible labels",
    mapA11y.count === 100 && mapA11y.names === 100 && mapA11y.buttons === 100, JSON.stringify(mapA11y));
  await clickId(page, "mapBack");
  await page.waitForFunction(() => document.querySelector("#titleScreen.active"), null, { timeout: 10000 });
  await clickId(page, "btnShop");
  await page.waitForFunction(() => document.querySelector("#shopScreen.active"), null, { timeout: 15000 });
  await page.waitForTimeout(300);
  const shopA11y = await page.evaluate(() => {
    const cvs = [...document.querySelectorAll("#shopScreen canvas")];
    const btns = [...document.querySelectorAll("#shopScreen button")];
    return {
      canvases: cvs.length,
      hiddenCanvases: cvs.filter((c) => c.getAttribute("aria-hidden") === "true").length,
      buttons: btns.length,
      missingNames: btns.filter((b) => !((b.getAttribute("aria-label") || b.textContent || "").trim())).map((b) => b.outerHTML.slice(0, 80)),
      buyLabel: (() => { const b = document.querySelector('#shopShapes .shopItem[data-id="star"] button'); return b ? b.getAttribute("aria-label") : null; })(),
      exchangeLabels: [...document.querySelectorAll("#shopExchange button")].map((b) => b.getAttribute("aria-label") || ""),
    };
  });
  check("A: shop previews are decorative canvases (aria-hidden) and every shop/exchange button is named",
    shopA11y.canvases === 20 && shopA11y.hiddenCanvases === 20 && shopA11y.missingNames.length === 0 &&
      /Buy Star lantern for 40 coins/.test(shopA11y.buyLabel || "") &&
      shopA11y.exchangeLabels.length === 3 && shopA11y.exchangeLabels.every((l) => /Exchange/.test(l)),
    JSON.stringify(shopA11y));
  await clickId(page, "shopBack");
  await page.waitForFunction(() => document.querySelector("#titleScreen.active"), null, { timeout: 10000 });
  await clickId(page, "btnHow");
  await page.waitForFunction(() => document.querySelector("#howScreen.active"), null, { timeout: 15000 });
  const howA11y = await page.evaluate(() => {
    const c = document.getElementById("howCanvas");
    return { role: c.getAttribute("role"), label: c.getAttribute("aria-label") || "", headings: document.querySelectorAll("#howScreen h2").length };
  });
  check("A: the how-to diagram is an image with a text alternative and the screen has headings",
    howA11y.role === "img" && howA11y.label.length > 0 && howA11y.headings >= 5, JSON.stringify(howA11y));
  await clickId(page, "howBack");
  await page.waitForFunction(() => document.querySelector("#titleScreen.active"), null, { timeout: 10000 });
  await clickId(page, "btnSettings");
  await page.waitForFunction(() => document.querySelector("#settingsScreen.active"), null, { timeout: 15000 });
  const setA11y = await page.evaluate(() => {
    const checks = [...document.querySelectorAll("#settingsScreen input[type=checkbox]")];
    return {
      count: checks.length,
      labelled: checks.filter((c) => { const l = c.closest("label"); return l && l.textContent.trim().length > 0; }).length,
    };
  });
  check("A: all 7 settings checkboxes are wrapped in labelled rows", setA11y.count === 7 && setA11y.labelled === 7, JSON.stringify(setA11y));
  await clickId(page, "setBack");
  await page.waitForFunction(() => document.querySelector("#titleScreen.active"), null, { timeout: 10000 });

  // final audit over the whole DOM (static + generated controls/canvases)
  const finalAudit = await page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")];
    const missingBtns = btns.filter((b) => !((b.getAttribute("aria-label") || b.innerText || "").trim())).map((b) => b.id || b.textContent);
    const canvases = [...document.querySelectorAll("canvas")];
    const badCanvases = canvases.filter((c) => {
      const hidden = c.getAttribute("aria-hidden") === "true";
      const img = c.getAttribute("role") === "img" && (c.getAttribute("aria-label") || "").trim().length > 0;
      return !(hidden || img);
    }).map((c) => c.id || c.className);
    const modals = [...document.querySelectorAll(".modal")];
    const badModals = modals.filter((m) => m.getAttribute("role") !== "dialog" || m.getAttribute("aria-modal") !== "true" ||
      !(m.getAttribute("aria-labelledby") || "") ||
      !document.getElementById(m.getAttribute("aria-labelledby")) || !document.getElementById(m.getAttribute("aria-labelledby")).textContent.trim());
    const ids = [...document.querySelectorAll("[id]")].map((el) => el.id);
    return {
      buttons: btns.length, missingBtns,
      canvases: canvases.length, badCanvases,
      modals: modals.length, badModals: badModals.map((m) => m.id),
      dupIds: ids.filter((id, i) => ids.indexOf(id) !== i),
      hasGameBoard: !!document.querySelector("#stage canvas[aria-label][role='img']"),
      gameBoardLabel: (() => { const c = document.querySelector("#stage canvas"); return c ? c.getAttribute("aria-label") : null; })(),
    };
  });
  check("A: every button in the DOM has an accessible name", finalAudit.buttons >= 60 && finalAudit.missingBtns.length === 0,
    JSON.stringify({ buttons: finalAudit.buttons, missing: finalAudit.missingBtns }));
  check("A: every canvas is either aria-hidden or role=img with a label",
    finalAudit.canvases >= 24 && finalAudit.badCanvases.length === 0,
    JSON.stringify({ canvases: finalAudit.canvases, bad: finalAudit.badCanvases }));
  check("A: all 7 modals keep valid dialog semantics after rendering",
    finalAudit.modals === 7 && finalAudit.badModals.length === 0, JSON.stringify(finalAudit.badModals));
  check("A: the Phaser game board canvas carries a role and accessible name",
    finalAudit.hasGameBoard === true && /game board/i.test(finalAudit.gameBoardLabel || ""), finalAudit.gameBoardLabel);
  check("A: ids stay unique after map/shop rendering", finalAudit.dupIds.length === 0, finalAudit.dupIds.join(","));

  // contrast: read the CSS custom properties from the page and verify WCAG AA pairs
  const tokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      ink: cs.getPropertyValue("--ink").trim(),
      muted: cs.getPropertyValue("--muted").trim(),
      gold: cs.getPropertyValue("--gold").trim(),
      bodyColor: getComputedStyle(document.body).color,
    };
  });
  const pairs = [
    ["ink on night #071021", tokens.ink, "#071021"],
    ["muted on night #071021", tokens.muted, "#071021"],
    ["gold on night #071021", tokens.gold, "#071021"],
    ["ink on panel #101a30", tokens.ink, "#101a30"],
    ["muted on panel #101a30", tokens.muted, "#101a30"],
    ["muted on panel #1b2743", tokens.muted, "#1b2743"],
    ["gold on sheet #0c1426", tokens.gold, "#0c1426"],
    ["primary #2a1a08 on gold #f4b94f", "#2a1a08", "#f4b94f"],
    ["primary #2a1a08 on light gold #ffe09a", "#2a1a08", "#ffe09a"],
    ["toast #ffe9b8 on #181006", "#ffe9b8", "#181006"],
    ["active shop #8fe3d3 on #1b2743", "#8fe3d3", "#1b2743"],
    ["muted #b9c6dd on icon tile #2b3a6d", "#b9c6dd", "#2b3a6d"],
  ];
  const ratios = pairs.map(([name, fg, bg]) => ({ name, ratio: contrast(fg, bg) }));
  const worst = ratios.reduce((a, b) => (a.ratio < b.ratio ? a : b));
  check("A: all text/background pairs meet WCAG AA contrast (>= 4.5:1)",
    tokens.ink === "#f5f1e6" && tokens.muted === "#b9c6dd" && tokens.gold === "#ffcf6e" &&
      ratios.every((r) => r.ratio >= 4.5),
    "worst " + worst.ratio.toFixed(2) + " (" + worst.name + ")");
  console.log("       contrast worst " + worst.ratio.toFixed(2) + ":1 (" + worst.name + ")");
  check("A: zero page/console errors during the a11y pass", errors.length === 0, errors.join(" | "));
  await context.close();

  // phone touch targets + layout fit
  const m = await openContext(browser, { viewport: { width: 390, height: 844 }, dpr: 2, mobile: true, hasTouch: true });
  await m.page.goto(BASE, { waitUntil: "load" });
  await waitTitle(m.page);
  const titleTargets = await m.page.evaluate(() => {
    const ids = ["btnPlay", "btnNightly", "btnEndless", "btnMap", "btnShop", "btnHow", "btnSettings"];
    return {
      sizes: ids.map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, w: Math.round(r.width), h: Math.round(r.height) }; }),
      docW: document.documentElement.scrollWidth, winW: document.documentElement.clientWidth,
    };
  });
  check("A: phone title buttons are >= 44x44 tap targets and fit the 390px viewport",
    titleTargets.sizes.every((s) => s.w >= 44 && s.h >= 44) && titleTargets.docW <= titleTargets.winW + 1,
    JSON.stringify(titleTargets));
  await clickId(m.page, "btnShop");
  await m.page.waitForFunction(() => document.querySelector("#shopScreen.active"), null, { timeout: 20000 });
  await m.page.waitForTimeout(400);
  const shopTargets = await m.page.evaluate(() => {
    const btns = [...document.querySelectorAll("#shopScreen .shopItem button")].map((b) => {
      const r = b.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), name: b.getAttribute("aria-label") || b.textContent.trim() };
    });
    const back = document.getElementById("shopBack").getBoundingClientRect();
    return {
      count: btns.length,
      minW: Math.min(...btns.map((b) => b.w)), minH: Math.min(...btns.map((b) => b.h)),
      backH: Math.round(back.height), docW: document.documentElement.scrollWidth, winW: document.documentElement.clientWidth,
      unnamed: btns.filter((b) => !b.name).length,
    };
  });
  check("A: phone shop buttons are >= 44x44, named, and the shop has no horizontal overflow",
    shopTargets.count === 20 && shopTargets.minW >= 44 && shopTargets.minH >= 44 && shopTargets.backH >= 44 &&
      shopTargets.unnamed === 0 && shopTargets.docW <= shopTargets.winW + 1,
    JSON.stringify(shopTargets));
  await clickId(m.page, "shopBack");
  await m.page.waitForFunction(() => document.querySelector("#titleScreen.active"), null, { timeout: 10000 });
  await clickId(m.page, "btnSettings");
  await m.page.waitForFunction(() => document.querySelector("#settingsScreen.active"), null, { timeout: 15000 });
  await m.page.waitForTimeout(200);
  const setTargets = await m.page.evaluate(() => {
    const cb = document.getElementById("setCustomPanda");
    const r = cb.getBoundingClientRect();
    const row = cb.closest("label").getBoundingClientRect();
    return { cbW: Math.round(r.width), cbH: Math.round(r.height), rowH: Math.round(row.height) };
  });
  check("A: phone settings checkbox is >= 22px inside a >= 44px tall labelled row",
    setTargets.cbW >= 22 && setTargets.cbH >= 22 && setTargets.rowH >= 44, JSON.stringify(setTargets));
  await clickId(m.page, "setBack");
  await m.page.waitForFunction(() => document.querySelector("#titleScreen.active"), null, { timeout: 10000 });
  await clickId(m.page, "btnPlay");
  await waitGame(m.page, "journey", 1);
  await waitIdle(m.page);
  const gameTargets = await m.page.evaluate(() => {
    const ids = ["btnUndo", "btnRestart", "btnPause", "hSpare", "hWhistle", "hHint", "btnPrevLevel", "btnNextLevel"];
    const sizes = ids.map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return { id, w: Math.round(r.width), h: Math.round(r.height) }; });
    const modes = [...document.querySelectorAll(".mode-btn")].map((b) => { const r = b.getBoundingClientRect(); return { id: b.id, w: Math.round(r.width), h: Math.round(r.height) }; });
    const cv = document.querySelector("#stage canvas").getBoundingClientRect();
    return {
      sizes: sizes.concat(modes),
      docW: document.documentElement.scrollWidth, winW: document.documentElement.clientWidth,
      canvas: { w: Math.round(cv.width), h: Math.round(cv.height) },
    };
  });
  check("A: phone game HUD/helper/mode controls meet the 24px minimum target and fit the viewport",
    gameTargets.sizes.every((s) => s.w >= 24 && s.h >= 24) &&
      gameTargets.docW <= gameTargets.winW + 1 &&
      gameTargets.canvas.w === 390 && gameTargets.canvas.h === 844,
    JSON.stringify(gameTargets));
  check("A: zero page/console errors on the phone a11y pass", m.errors.length === 0, m.errors.join(" | "));
  await m.context.close();
}

(async () => {
  const browser = await chromium.launch();
  try {
    await perfSuite(browser);
    await a11ySuite(browser);
  } catch (e) {
    check("suite crashed", false, e && e.stack ? e.stack : String(e));
  }
  await browser.close();
  const failed = checks.filter((c) => !c.ok);
  console.log("\n" + (checks.length - failed.length) + "/" + checks.length + " phase5 checks passed");
  if (failed.length) console.log("FAILED:\n" + failed.map((f) => "  [" + f.group + "] " + f.name + (f.extra ? " -- " + f.extra : "")).join("\n"));
  process.exit(failed.length ? 1 : 0);
})();
