// Phase 3 browser tests: AudioSys, helpers (spare mat, whistle, hint via
// worker), tooltips, modes (journey/nightly/endless), restart charge flow and
// autosave/resume in the live v2 app.
// Requires Playwright and a static server for the repo root on port 8123:
//   python3 -m http.server 8123 --directory . &
//   NODE_PATH=/tmp/pwrun/node_modules node test/phase3.cjs
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.env.GAME_URL || process.env.V2_URL || "http://localhost:8123/";
const SHOTS = process.env.V2_SHOTS || "/tmp/v2-phase3";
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

const ALL_TIPS = { trio: true, rocks: true, sleepy: true, gates: true, misty: true, twin: true };

function makeSave(over = {}) {
  const base = {
    version: 1, unlocked: 100, stars: {}, bamboo: 120, coins: 0,
    helpers: { spare: 3, whistle: 3, hint: 3 },
    ownedShapes: ["round"], ownedPatterns: ["plain"], ownedPandas: ["classic"],
    shape: "round", pattern: "plain", panda: "classic",
    settings: { music: true, sound: true, vibrate: true, confirm: false, largeSym: false, reduced: true, customPanda: false },
    streak: 0, lastNightly: "",
    seenTips: { ...ALL_TIPS },
    current: { mode: "journey", level: 1, moves: [] },
    endlessBest: 0, savedAt: 1,
  };
  return {
    ...base, ...over,
    helpers: { ...base.helpers, ...(over.helpers || {}) },
    settings: { ...base.settings, ...(over.settings || {}) },
    seenTips: over.seenTips ? { ...over.seenTips } : { ...ALL_TIPS },
  };
}

async function installFakeAudio(context) {
  await context.addInitScript(() => {
    window.__fakeAudio = { contexts: 0, oscillators: 0, bufferSources: 0, gains: [], resumes: 0 };
    const P = (v) => ({
      value: v,
      setValueAtTime(n) { this.value = n; },
      exponentialRampToValueAtTime(n) { this.value = n; },
      linearRampToValueAtTime(n) { this.value = n; },
    });
    class FakeAudioContext {
      constructor() {
        this.currentTime = 0; this.sampleRate = 1000; this.state = "suspended";
        this.destination = {}; window.__fakeAudio.contexts++;
      }
      createGain() {
        const param = P(1);
        window.__fakeAudio.gains.push(param);
        return { gain: param, connect(d) { return d; } };
      }
      createOscillator() {
        window.__fakeAudio.oscillators++;
        return { type: "sine", frequency: P(440), connect(d) { return d; }, start() {}, stop() {} };
      }
      createBiquadFilter() { return { type: "lowpass", frequency: P(350), connect(d) { return d; } }; }
      createBuffer(ch, len) { return { getChannelData() { return new Float32Array(len); } }; }
      createBufferSource() {
        window.__fakeAudio.bufferSources++;
        return { buffer: null, connect(d) { return d; }, start() {} };
      }
      resume() { window.__fakeAudio.resumes++; this.state = "running"; return Promise.resolve(); }
    }
    window.AudioContext = FakeAudioContext;
    window.webkitAudioContext = FakeAudioContext;
  });
}

async function installFixedDate(context, ms) {
  await context.addInitScript((fixedMs) => {
    const RealDate = Date;
    const realStart = RealDate.now();
    const now = () => fixedMs + (RealDate.now() - realStart);
    class FakeDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(now());
        else super(...args);
      }
      static now() { return now(); }
    }
    window.Date = FakeDate;
  }, ms);
}

async function openGame(browser, opts = {}) {
  const {
    viewport = { width: 900, height: 640 }, dpr = 1, mobile = false, hasTouch = false,
    save = null, query = "?level=1", fixedDate = null, fakeAudio = false,
  } = opts;
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr, isMobile: mobile, hasTouch });
  if (save) {
    await context.addInitScript(({ key, data }) => {
      try {
        if (!sessionStorage.getItem("__v2_seed_done")) {
          localStorage.setItem(key, JSON.stringify(data));
          sessionStorage.setItem("__v2_seed_done", "1");
        }
      } catch (e) {}
    }, { key: SAVE_KEY, data: save });
  }
  if (fixedDate) await installFixedDate(context, fixedDate);
  if (fakeAudio) await installFakeAudio(context);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errors.push("console: " + m.text());
  });
  await page.goto(BASE + query, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__app && window.__app.ready && window.__app.loaded && window.__scene && window.__scene.ready &&
      window.__session && window.__session.state && !window.__session.loading,
    null, { timeout: 60000 }
  );
  await page.waitForTimeout(150);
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

async function waitIdle(page, timeout = 60000) {
  await page.waitForFunction(
    () => window.__session && !window.__session.animBusy && !window.__session.loading,
    null, { timeout }
  );
}

async function waitModeLevel(page, mode, level, timeout = 60000) {
  await page.waitForFunction(({ mode, level }) => {
    const s = window.__session, sc = window.__scene, app = window.__app;
    return app && app.loaded && !s.loading && s.mode === mode && s.level === level &&
      s.state && sc && sc.ready && sc.views.mats.length === s.state.mats.length;
  }, { mode, level }, { timeout });
}

async function savedSave(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), SAVE_KEY);
}

async function snapshot(page) {
  return page.evaluate(() => JSON.stringify(window.__session.state));
}

async function playSolution(page, ids, startIndex = 0) {
  for (let i = startIndex; i < ids.length; i++) {
    const ok = await page.evaluate(async (id) => {
      const s = window.__session;
      const r = s.tryMove(id);
      return r && r.ok;
    }, ids[i]);
    if (!ok) throw new Error("tryMove failed for " + ids[i] + " at step " + i);
    await waitIdle(page);
  }
}

async function waitToast(page, text) {
  await page.waitForFunction((t) => {
    const el = document.getElementById("toast");
    return el && el.classList.contains("show") && el.textContent.indexOf(t) !== -1;
  }, text, { timeout: 8000 });
}

/* ============================ scenarios ============================ */

async function scenarioA(browser) {
  group("A. helpers: spare mat reflow, exact + off-path + fallback hints, empty inventory");
  const { context, page, errors } = await openGame(browser, {
    save: makeSave({ settings: { reduced: true }, current: { mode: "journey", level: 1, moves: [] } }), query: "?level=1",
  });
  await page.evaluate(() => { window.__origAskHint = window.__session.askHintFn; });
  let start = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene, L = sc.layout;
    return {
      level: s.level, mats: s.state.mats.length, layoutNMats: L.nMats, viewMats: sc.views.mats.length,
      spareCount: document.getElementById("spareCount").textContent,
      whistleCount: document.getElementById("whistleCount").textContent,
      hintCount: document.getElementById("hintCount").textContent,
      hudMats: document.getElementById("hudMats").textContent,
      hSpareDisabled: document.getElementById("hSpare").disabled,
      solution: s.solution.slice(),
    };
  });
  check("A: initial helpers HUD shows inventories and 3 mats",
    start.level === 1 && start.mats === 3 && start.layoutNMats === 3 && start.viewMats === 3 &&
      start.spareCount === "3" && start.whistleCount === "3" && start.hintCount === "3" &&
      start.hudMats === "3" && start.hSpareDisabled === false,
    JSON.stringify(start));

  // spare mat: 3 -> 4 mats, layout reflows, state re-synced, persisted
  await page.click("#hSpare");
  await page.waitForFunction(() => {
    const s = window.__session, sc = window.__scene;
    return s.state && s.state.mats.length === 4 && sc.layout && sc.layout.nMats === 4 &&
      sc.views.mats.length === 4 && !s.animBusy;
  }, null, { timeout: 15000 });
  const spare = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene, L = sc.layout;
    const cols = L.matCols || L.nMats;
    let fits = true;
    for (let i = 0; i < L.nMats; i++) {
      const row = Math.floor(i / cols), col = i % cols;
      const count = Math.min(cols, L.nMats - row * cols);
      const cx = L.gridCenterX + (col - (count - 1) / 2) * L.slotW;
      const cy = L.matY + row * (L.matRowPitch || 0);
      if (cx - L.matW / 2 < -0.01 || cx + L.matW / 2 > sc.W + 0.01 ||
          cy - L.matH / 2 < L.matBand.y - 0.01 || cy + L.matH / 2 > L.matBand.y + L.matBand.h + 0.01) fits = false;
    }
    return {
      mats: s.state.mats.length, layoutNMats: L.nMats, viewMats: sc.views.mats.length,
      spare: s.save.helpers.spare, helpersUsed: s.helpersUsed, spareUsed: s.spareUsed,
      spareCount: document.getElementById("spareCount").textContent,
      hudMats: document.getElementById("hudMats").textContent,
      toast: document.getElementById("toast").textContent,
      aria: document.getElementById("ariaLive").textContent,
      spareMats: sc.motion.counts.spareMats,
      fits,
      status: s.state.status,
    };
  });
  const savedAfterSpare = await savedSave(page);
  check("A: spare mat adds a 4th mat, reflows the layout, costs one helper and persists",
    spare.mats === 4 && spare.layoutNMats === 4 && spare.viewMats === 4 && spare.spare === 2 &&
      spare.helpersUsed === 1 && spare.spareUsed === true && spare.spareCount === "2" &&
      spare.hudMats === "4" && /Spare mat opened/.test(spare.toast) && /spare mat/i.test(spare.aria) &&
      spare.spareMats === 1 && spare.fits && spare.status === "playing" &&
      savedAfterSpare.helpers.spare === 2,
    JSON.stringify(spare));

  // once per level: second click does nothing
  await page.click("#hSpare");
  await page.waitForTimeout(150);
  const spareAgain = await page.evaluate(() => {
    const s = window.__session;
    return { mats: s.state.mats.length, spare: s.save.helpers.spare, helpersUsed: s.helpersUsed, spareUsed: s.spareUsed };
  });
  check("A: spare mat can only be opened once per level",
    spareAgain.mats === 4 && spareAgain.spare === 2 && spareAgain.helpersUsed === 1 && spareAgain.spareUsed === true,
    JSON.stringify(spareAgain));

  // exact hint via button: highlights solution[0], costs a helper, auto-clears
  await page.click("#hHint");
  await page.waitForFunction((id) => window.__session.focusId === id && window.__session.hovered === id, start.solution[0], { timeout: 10000 });
  const exactHint = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene;
    return {
      focus: s.focusId, hovered: s.hovered, previewId: s.previewId(), previewActive: sc.previewActive,
      hint: s.save.helpers.hint, helpersUsed: s.helpersUsed, hintCount: document.getElementById("hintCount").textContent,
      toast: document.getElementById("toast").textContent, aria: document.getElementById("ariaLive").textContent,
      hints: sc.motion.counts.hints,
    };
  });
  check("A: exact hint highlights the solution troupe, costs a helper and shows the preview",
    exactHint.focus === start.solution[0] && exactHint.hovered === start.solution[0] &&
      exactHint.previewActive === true && exactHint.previewId === start.solution[0] &&
      exactHint.hint === 2 && exactHint.helpersUsed === 2 && exactHint.hintCount === "2" &&
      /highlighted troupe/i.test(exactHint.toast) && /Try the highlighted troupe/.test(exactHint.aria) &&
      exactHint.hints === 1,
    JSON.stringify(exactHint));
  await page.waitForFunction(() => window.__session.focusId === null && window.__session.hovered === null &&
    window.__scene.previewActive === false, null, { timeout: 6000 });
  check("A: hint highlight clears itself after ~3s", (await page.evaluate(() => window.__session.focusId)) === null);

  // off-solution state: hint calls askHintFn; inject deterministic worker replies
  await page.evaluate(() => window.__session.tryMove(3));
  await waitIdle(page);
  const off = await page.evaluate(async () => {
    const s = window.__session;
    s.askHintFn = async () => ({ ok: true, hint: 4 });
    const r = await s.useHint();
    return {
      r, hint: s.save.helpers.hint, helpersUsed: s.helpersUsed, focus: s.focusId, hovered: s.hovered,
      hints: window.__scene.motion.counts.hints,
    };
  });
  check("A: off-solution hint uses the askHint worker result and flashes that troupe",
    off.r && off.r.ok === true && off.r.hint === 4 && off.r.exact === false &&
      off.hint === 1 && off.helpersUsed === 3 && off.focus === 4 && off.hovered === 4 &&
      off.hints === 2,
    JSON.stringify(off));

  // worker failure: hint is refunded and falls back to a movable troupe
  const fallback = await page.evaluate(async () => {
    const s = window.__session;
    s.askHintFn = async () => ({ ok: false });
    const beforeHint = s.save.helpers.hint;
    const beforeUsed = s.helpersUsed;
    const r = await s.useHint();
    return {
      r, beforeHint, afterHint: s.save.helpers.hint, beforeUsed, afterUsed: s.helpersUsed,
      focus: s.focusId, aria: document.getElementById("ariaLive").textContent,
      toast: document.getElementById("toast").textContent,
    };
  });
  check("A: failed hint refunds the helper and falls back to a movable troupe",
    fallback.r && fallback.r.ok === true && fallback.r.fallback === true && fallback.r.refunded === true &&
      fallback.afterHint === fallback.beforeHint && fallback.afterUsed === fallback.beforeUsed &&
      fallback.focus != null && /Not certain/i.test(fallback.aria) && /highlighted troupe/i.test(fallback.toast),
    JSON.stringify(fallback));

  // default askHint function is the real worker-backed solver bridge
  await page.evaluate(() => window.__session.restart());
  await page.waitForFunction(() => window.__session.moves === 0 && !window.__session.animBusy, null, { timeout: 10000 });
  const workerHint = await page.evaluate(async () => {
    const s = window.__session;
    const r = await window.__origAskHint(s.state);
    return { ok: r && r.ok, hint: r && r.hint, searchMs: s.solution ? s.solution[0] : null };
  });
  check("A: default hint bridge returns a solver move from a fresh state",
    workerHint.ok === true && workerHint.hint != null && workerHint.hint === workerHint.searchMs,
    JSON.stringify(workerHint));

  const shot = await page.screenshot({ path: SHOTS + "/01-helpers.png" });
  check("A: helper screenshot non-trivial", shot.length > 15000, shot.length);
  check("A: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();

  // empty inventory / no sleepers messages
  const empty = await openGame(browser, {
    save: makeSave({
      settings: { reduced: true }, helpers: { spare: 0, whistle: 3, hint: 0 },
      current: { mode: "journey", level: 1, moves: [] },
    }),
    query: "?level=1",
  });
  const ep = empty.page;
  await ep.click("#hSpare");
  await waitToast(ep, "No spare mats left");
  const e1 = await ep.evaluate(() => ({
    mats: window.__session.state.mats.length, used: window.__session.helpersUsed,
    toast: document.getElementById("toast").textContent,
  }));
  await ep.click("#hHint");
  await waitToast(ep, "No hints left");
  const e2 = await ep.evaluate(() => ({
    focus: window.__session.focusId, used: window.__session.helpersUsed,
    toast: document.getElementById("toast").textContent,
  }));
  await ep.click("#hWhistle");
  await waitToast(ep, "Nobody is sleeping");
  const e3 = await ep.evaluate(() => ({
    used: window.__session.helpersUsed, whistle: window.__session.save.helpers.whistle,
    undo: window.__session.undoStack.length, toast: document.getElementById("toast").textContent,
  }));
  await ep.evaluate(() => { window.__session.save.helpers.whistle = 0; });
  await ep.click("#hWhistle");
  await waitToast(ep, "No whistles left");
  const e4 = await ep.evaluate(() => ({
    used: window.__session.helpersUsed, whistle: window.__session.save.helpers.whistle,
    toast: document.getElementById("toast").textContent,
  }));
  check("A: empty inventory and sleeping checks refuse politely without charging",
    e1.mats === 3 && e1.used === 0 && e2.focus === null && e2.used === 0 &&
      e3.used === 0 && e3.whistle === 3 && e3.undo === 0 && e4.used === 0 && e4.whistle === 0,
    JSON.stringify({ e1, e2, e3, e4 }));
  check("A: empty-inventory page has zero errors", empty.errors.length === 0, empty.errors.join(" | "));
  await empty.context.close();
}

async function scenarioB(browser) {
  group("B. whistle on level 31 (unreduced): wave, reveal, undo restores sleepers");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 820, height: 580 },
    save: makeSave({ settings: { reduced: false }, current: { mode: "journey", level: 31, moves: [] } }),
    query: "?level=31",
  });
  const before = await page.evaluate(() => {
    const s = window.__session;
    return {
      sleepy: s.state.troupes.filter(t => t.sleepy).map(t => t.id),
      whistle: s.save.helpers.whistle, hand: window.__scene.motion.counts.whistles,
    };
  });
  check("B: level 31 starts with two sleepers and full whistle inventory",
    before.sleepy.length === 2 && before.whistle === 3, JSON.stringify(before));
  /* The sleeper troupe ids come from the board itself - they move whenever
     the generator is retuned. */
  const sleeperIds = before.sleepy.slice().sort((a, b) => a - b);

  await page.click("#hWhistle");
  await page.waitForFunction(() => window.__session.animBusy === true, null, { timeout: 5000 });
  const during = await page.evaluate(() => {
    const s = window.__session;
    return {
      busy: s.animBusy, sleepy: s.state.troupes.filter(t => t.sleepy).length,
      whistle: s.save.helpers.whistle, helpersUsed: s.helpersUsed, undo: s.undoStack.length,
      moves: s.moves, history: s.history.length,
      toast: document.getElementById("toast").textContent,
    };
  });
  check("B: whistle wakes every sleeper, pushes undo and gates input while animating",
    during.busy === true && during.sleepy === 0 && during.whistle === 2 && during.helpersUsed === 1 &&
      during.undo === 1 && during.moves === 0 && during.history === 0 && /Sleepyheads woken/.test(during.toast),
    JSON.stringify(during));
  await waitIdle(page, 60000);
  const after = await page.evaluate((ids) => {
    const s = window.__session, sc = window.__scene;
    const views = ids.map(id => {
      const v = sc.views.troupes.get(id);
      return v ? { sleepy: v.sleepy, blankets: v.blankets.filter(b => b.visible).length, pandas: v.pandas.filter(p => p.visible).length } : null;
    }).filter(Boolean);
    return {
      whistles: sc.motion.counts.whistles, reveals: sc.motion.counts.reveals,
      views, sleepy: s.state.troupes.filter(t => t.sleepy).length,
      toast: document.getElementById("toast").textContent,
      aria: document.getElementById("ariaLive").textContent,
      count: document.getElementById("whistleCount").textContent,
    };
  }, sleeperIds);
  check("B: whistle animation wakes both sleepers together and counts reveals",
    after.whistles === 1 && after.reveals === 2 && after.sleepy === 0 && after.views.length === 2 &&
      after.views.every(v => v.sleepy === false && v.blankets === 0 && v.pandas > 0) &&
      /Sleepyheads woken/.test(after.toast) && /woke every sleepy/i.test(after.aria) && after.count === "2",
    JSON.stringify(after));

  // undo restores the sleepy state without corrupting moves/history
  await page.click("#btnUndo");
  await page.waitForFunction(() => !window.__session.animBusy && window.__session.undoStack.length === 0, null, { timeout: 10000 });
  const undid = await page.evaluate((ids) => {
    const s = window.__session, sc = window.__scene;
    const vs = ids.map(id => sc.views.troupes.get(id));
    return {
      sleepy: s.state.troupes.filter(t => t.sleepy).map(t => t.id).sort((a, b) => a - b),
      moves: s.moves, history: s.history.length, undo: s.undoStack.length,
      helpersUsed: s.helpersUsed, whistle: s.save.helpers.whistle,
      viewsSleepy: vs.map(v => v && v.sleepy),
      blankets: vs.map(v => v && v.blankets.filter(b => b.visible).length),
      undoDisabled: document.getElementById("btnUndo").disabled,
    };
  }, sleeperIds);
  check("B: undo after whistle restores sleepers, views and leaves moves/history intact",
    undid.sleepy.join(",") === sleeperIds.join(",") && undid.moves === 0 && undid.history === 0 && undid.undo === 0 &&
      undid.helpersUsed === 1 && undid.whistle === 2 && undid.viewsSleepy.every(Boolean) &&
      undid.blankets.every(n => n > 0) && undid.undoDisabled === true,
    JSON.stringify(undid));
  check("B: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioC(browser) {
  group("C. tooltips: first encounter order, seen flags, dismiss and move-triggered tip");
  const { context, page, errors } = await openGame(browser, {
    save: makeSave({ settings: { reduced: true }, seenTips: {}, current: { mode: "journey", level: 70, moves: [] } }),
    query: "?level=70",
  });
  await page.waitForFunction(() => !document.getElementById("tooltip").hidden, null, { timeout: 10000 });
  const titles = [];
  const first = await page.evaluate(() => {
    const s = window.__session;
    return {
      title: document.getElementById("tooltipTitle").textContent,
      text: document.getElementById("tooltipText").textContent,
      shown: document.getElementById("tooltip").classList.contains("show"),
      hidden: document.getElementById("tooltip").hidden,
      seen: { ...s.save.seenTips },
      stateJson: JSON.stringify(s.state),
      moves: s.moves,
    };
  });
  const saved1 = await savedSave(page);
  titles.push(first.title);
  check("C: loading a board with new mechanics opens the first tip and marks it seen",
    first.title === "Trios" && /Three pandas roll as one troupe/.test(first.text) &&
      first.shown === true && first.hidden === false && first.seen.trio === true &&
      saved1.seenTips.trio === true && first.moves === 0,
    JSON.stringify(first));
  await page.click("#tooltipOk");
  await page.waitForFunction(() => document.getElementById("tooltip").hidden === true, null, { timeout: 5000 });
  check("C: Got it closes the tip and removes the show class",
    await page.evaluate(() => document.getElementById("tooltip").classList.contains("show") === false));

  const expected = ["Rocks", "Sleepyheads", "Bamboo gates", "Fogged lanterns", "Two rivers"];
  for (const want of expected) {
    const kind = await page.evaluate(() => window.__app.checkTooltips());
    await page.waitForFunction(() => !document.getElementById("tooltip").hidden, null, { timeout: 5000 });
    const got = await page.evaluate(() => document.getElementById("tooltipTitle").textContent);
    titles.push(got);
    if (want !== "Two rivers") {
      await page.click("#tooltipOk");
      await page.waitForFunction(() => document.getElementById("tooltip").hidden === true, null, { timeout: 5000 });
    }
    if (got !== want) break;
    void kind;
  }
  check("C: tooltips fire in the legacy order trio, rocks, sleepy, gates, misty, twin",
    titles.join("|") === ["Trios", ...expected].join("|"), titles.join("|"));
  const savedAll = await savedSave(page);
  check("C: every tip kind is recorded in the saved seenTips map",
    Object.keys(ALL_TIPS).every(k => savedAll.seenTips[k] === true),
    JSON.stringify(savedAll.seenTips));

  // Escape dismisses the tooltip modal (keyboard blocked while modal is open)
  const beforeEsc = await snapshot(page);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("tooltip").hidden === true, null, { timeout: 5000 });
  check("C: Escape dismisses the tooltip modal without touching the board",
    (await snapshot(page)) === beforeEsc);

  // move-triggered tip: unsettle only "twin", make a legal move -> settled check opens it
  await page.evaluate(() => { window.__session.save.seenTips.twin = false; });
  const sol = await page.evaluate(() => window.__session.solution.slice());
  await page.evaluate((id) => window.__session.tryMove(id), sol[0]);
  await waitIdle(page, 60000);
  await page.waitForFunction(() => !document.getElementById("tooltip").hidden, null, { timeout: 10000 });
  const movedTip = await page.evaluate(() => ({
    title: document.getElementById("tooltipTitle").textContent,
    seenTwin: window.__session.save.seenTips.twin,
  }));
  check("C: a move on a playing board runs the tooltip check and shows the newly relevant tip",
    movedTip.title === "Two rivers" && movedTip.seenTwin === true, JSON.stringify(movedTip));
  const savedTwin = await savedSave(page);
  check("C: move-triggered tip is persisted too", savedTwin.seenTips.twin === true);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("tooltip").hidden === true, null, { timeout: 5000 });
  const noMore = await page.evaluate(() => window.__app.checkTooltips());
  check("C: no tooltip fires once all tips are seen", noMore === null &&
    (await page.evaluate(() => document.getElementById("tooltip").hidden === true)));
  check("C: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioD(browser) {
  group("D. journey win: hint star cost, bamboo reward, free replay, half reward, next");
  const { context, page, errors } = await openGame(browser, {
    save: makeSave({ settings: { reduced: true }, bamboo: 120, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=1",
  });
  const sol = await page.evaluate(() => window.__session.solution.slice());
  // one hint -> helpersUsed 1 -> 2 stars
  await page.click("#hHint");
  await page.waitForFunction(() => window.__session.helpersUsed === 1, null, { timeout: 10000 });
  await playSolution(page, sol);
  await page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 10000 });
  const win1 = await page.evaluate(() => {
    const s = window.__session;
    return {
      status: s.state.status, moves: s.moves, stars: document.getElementById("winStars").textContent,
      title: document.getElementById("winTitle").textContent,
      eyebrow: document.getElementById("winEyebrow").textContent,
      text: document.getElementById("winText").textContent,
      next: document.getElementById("winNext").textContent,
      nextDisabled: document.getElementById("winNext").disabled,
      helpersUsed: s.helpersUsed,
      hudBamboo: document.getElementById("bambooGame").textContent,
      hudStars: document.getElementById("starsGame").textContent,
    };
  });
  const saved1 = await savedSave(page);
  check("D: journey win with one hint gives 2 stars, 25 bamboo and the next journey position",
    win1.status === "win" && win1.moves === 4 && win1.stars === "\u2605\u2605\u2606" &&
      win1.title === "Level clear!" && win1.eyebrow === "Level cleared" &&
      /Level 1 cleared in 4 moves/.test(win1.text) && /\+25 bamboo earned/.test(win1.text) &&
      /Exchange it for coins/.test(win1.text) && win1.next === "Next level" && win1.nextDisabled === false &&
      win1.helpersUsed === 1 && win1.hudBamboo === "145" && win1.hudStars === "2" &&
      saved1.stars["1"] === 2 && saved1.unlocked >= 2 &&
      saved1.current && saved1.current.mode === "journey" && saved1.current.level === 2 &&
      Array.isArray(saved1.current.moves) && saved1.current.moves.length === 0 && saved1.bamboo === 145,
    JSON.stringify({ win1, saved: saved1 && { stars: saved1.stars, current: saved1.current, bamboo: saved1.bamboo } }));
  const shot = await page.screenshot({ path: SHOTS + "/02-journey-win.png" });
  check("D: win screenshot non-trivial", shot.length > 15000, shot.length);

  // replay after win: a cleared level restarts free and fresh
  await page.click("#winReplay");
  await page.waitForFunction(() => {
    const s = window.__session, sc = window.__scene;
    return !s.loading && s.level === 1 && s.moves === 0 && s.undoStack.length === 0 &&
      document.getElementById("winDlg").hidden === true && sc.views.troupes.size === s.state.troupes.length &&
      s.helpersUsed === 0;
  }, null, { timeout: 30000 });
  const replay = await page.evaluate(() => {
    const s = window.__session;
    return {
      moves: s.moves, helpersUsed: s.helpersUsed, undo: s.undoStack.length, coins: s.save.coins,
      winHidden: document.getElementById("winDlg").hidden, current: s.save.current,
      stars: s.save.stars["1"], bamboo: s.save.bamboo,
    };
  });
  check("D: Replay after a win restarts fresh for free and keeps the journey position",
    replay.moves === 0 && replay.helpersUsed === 0 && replay.undo === 0 && replay.winHidden === true &&
      replay.current && replay.current.level === 2 && replay.current.moves.length === 0 &&
      replay.stars === 2 && replay.bamboo === 145,
    JSON.stringify(replay));

  // second clear without helpers: 3 stars, repeat half reward
  await playSolution(page, sol);
  await page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 10000 });
  const win2 = await page.evaluate(() => {
    const s = window.__session;
    return {
      stars: document.getElementById("winStars").textContent,
      text: document.getElementById("winText").textContent,
      title: document.getElementById("winTitle").textContent,
      next: document.getElementById("winNext").textContent,
    };
  });
  const saved2 = await savedSave(page);
  check("D: repeating a cleared level with no helpers gives 3 stars and half the bamboo",
    win2.stars === "\u2605\u2605\u2605" && /\+12 bamboo earned/.test(win2.text) &&
      /Half reward - you cleared this level before/.test(win2.text) && win2.title === "Level clear!" &&
      win2.next === "Next level" && saved2.stars["1"] === 3 && saved2.bamboo === 157 &&
      saved2.current && saved2.current.level === 2 && saved2.current.moves.length === 0,
    JSON.stringify({ win2, saved: saved2 && { stars: saved2.stars, bamboo: saved2.bamboo, current: saved2.current } }));

  await page.click("#winNext");
  await waitModeLevel(page, "journey", 2);
  const next = await page.evaluate(() => {
    const s = window.__session, sc = window.__scene;
    return {
      level: s.level, mode: s.mode, moves: s.moves, troupes: s.state.troupes.length,
      left: s.state.rivers.reduce((a, l) => a + l.length, 0),
      label: document.getElementById("levelLabel").textContent,
      place: document.getElementById("placeLabel").textContent,
      hudLeft: document.getElementById("hudLeft").textContent,
      hudMats: document.getElementById("hudMats").textContent,
      hudMoves: document.getElementById("hudMoves").textContent,
      url: location.search,
      viewTroupes: sc.views.troupes.size,
      current: s.save.current,
    };
  });
  check("D: Next level loads level 2 as journey with the saved position in step",
    next.level === 2 && next.mode === "journey" && next.moves === 0 && next.troupes === 6 && next.left === 16 &&
      next.label === "Level 2" && next.place === "Bamboo Hollow" && next.hudLeft === "16" &&
      next.hudMats === "3" && next.hudMoves === "0" && next.url === "?level=2" &&
      next.viewTroupes === 6 && next.current && next.current.level === 2 && next.current.moves.length === 0,
    JSON.stringify(next));
  check("D: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioE(browser) {
  group("E. nightly mode (fixed calendar date): win, reward, streak, journey preserved");
  // 2025-04-01 -> dailyNumber() === 1
  const fixed = new Date(2025, 3, 1, 12, 0, 0).getTime();
  const { context, page, errors } = await openGame(browser, {
    fixedDate: fixed,
    save: makeSave({
      settings: { reduced: true }, bamboo: 120, unlocked: 10, streak: 0, lastNightly: "",
      current: { mode: "journey", level: 5, moves: [] },
    }),
    query: "?level=5",
  });
  const start = await page.evaluate(() => ({
    level: window.__session.level, mode: window.__session.mode,
    daily: ((new Date().getFullYear() * 372 + new Date().getMonth() * 31 + new Date().getDate() * 7) % 100) + 1,
    current: window.__session.save.current,
    label: document.getElementById("levelLabel").textContent,
  }));
  check("E: fixed-date journey level 5 starts normally and records today's nightly number 1",
    start.level === 5 && start.mode === "journey" && start.daily === 1 && start.label === "Level 5" &&
      start.current.mode === "journey" && start.current.level === 5,
    JSON.stringify(start));

  await page.click("#modeNightly");
  await waitModeLevel(page, "nightly", 1);
  const night = await page.evaluate(() => {
    const s = window.__session;
    return {
      mode: s.mode, level: s.level, label: document.getElementById("levelLabel").textContent,
      place: document.getElementById("placeLabel").textContent,
      url: location.search, title: document.title,
      journeyPressed: document.getElementById("modeJourney").getAttribute("aria-pressed"),
      nightlyPressed: document.getElementById("modeNightly").getAttribute("aria-pressed"),
      endlessPressed: document.getElementById("modeEndless").getAttribute("aria-pressed"),
      prevDisabled: document.getElementById("btnPrevLevel").disabled,
      nextDisabled: document.getElementById("btnNextLevel").disabled,
      dockHint: document.getElementById("dockHint").textContent,
      current: s.save.current,
      solution: s.solution.slice(),
    };
  });
  check("E: Nightly button opens today's nightly level without touching the journey position",
    night.mode === "nightly" && night.level === 1 && night.label === "Nightly Lantern" &&
      night.place === "Bamboo Hollow" && /mode=nightly/.test(night.url) && /Nightly Lantern/.test(night.title) &&
      night.journeyPressed === "false" && night.nightlyPressed === "true" && night.endlessPressed === "false" &&
      night.prevDisabled === true && night.nextDisabled === true && /nightly/i.test(night.dockHint) &&
      night.current && night.current.mode === "journey" && night.current.level === 5,
    JSON.stringify(night));

  // move once: nightly progress still must not overwrite SAVE.current
  await page.evaluate((id) => window.__session.tryMove(id), night.solution[0]);
  await waitIdle(page);
  const midSaved = await savedSave(page);
  check("E: moves in nightly mode do not overwrite the journey position",
    midSaved.current && midSaved.current.mode === "journey" && midSaved.current.level === 5 &&
      midSaved.current.moves.length === 0,
    JSON.stringify(midSaved.current));

  await playSolution(page, night.solution, 1);
  await page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 10000 });
  const win = await page.evaluate(() => {
    const s = window.__session;
    return {
      title: document.getElementById("winTitle").textContent,
      stars: document.getElementById("winStars").textContent,
      next: document.getElementById("winNext").textContent,
      text: document.getElementById("winText").textContent,
      streak: s.save.streak, lastNightly: s.save.lastNightly, bamboo: s.save.bamboo,
      current: s.save.current, mode: s.mode,
      hudBamboo: document.getElementById("bambooGame").textContent,
      badge: document.getElementById("streakBadge").textContent,
    };
  });
  const savedWin = await savedSave(page);
  check("E: nightly win pays bamboo, updates streak/lastNightly and names the journey level",
    win.title === "Nightly Lantern complete!" && win.stars === "\u2605\u2605\u2605" &&
      win.next === "Continue journey" && /\+25 bamboo earned in 4 moves/.test(win.text) &&
      /Streak: 1 days/.test(win.text) && /Your journey continues at level 5/.test(win.text) &&
      win.streak === 1 && win.lastNightly === "2025-4-1" && win.bamboo === 145 && win.mode === "nightly" &&
      win.current && win.current.mode === "journey" && win.current.level === 5 &&
      win.current.moves.length === 0 && win.hudBamboo === "145" && /1/.test(win.badge) &&
      savedWin.streak === 1 && savedWin.lastNightly === "2025-4-1" && savedWin.bamboo === 145 &&
      savedWin.current.mode === "journey" && savedWin.current.level === 5,
    JSON.stringify({ win, saved: savedWin && { streak: savedWin.streak, lastNightly: savedWin.lastNightly, bamboo: savedWin.bamboo, current: savedWin.current } }));
  const shot = await page.screenshot({ path: SHOTS + "/03-nightly-win.png" });
  check("E: nightly win screenshot non-trivial", shot.length > 15000, shot.length);

  await page.click("#winNext");
  await waitModeLevel(page, "journey", 5);
  const cont = await page.evaluate(() => ({
    mode: window.__session.mode, level: window.__session.level,
    label: document.getElementById("levelLabel").textContent,
    url: location.search,
    journeyPressed: document.getElementById("modeJourney").getAttribute("aria-pressed"),
    nextDisabled: document.getElementById("btnNextLevel").disabled,
    current: window.__session.save.current,
  }));
  check("E: Continue journey returns to the saved journey level and mode is journey",
    cont.mode === "journey" && cont.level === 5 && cont.label === "Level 5" && cont.url === "?level=5" &&
      cont.journeyPressed === "true" && cont.nextDisabled === false &&
      cont.current.mode === "journey" && cont.current.level === 5,
    JSON.stringify(cont));
  check("E: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioF(browser) {
  group("F. endless mode: start level, win, best, Next, switch back formula");
  const { context, page, errors } = await openGame(browser, {
    save: makeSave({
      settings: { reduced: true }, bamboo: 120, unlocked: 10, endlessBest: 0,
      current: { mode: "journey", level: 5, moves: [] },
    }),
    query: "?mode=endless&level=1",
  });
  const start = await page.evaluate(() => {
    const s = window.__session;
    return {
      mode: s.mode, level: s.level, label: document.getElementById("levelLabel").textContent,
      url: location.search, title: document.title,
      endlessPressed: document.getElementById("modeEndless").getAttribute("aria-pressed"),
      prevDisabled: document.getElementById("btnPrevLevel").disabled,
      nextDisabled: document.getElementById("btnNextLevel").disabled,
      dockHint: document.getElementById("dockHint").textContent,
      current: s.save.current, solution: s.solution.slice(),
    };
  });
  check("F: endless deep link starts at the endless level and marks the mode",
    start.mode === "endless" && start.level === 1 && start.label === "Endless 1" &&
      start.url === "?mode=endless&level=1" && /Endless 1/.test(start.title) &&
      start.endlessPressed === "true" && start.prevDisabled === true && start.nextDisabled === true &&
      /endless/i.test(start.dockHint) && start.current.mode === "journey" && start.current.level === 5,
    JSON.stringify(start));

  await page.evaluate((id) => window.__session.tryMove(id), start.solution[0]);
  await waitIdle(page);
  const midSaved = await savedSave(page);
  check("F: moves in endless mode do not overwrite the journey position",
    midSaved.current && midSaved.current.mode === "journey" && midSaved.current.level === 5 &&
      midSaved.current.moves.length === 0,
    JSON.stringify(midSaved.current));

  await playSolution(page, start.solution, 1);
  await page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 10000 });
  const win = await page.evaluate(() => {
    const s = window.__session;
    return {
      title: document.getElementById("winTitle").textContent,
      eyebrow: document.getElementById("winEyebrow").textContent,
      stars: document.getElementById("winStars").textContent,
      next: document.getElementById("winNext").textContent,
      nextDisabled: document.getElementById("winNext").disabled,
      text: document.getElementById("winText").textContent,
      best: s.save.endlessBest, bamboo: s.save.bamboo, current: s.save.current, mode: s.mode,
    };
  });
  const savedWin = await savedSave(page);
  check("F: endless win records endlessBest, pays first-clear bamboo and offers Next level",
    win.title === "Endless level clear!" && win.eyebrow === "Endless run" && win.stars === "\u2605\u2605\u2605" &&
      win.next === "Next level" && win.nextDisabled === false &&
      /\+25 bamboo earned in 4 moves/.test(win.text) && win.best === 1 && win.bamboo === 145 &&
      win.current && win.current.mode === "journey" && win.current.level === 5 &&
      win.mode === "endless" && savedWin.endlessBest === 1 && savedWin.bamboo === 145 &&
      savedWin.current.mode === "journey" && savedWin.current.level === 5,
    JSON.stringify({ win, saved: savedWin && { best: savedWin.endlessBest, bamboo: savedWin.bamboo, current: savedWin.current } }));

  await page.click("#winNext");
  await waitModeLevel(page, "endless", 2);
  const nxt = await page.evaluate(() => ({
    mode: window.__session.mode, level: window.__session.level,
    label: document.getElementById("levelLabel").textContent,
    url: location.search, current: window.__session.save.current,
  }));
  check("F: endless Next level advances within endless mode",
    nxt.mode === "endless" && nxt.level === 2 && nxt.label === "Endless 2" &&
      nxt.url === "?mode=endless&level=2" && nxt.current.level === 5,
    JSON.stringify(nxt));

  // switching back to journey and then Endless starts from 21 + (endlessBest % 80)
  await page.click("#modeJourney");
  await waitModeLevel(page, "journey", 5);
  await page.click("#modeEndless");
  const expectStart = 21 + (1 % 80);
  await waitModeLevel(page, "endless", expectStart);
  const restart = await page.evaluate(() => {
    const s = window.__session;
    return {
      mode: s.mode, level: s.level, label: document.getElementById("levelLabel").textContent,
      url: location.search, current: s.save.current,
    };
  });
  check("F: re-entering endless starts at 21 + (endlessBest % 80) and journey stays intact",
    restart.mode === "endless" && restart.level === expectStart &&
      restart.label === "Endless " + expectStart &&
      restart.url === "?mode=endless&level=" + expectStart &&
      restart.current.mode === "journey" && restart.current.level === 5,
    JSON.stringify({ restart, expectStart }));
  check("F: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioG(browser) {
  group("G. restart charge: confirm dialog, keep playing, pay, refusal, cleared free");
  const { context, page, errors } = await openGame(browser, {
    save: makeSave({ settings: { reduced: true }, coins: 100, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=1",
  });
  const start = await snapshot(page);
  const sol = await page.evaluate(() => window.__session.solution.slice());
  const initial = await page.evaluate(() => ({
    label: document.getElementById("btnRestart").textContent,
    disabled: document.getElementById("btnRestart").disabled,
  }));
  check("G: restart at 0 moves is free and labelled Restart",
    initial.label === "Restart" && initial.disabled === false, JSON.stringify(initial));

  await page.evaluate((id) => window.__session.tryMove(id), sol[0]);
  await waitIdle(page);
  const afterMove = await page.evaluate(() => ({
    label: document.getElementById("btnRestart").textContent,
    moves: window.__session.moves,
  }));
  check("G: after a move on an uncleared level the button shows the 25-coin charge",
    afterMove.label === "Restart (25 coins)" && afterMove.moves === 1, JSON.stringify(afterMove));

  const stateAfterMove = await snapshot(page);
  await page.click("#btnRestart");
  await page.waitForFunction(() => !document.getElementById("restartDlg").hidden, null, { timeout: 8000 });
  const dlg = await page.evaluate(() => ({
    title: document.getElementById("restartTitle").textContent,
    msg: document.getElementById("restartMsg").textContent,
    shown: document.getElementById("restartDlg").classList.contains("show"),
    moves: window.__session.moves,
  }));
  check("G: asking to restart an uncleared level after a move opens the confirm dialog",
    /Restart for 25 coins\?/.test(dlg.title) && /25/.test(dlg.msg) && /100/.test(dlg.msg) &&
      dlg.shown === true && dlg.moves === 1,
    JSON.stringify(dlg));
  await page.click("#restartNo");
  await page.waitForFunction(() => document.getElementById("restartDlg").hidden === true, null, { timeout: 5000 });
  const kept = await page.evaluate(() => ({
    coins: window.__session.save.coins, moves: window.__session.moves,
    close: document.getElementById("restartDlg").classList.contains("show"),
  }));
  check("G: Keep playing closes the dialog and keeps state and coins",
    kept.coins === 100 && kept.moves === 1 && kept.close === false && (await snapshot(page)) === stateAfterMove,
    JSON.stringify(kept));

  await page.click("#btnRestart");
  await page.waitForFunction(() => !document.getElementById("restartDlg").hidden, null, { timeout: 8000 });
  await page.click("#restartYes");
  await page.waitForFunction(() => {
    const s = window.__session;
    return !s.loading && !s.animBusy && s.moves === 0 && s.undoStack.length === 0 &&
      document.getElementById("restartDlg").hidden === true;
  }, null, { timeout: 15000 });
  const paid = await page.evaluate(() => {
    const s = window.__session;
    return {
      coins: s.save.coins, moves: s.moves, helpersUsed: s.helpersUsed, undo: s.undoStack.length,
      current: s.save.current, toast: document.getElementById("toast").textContent,
      label: document.getElementById("btnRestart").textContent,
    };
  });
  const savedPaid = await savedSave(page);
  check("G: confirming charges 25 coins, restarts fresh and clears the saved moves",
    paid.coins === 75 && paid.moves === 0 && paid.undo === 0 && paid.helpersUsed === 0 &&
      /-25 coins/.test(paid.toast) && paid.label === "Restart" &&
      paid.current && paid.current.level === 1 && paid.current.moves.length === 0 &&
      savedPaid.coins === 75 && (await snapshot(page)) === start,
    JSON.stringify({ paid, savedCoins: savedPaid.coins }));

  // too few coins: refuses without dialog or charge
  await page.evaluate(() => {
    const s = window.__session;
    s.save.coins = 5;
    s.emit("state");
  });
  await page.evaluate((id) => window.__session.tryMove(id), sol[0]);
  await waitIdle(page);
  const statePoor = await snapshot(page);
  await page.click("#btnRestart");
  await waitToast(page, "Restarting costs 25 coins");
  const poor = await page.evaluate(() => ({
    coins: window.__session.save.coins, moves: window.__session.moves,
    dialogHidden: document.getElementById("restartDlg").hidden,
    toast: document.getElementById("toast").textContent,
  }));
  check("G: a player who cannot afford the restart is told and nothing is charged",
    poor.coins === 5 && poor.moves === 1 && poor.dialogHidden === true &&
      /Restarting costs 25 coins - you have 5/.test(poor.toast) && (await snapshot(page)) === statePoor,
    JSON.stringify(poor));

  // cleared level: free immediate restart
  await page.evaluate(() => {
    const s = window.__session;
    s.save.stars[1] = 3;
    s.emit("state");
  });
  const clearedLabel = await page.evaluate(() => document.getElementById("btnRestart").textContent);
  await page.click("#btnRestart");
  await page.waitForFunction(() => {
    const s = window.__session;
    return !s.loading && !s.animBusy && s.moves === 0 && s.undoStack.length === 0;
  }, null, { timeout: 15000 });
  const free = await page.evaluate(() => ({
    coins: window.__session.save.coins, moves: window.__session.moves,
    movesSaved: window.__session.save.current.moves.length,
  }));
  check("G: a cleared level restarts for free without a dialog",
    clearedLabel === "Restart" && free.coins === 5 && free.moves === 0 && free.movesSaved === 0,
    JSON.stringify({ clearedLabel, free }));
  check("G: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioH(browser) {
  group("H. autosave/resume: journey position, undo after reload, fresh restart clears");
  const { context, page, errors } = await openGame(browser, {
    save: makeSave({ settings: { reduced: true }, coins: 100, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=1",
  });
  const start = await snapshot(page);
  const sol = await page.evaluate(() => window.__session.solution.slice());
  await page.evaluate((id) => window.__session.tryMove(id), sol[0]);
  await waitIdle(page);
  const snap1 = await snapshot(page);
  await page.evaluate((id) => window.__session.tryMove(id), sol[1]);
  await waitIdle(page);
  const snap2 = await snapshot(page);
  const saved2 = await savedSave(page);
  check("H: each journey move persists current level + history",
    saved2.current && saved2.current.mode === "journey" && saved2.current.level === 1 &&
      saved2.current.moves.join(",") === sol.slice(0, 2).join(",") &&
      (await page.evaluate(() => document.getElementById("hudMoves").textContent)) === "2",
    JSON.stringify(saved2.current));

  // reload with no query: the title screen opens; Play resumes the journey from save.current
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => {
    const app = window.__app;
    return app && app.screens && app.screen === "titleScreen" &&
      document.getElementById("titleScreen").classList.contains("active");
  }, null, { timeout: 60000 });
  const titleBoot = await page.evaluate(() => ({
    active: document.getElementById("titleScreen").classList.contains("active"),
    gameActive: document.getElementById("gameScreen").classList.contains("active"),
    url: location.search, ready: window.__app.ready,
  }));
  await page.evaluate(() => document.getElementById("btnPlay").click());
  await page.waitForFunction(() => {
    const s = window.__session, app = window.__app;
    return app && app.ready && app.loaded && s && !s.loading && s.state && s.moves === 2 &&
      window.__scene && window.__scene.ready && window.__scene.views.troupes.size === s.state.troupes.length;
  }, null, { timeout: 60000 });
  await page.waitForTimeout(150);
  const resumed = await page.evaluate(() => {
    const s = window.__session;
    return {
      level: s.level, mode: s.mode, moves: s.moves, history: s.history.slice(),
      undo: s.undoStack.length, url: location.search,
      hudMoves: document.getElementById("hudMoves").textContent,
      undoDisabled: document.getElementById("btnUndo").disabled,
      current: s.save.current,
    };
  });
  check("H: reloading with no query opens the title, and Play resumes the journey level with its saved moves",
    titleBoot.active === true && titleBoot.gameActive === false && titleBoot.url === "" && titleBoot.ready === false &&
      resumed.level === 1 && resumed.mode === "journey" && resumed.moves === 2 &&
      resumed.history.join(",") === sol.slice(0, 2).join(",") && resumed.undo === 2 &&
      resumed.url === "?level=1" && resumed.hudMoves === "2" && resumed.undoDisabled === false &&
      resumed.current.moves.join(",") === sol.slice(0, 2).join(",") &&
      (await snapshot(page)) === snap2,
    JSON.stringify({ titleBoot, resumed }));

  // rebuilt undo stack works after resume
  await page.click("#btnUndo");
  await page.waitForFunction(() => window.__session.moves === 1 && !window.__session.animBusy, null, { timeout: 10000 });
  const undone = await page.evaluate(() => {
    const s = window.__session;
    return { moves: s.moves, history: s.history.join(","), undo: s.undoStack.length, current: s.save.current };
  });
  const savedUndo = await savedSave(page);
  check("H: undo after resume restores the prior state and persists the shorter history",
    undone.moves === 1 && undone.history === String(sol[0]) && undone.undo === 1 &&
      undone.current.moves.join(",") === String(sol[0]) &&
      savedUndo.current.moves.join(",") === String(sol[0]) && (await snapshot(page)) === snap1,
    JSON.stringify({ undone, saved: savedUndo.current }));

  // fresh restart clears the saved move list instead of replaying it
  await page.click("#btnRestart");
  await page.waitForFunction(() => !document.getElementById("restartDlg").hidden, null, { timeout: 8000 });
  await page.click("#restartYes");
  await page.waitForFunction(() => {
    const s = window.__session;
    return !s.loading && !s.animBusy && s.moves === 0 && s.undoStack.length === 0 &&
      document.getElementById("restartDlg").hidden === true;
  }, null, { timeout: 15000 });
  const fresh = await page.evaluate(() => {
    const s = window.__session;
    return { moves: s.moves, undo: s.undoStack.length, current: s.save.current };
  });
  const savedFresh = await savedSave(page);
  check("H: fresh restart clears saved moves so a reload does not replay them",
    fresh.moves === 0 && fresh.undo === 0 && fresh.current.moves.length === 0 &&
      savedFresh.current.moves.length === 0 && (await snapshot(page)) === start,
    JSON.stringify({ fresh, saved: savedFresh.current }));

  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => {
    const app = window.__app;
    return app && app.screens && app.screen === "titleScreen";
  }, null, { timeout: 60000 });
  await page.evaluate(() => document.getElementById("btnPlay").click());
  await page.waitForFunction(() => {
    const s = window.__session, app = window.__app;
    return app && app.ready && app.loaded && s && !s.loading && s.state && s.moves === 0 &&
      window.__scene && window.__scene.ready && window.__scene.views.troupes.size === s.state.troupes.length;
  }, null, { timeout: 60000 });
  await page.waitForTimeout(150);
  const reloaded = await page.evaluate(() => ({
    level: window.__session.level, moves: window.__session.moves, undo: window.__session.undoStack.length,
    state: JSON.stringify(window.__session.state),
  }));
  check("H: reloading after a fresh restart (title -> Play) starts the level clean",
    reloaded.level === 1 && reloaded.moves === 0 && reloaded.undo === 0 && reloaded.state === start,
    JSON.stringify({ level: reloaded.level, moves: reloaded.moves, undo: reloaded.undo }));
  check("H: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioI(browser) {
  group("I. audio: gesture unlock, buses, event sounds and muted settings");
  const { context, page, errors } = await openGame(browser, {
    fakeAudio: true,
    save: makeSave({ settings: { reduced: true, music: true, sound: true }, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=1",
  });
  const pre = await page.evaluate(() => ({
    ctx: window.__audio && window.__audio.ctx ? true : false,
    contexts: window.__fakeAudio.contexts,
  }));
  check("I: AudioSys stays uninitialised until the first user gesture", pre.ctx === false, JSON.stringify(pre));

  const sol = await page.evaluate(() => window.__session.solution.slice());
  await clickHead(page, sol[0]);
  await waitIdle(page);
  const on = await page.evaluate(() => {
    const a = window.__audio, f = window.__fakeAudio;
    return {
      ctx: !!a.ctx, contexts: f.contexts, resumes: f.resumes,
      musicGain: a.musicGain ? a.musicGain.gain.value : null,
      sfxGain: a.sfxGain ? a.sfxGain.gain.value : null,
      master: a.master ? a.master.gain.value : null,
      oscillators: f.oscillators, bufferSources: f.bufferSources,
      moves: window.__session.moves,
      gainValues: f.gains.map(g => g.value),
    };
  });
  check("I: pointer gesture unlocks the AudioContext and a move plays music + event sounds",
    on.ctx === true && on.contexts > pre.contexts && on.resumes >= 1 && on.musicGain === 0.5 && on.sfxGain === 0.9 &&
      on.master === 0.9 && on.oscillators >= 4 && on.bufferSources >= 1 && on.moves === 1 &&
      on.gainValues.includes(0.9) && on.gainValues.includes(0.5),
    JSON.stringify({ pre, on }));

  // both switches off: buses zero and no new nodes for direct calls or a move
  await page.evaluate(() => {
    const a = window.__audio;
    a.stopMusic();
    a.save.settings.music = false;
    a.save.settings.sound = false;
    a.applySettings();
    window.__fakeAudio.oscillators = 0;
    window.__fakeAudio.bufferSources = 0;
  });
  const silent = await page.evaluate(async () => {
    const a = window.__audio;
    const before = { o: window.__fakeAudio.oscillators, b: window.__fakeAudio.bufferSources };
    a.tone(330, 0.1, "sine", 0.2);
    a.chime(1); a.boop(); a.whoosh(); a.cheer(); a.win();
    const direct = {
      o: window.__fakeAudio.oscillators - before.o,
      b: window.__fakeAudio.bufferSources - before.b,
      music: a.musicGain.gain.value, sfx: a.sfxGain.gain.value,
    };
    window.__session.tryMove(3);
    return direct;
  });
  await waitIdle(page);
  const silentAfterMove = await page.evaluate(() => ({
    moves: window.__session.moves,
    o: window.__fakeAudio.oscillators,
    b: window.__fakeAudio.bufferSources,
  }));
  check("I: with music and sound off nothing is played and both buses are muted",
    silent.o === 0 && silent.b === 0 && silent.music === 0 && silent.sfx === 0 &&
      silentAfterMove.moves === 2 && silentAfterMove.o === 0 && silentAfterMove.b === 0,
    JSON.stringify({ silent, silentAfterMove }));

  // sound effects on, music off: sfx nodes play, music loop stays silent
  const sfxOnly = await page.evaluate(async () => {
    const a = window.__audio;
    a.save.settings.music = false;
    a.save.settings.sound = true;
    a.applySettings();
    window.__fakeAudio.oscillators = 0;
    window.__fakeAudio.bufferSources = 0;
    a.chime(2);
    const chimeO = window.__fakeAudio.oscillators;
    a.boop();
    a.win();
    const afterSfx = window.__fakeAudio.oscillators;
    a.stopMusic();
    a.startMusic();
    await new Promise(r => setTimeout(r, 120));
    const musicWhileOff = window.__fakeAudio.oscillators - afterSfx;
    a.stopMusic();
    return {
      chimeO, afterSfx,
      musicWhileOff,
      music: a.musicGain.gain.value, sfx: a.sfxGain.gain.value,
      b: window.__fakeAudio.bufferSources,
    };
  });
  check("I: sound-only mode plays SFX on the live bus while the music loop stays silent",
    sfxOnly.chimeO === 2 && sfxOnly.afterSfx === 9 && sfxOnly.musicWhileOff === 0 &&
      sfxOnly.music === 0 && sfxOnly.sfx === 0.9 && sfxOnly.b === 0,
    JSON.stringify(sfxOnly));
  check("I: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  const scenarios = [scenarioA, scenarioB, scenarioC, scenarioD, scenarioE, scenarioF, scenarioG, scenarioH, scenarioI];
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
