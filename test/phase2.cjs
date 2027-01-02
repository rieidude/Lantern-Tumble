// Phase 2 browser tests: the motion & FX director (troupe hops, lantern pops,
// rejects, reveal, gate open, river lanes and the win cascade) in GameScene.
// Requires Playwright (e.g. NODE_PATH=/tmp/pwrun/node_modules) and a static
// server for the repo root on http://localhost:8123:
//   python3 -m http.server 8123 --directory . &
//   NODE_PATH=/tmp/pwrun/node_modules node test/phase2.cjs
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.env.GAME_URL || process.env.V2_URL || "http://localhost:8123/";
const SHOTS = process.env.V2_SHOTS || "/tmp/v2-phase2";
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
    settings: { music: true, sound: true, vibrate: true, confirm: false, largeSym: false, reduced: false, customPanda: false },
    streak: 0, lastNightly: "",
    seenTips: { trio: true, rocks: true, sleepy: true, gates: true, misty: true, twin: true },
    current: { mode: "journey", level: 1, moves: [] },
    endlessBest: 0, savedAt: 1,
  };
  return { ...base, ...over, settings: { ...base.settings, ...(over.settings || {}) } };
}

async function openGame(browser, opts = {}) {
  const { viewport = { width: 800, height: 560 }, dpr = 1, save = null, level = 1 } = opts;
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  await context.addInitScript(({ key, data }) => {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch (e) {}
  }, { key: SAVE_KEY, data: save || makeSave({ current: { mode: "journey", level, moves: [] } }) });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errors.push("console: " + m.text());
  });
  await page.goto(BASE + "?level=" + level, { waitUntil: "load" });
  await page.waitForFunction(
    () => window.__app && window.__app.ready && window.__app.loaded && window.__scene && window.__scene.ready &&
      window.__session && window.__session.state && !window.__session.loading,
    null, { timeout: 60000 }
  );
  await page.waitForTimeout(250);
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

async function waitIdle(page, timeout = 90000) {
  await page.waitForFunction(() => window.__session && !window.__session.animBusy && !window.__session.loading, null, { timeout });
}

async function stateSnapshot(page) {
  return page.evaluate(() => {
    const sc = window.__scene, m = sc.motion, se = window.__session, st = se.state;
    return {
      moves: se.moves, hist: se.history.slice(), status: st.status,
      left: st.rivers.reduce((a, l) => a + l.length, 0),
      troupes: st.troupes.length, sleepy: st.troupes.filter(t => t.sleepy).map(t => t.id),
      mats: st.mats.map(x => ({ id: x.troupeId, carried: x.carried })),
      gates: st.gates.map(g => ({ q: g.q, r: g.r, open: g.open })),
      viewTroupes: sc.views.troupes.size, viewMats: sc.views.mats.length,
      viewGates: sc.views.gates.map(v => ({ q: v.g.q, r: v.g.r, open: v.g.open, textVisible: v.text.visible })),
      viewRocks: sc.views.rocks.length,
      lanes: sc.riverLanes.map(l => ({
        li: l.li, q: l.queue.length, imgs: l.imgs.length, front: l.queue[0], entry: l.entry.colour,
        entryImg: !!l.entry.img, glowTint: l.glow.tintTopLeft, fx: Math.round(l.fx),
      })),
      riverFronts: sc.riverFronts.map(f => f.colour),
      counts: { ...m.counts },
      lastMove: m.lastMove ? { ...m.lastMove, events: m.lastMove.events.slice() } : null,
      winCascade: m.winCascadeActive,
      lastCascade: m.lastCascade ? { ...m.lastCascade } : null,
      winHidden: document.getElementById("winDlg").hidden,
      fxKids: sc.layers.fx.list.length,
      ambientKids: sc.layers.ambient.list.length,
      tweens: sc.tweens.getTweens().length,
      W: sc.W, H: sc.H, R: sc.layout.R, layoutW: sc.layout.W,
      reduced: sc.reducedMotion(),
      emitters: m.emitters ? Object.fromEntries(Object.keys(m.emitters).map(k => [k, !!m.emitters[k]])) : null,
      fxTex: ["fx_ring", "fx_star", "fx_star4", "fx_dust", "fx_petal"].map(k => [k, sc.textures.exists(k)]),
    };
  });
}

/* ============================ scenarios ============================ */

async function scenarioA(browser) {
  group("A. unreduced boot: FX textures, emitters, river lanes, ambient");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 800, height: 560 }, dpr: 1, level: 1,
    save: makeSave({ settings: { reduced: false }, current: { mode: "journey", level: 1, moves: [] } }),
  });
  const s = await stateSnapshot(page);
  check("A: boots clean on level 1 unreduced", errors.length === 0 && s.reduced === false && s.moves === 0 && s.left === 10, errors.join(" | "));
  check("A: all five white FX textures are baked",
    s.fxTex.length === 5 && s.fxTex.every(([, ok]) => ok), JSON.stringify(s.fxTex));
  check("A: six emitters built (burst/stars/dust/trail/confetti/riverSparkles)",
    !!s.emitters && s.emitters.burst && s.emitters.stars && s.emitters.dust && s.emitters.trail &&
      s.emitters.confetti && s.emitters.riverSparkles,
    JSON.stringify(s.emitters));
  check("A: fx layer holds fxG + 5 emitters; ambient holds fireflies + river sparkles",
    s.fxKids === 6 && s.ambientKids === 2, JSON.stringify({ fx: s.fxKids, amb: s.ambientKids }));
  check("A: river lane built with 10 queued lanterns, 5 visible, NEXT entry matching the front",
    s.lanes.length === 1 && s.lanes[0].q === 10 && s.lanes[0].imgs === 5 &&
      s.lanes[0].entry === s.lanes[0].front && s.lanes[0].entryImg === true &&
      s.riverFronts.length === 1 && s.riverFronts[0] === s.lanes[0].front &&
      s.lanes[0].glowTint > 0 && s.lanes[0].fx > 0,
    JSON.stringify(s.lanes));
  check("A: ambient idle tweens running, motion counters start at zero, no cascade",
    s.tweens > 0 && s.counts.moves === 0 && s.counts.hops === 0 && s.counts.winCascades === 0 &&
      s.winCascade === false && s.lastCascade === null && s.winHidden === true,
    JSON.stringify({ tweens: s.tweens, counts: s.counts }));
  const shot = await page.screenshot({ path: SHOTS + "/01-fx-idle.png" });
  check("A: unreduced idle screenshot non-trivial", shot.length > 25000, shot.length);
  check("A: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioB(browser) {
  group("B. unreduced move choreography: hops, flight, lantern pops, busy gate");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 800, height: 560 }, dpr: 1, level: 1,
    save: makeSave({ settings: { reduced: false }, current: { mode: "journey", level: 1, moves: [] } }),
  });
  const sol = await page.evaluate(() => window.__session.solution.slice());
  check("B: level 1 solution is [1,3,2,4]", sol.join(",") === "1,3,2,4", JSON.stringify(sol));

  const p = await headPixel(page, sol[0]);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
  const during = await page.evaluate((nextId) => {
    const sc = window.__scene, m = sc.motion, se = window.__session;
    const view = sc.views.troupes.get(se.history[se.history.length - 1]);
    const gate = se.tryMove(nextId);
    return {
      busy: se.animBusy, moves: se.moves,
      counts: { ...m.counts }, lastMove: m.lastMove ? { ...m.lastMove, events: m.lastMove.events.slice() } : null,
      inFx: !!(view && sc.layers.fx.list.includes(view.cont)),
      inDyn: !!(view && sc.dynTroupes.list.includes(view.cont)),
      arrowHidden: !!(view && !view.arrowG.visible),
      previewActive: sc.previewActive,
      tweens: sc.tweens.getTweens().length,
      gate,
      winHidden: document.getElementById("winDlg").hidden,
    };
  }, sol[1]);
  check("B: click starts the unreduced hop chain and gates input",
    during.busy === true && during.moves === 1 && during.counts.moves === 1 && during.counts.hops === 2 &&
      during.counts.lands === 0 &&
      during.gate && during.gate.ok === false && during.gate.reason === "busy" &&
      during.tweens > 0 && during.winHidden === true,
    JSON.stringify({ busy: during.busy, counts: during.counts, gate: during.gate, tweens: during.tweens }));
  check("B: lastMove records roll/land/collect/depart and 2 planned hops",
    during.lastMove && during.lastMove.id === sol[0] && during.lastMove.hops === 2 &&
      ["roll", "land", "collect", "depart"].every(t => during.lastMove.events.includes(t)),
    JSON.stringify(during.lastMove));
  check("B: troupe container is handed to the FX layer for its flight; preview cleared",
    during.inFx === true && during.inDyn === false && during.arrowHidden === true && during.previewActive === false,
    JSON.stringify({ inFx: during.inFx, inDyn: during.inDyn, arrow: during.arrowHidden, pv: during.previewActive }));

  await waitIdle(page, 90000);
  let s = await stateSnapshot(page);
  check("B: choreography completes and lands with the full counter set",
    s.moves === 1 && s.hist.join(",") === String(sol[0]) && s.status === "playing" && s.left === 8 &&
      s.counts.moves === 1 && s.counts.hops === 2 && s.counts.lands === 1 &&
      s.counts.pops === 2 && s.counts.departures === 1 && s.counts.pipPops >= 2 &&
      s.counts.winCascades === 0 && s.winCascade === false,
    JSON.stringify({ moves: s.moves, left: s.left, counts: s.counts }));
  check("B: lastMove popped 2 lanterns and 2 pips; pulsePips added new progress pips",
    s.lastMove && s.lastMove.pops === 2 && s.lastMove.pips === 2 && s.counts.pipPops === 4,
    JSON.stringify({ lastMove: s.lastMove, pipPops: s.counts.pipPops }));
  check("B: post-move views and river lane match the new board state",
    s.viewTroupes === s.troupes && s.viewMats === 3 && s.troupes === 3 &&
      s.lanes.length === 1 && s.lanes[0].q === 8 && s.lanes[0].imgs === 5 &&
      s.lanes[0].entry === s.lanes[0].front && s.riverFronts[0] === s.lanes[0].front,
    JSON.stringify({ troupes: s.troupes, vt: s.viewTroupes, lanes: s.lanes }));
  // transient FX sprites self-destroy once tweens finish
  await page.waitForFunction(() => window.__scene.layers.fx.list.length === 6, null, { timeout: 45000 }).catch(() => {});
  const settled = await stateSnapshot(page);
  check("B: transient FX sprites self-clean back to fxG + 5 emitters",
    settled.fxKids === 6, "fxKids=" + settled.fxKids);
  check("B: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioC(browser) {
  group("C. unreduced reject visuals, reveal, gateOpen (level 31)");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 880, height: 620 }, dpr: 1, level: 31,
    save: makeSave({ settings: { reduced: false }, current: { mode: "journey", level: 31, moves: [] } }),
  });
  const boot = await stateSnapshot(page);
  /* The board facts come from the game itself and from a simulation of the
     solution with the engine, so a generator retune cannot invalidate this
     scenario (DIFFICULTY_200_PLAN.md §6). */
  const facts = await page.evaluate(async () => {
    const eng = await import(location.origin + "/src/engine/index.js");
    const st = window.__session.state;
    const blocked = st.troupes.filter((t) => eng.blockedReason(st, t) && !t.sleepy).map((t) => t.id);
    const sleepy = st.troupes.filter((t) => t.sleepy).map((t) => t.id);
    let sim = eng.cloneState(st);
    const steps = [];
    for (const id of window.__session.solution.slice(0, 3)) {
      const res = eng.applyMove(sim, id);
      sim = res.state;
      const c = (t) => res.events.filter((e) => e.type === t).length;
      steps.push({
        id, pops: c("collect"), reveals: c("reveal"), departures: c("depart"), gates: c("gateOpen"),
        left: sim.rivers.reduce((a, l) => a + l.length, 0),
        sleepy: sim.troupes.filter((t) => t.sleepy).map((t) => t.id),
      });
    }
    return { blocked, sleepy, steps, solution: window.__session.solution.slice(), troupes: st.troupes.length };
  });
  check("C: level 31 boots with 2 sleepers, 1 closed gate and a full troupe count",
    errors.length === 0 && boot.troupes === facts.troupes && boot.sleepy.join(",") === facts.sleepy.join(",") &&
      boot.sleepy.length === 2 && boot.gates.length === 1 && boot.gates[0].open === false &&
      boot.viewGates.length === 1 && boot.viewGates[0].textVisible === true && boot.reduced === false,
    JSON.stringify({ troupes: boot.troupes, sleepy: boot.sleepy, gates: boot.gates, vg: boot.viewGates }));

  // blocked reject (a troupe whose own facing step is blocked on this board)
  const blockedId = facts.blocked[0];
  await clickHead(page, blockedId);
  await page.waitForFunction((id) => window.__scene.lastReject && window.__scene.lastReject.reason === "blocked" &&
    window.__scene.lastReject.troupeId === id, blockedId, { timeout: 10000 });
  let rej = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion, se = window.__session;
    return {
      reason: sc.lastReject.reason, troupeId: sc.lastReject.troupeId, moves: se.moves, busy: se.animBusy,
      bumps: m.counts.bumps, fxKids: sc.layers.fx.list.length, tweens: sc.tweens.getTweens().length,
    };
  });
  check("C: blocked tap bumps without moving and spawns blocker FX",
    rej.reason === "blocked" && rej.troupeId === blockedId && rej.moves === 0 && rej.busy === false &&
      rej.bumps === 1 && rej.fxKids > 6 && rej.tweens > 0,
    JSON.stringify(rej));

  // sleepy reject (a sleeping troupe)
  const sleepyId = facts.sleepy[0];
  await clickHead(page, sleepyId);
  await page.waitForFunction((id) => window.__scene.lastReject && window.__scene.lastReject.reason === "sleepy" &&
    window.__scene.lastReject.troupeId === id, sleepyId, { timeout: 10000 });
  rej = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion, se = window.__session;
    return {
      reason: sc.lastReject.reason, troupeId: sc.lastReject.troupeId, moves: se.moves, busy: se.animBusy,
      bumps: m.counts.bumps, fxKids: sc.layers.fx.list.length, tweens: sc.tweens.getTweens().length,
      ev: (sc.lastReject.events || []).map(e => e.type), sleepy: se.state.troupes.filter(t => t.sleepy).map(t => t.id),
    };
  });
  check("C: sleepy tap plays the z-z-z shake and keeps the sleeper asleep",
    rej.reason === "sleepy" && rej.troupeId === sleepyId && rej.moves === 0 && rej.busy === false &&
      rej.bumps === 2 && rej.fxKids > 6 && rej.tweens > 0 &&
      rej.ev.join(",") === "sleepy" && rej.sleepy.join(",") === facts.sleepy.join(","),
    JSON.stringify(rej));

  // synthetic noMat reject exercises the mat-ring pulse path without a real board trap
  const noMat = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion, se = window.__session;
    se.emit("reject", { troupeId: 6, reason: "noMat", events: [{ type: "noMat", troupeId: 6 }] });
    return {
      reason: sc.lastReject.reason, bumps: m.counts.bumps, moves: se.moves,
      fxKids: sc.layers.fx.list.length, tweens: sc.tweens.getTweens().length,
    };
  });
  check("C: noMat reject pulses every mat and bumps the counter",
    noMat.reason === "noMat" && noMat.bumps === 3 && noMat.moves === 0 &&
      noMat.fxKids > 6 && noMat.tweens > 0,
    JSON.stringify(noMat));
  await page.waitForFunction(() => window.__scene.layers.fx.list.length === 6, null, { timeout: 45000 }).catch(() => {});

  // step 1 (the first solution move) reveals the sleeper next to it
  const step1 = facts.steps[0];
  let t0 = Date.now();
  await page.evaluate((id) => window.__session.tryMove(id), step1.id);
  await waitIdle(page, 120000);
  let s = await stateSnapshot(page);
  const step1Wall = Date.now() - t0;
  check("C: step 1 spins through its reveal + pops + departure",
    s.moves === 1 && s.hist.join(",") === String(step1.id) && s.left === step1.left &&
      s.counts.hops > 0 && s.counts.lands === 1 && s.counts.reveals === step1.reveals &&
      s.counts.pops === step1.pops && s.counts.departures === step1.departures &&
      s.lastMove && s.lastMove.events.filter(t => t === "reveal").length === step1.reveals,
    JSON.stringify({ wall: step1Wall, counts: s.counts, left: s.left, ev: s.lastMove && s.lastMove.events }));
  check("C: the revealed sleeper is awake in state and in the rebuilt views",
    s.sleepy.length === step1.sleepy.length && s.viewTroupes === s.troupes && s.troupes === facts.troupes - 1 &&
      s.lanes[0].q === step1.left && s.lanes[0].imgs === 5,
    JSON.stringify({ sleepy: s.sleepy, troupes: s.troupes, vt: s.viewTroupes, lane: s.lanes[0] }));

  // step 2 and step 3 (the next two solution moves - the third opens the gate)
  const step2 = facts.steps[1], step3 = facts.steps[2];
  await page.evaluate((id) => window.__session.tryMove(id), step2.id);
  await waitIdle(page, 120000);
  await page.evaluate((id) => window.__session.tryMove(id), step3.id);
  await waitIdle(page, 120000);
  s = await stateSnapshot(page);
  const sum = (k) => facts.steps.reduce((a, p) => a + p[k], 0);
  check("C: step 3 opens the gate and updates gate view + counter",
    s.moves === 3 && s.hist.join(",") === facts.steps.map((p) => p.id).join(",") && s.status === "playing" && s.left === step3.left &&
      s.counts.gates === sum("gates") && s.counts.reveals === sum("reveals") && s.counts.pops === sum("pops") && s.counts.departures === sum("departures") &&
      s.gates[0].open === true && s.viewGates[0].open === true && s.viewGates[0].textVisible === false &&
      s.lanes[0].q === step3.left && s.lanes[0].imgs === 5 && s.lanes[0].entry === s.lanes[0].front,
    JSON.stringify({ moves: s.moves, counts: s.counts, gates: s.gates, vg: s.viewGates, lane: s.lanes[0] }));
  const shot = await page.screenshot({ path: SHOTS + "/02-l31-reveal-gate.png" });
  check("C: level 31 post-reveal/gate screenshot non-trivial", shot.length > 25000, shot.length);
  check("C: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioD(browser) {
  group("D. unreduced win cascade on level 1");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 800, height: 560 }, dpr: 1, level: 1,
    save: makeSave({ settings: { reduced: false }, current: { mode: "journey", level: 1, moves: [] } }),
  });
  const sol = await page.evaluate(() => window.__session.solution.slice());
  for (let i = 0; i < sol.length; i++) {
    await page.evaluate((id) => window.__session.tryMove(id), sol[i]);
    await waitIdle(page, 120000);
    if (i < sol.length - 1) {
      const mid = await stateSnapshot(page);
      check("D: move " + (i + 1) + " completes with no cascade yet",
        mid.counts.winCascades === 0 && mid.winCascade === false && mid.winHidden === true &&
          mid.status === "playing",
        JSON.stringify({ cascade: mid.winCascade, hidden: mid.winHidden, status: mid.status }));
    }
  }
  const won = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion, se = window.__session;
    const dlg = document.getElementById("winDlg");
    return {
      status: se.state.status, moves: se.moves, left: se.state.rivers.reduce((a, l) => a + l.length, 0),
      counts: { ...m.counts }, lastMove: m.lastMove ? { ...m.lastMove, events: m.lastMove.events.slice() } : null,
      winCascade: m.winCascadeActive, lastCascade: m.lastCascade ? { ...m.lastCascade } : null,
      winHidden: dlg.hidden, bg: getComputedStyle(dlg).backgroundColor, blur: getComputedStyle(dlg).backdropFilter,
      lanes: sc.riverLanes.length, viewTroupes: sc.views.troupes.size, troupes: se.state.troupes.length,
    };
  });
  check("D: full solution wins level 1 and starts the cascade with the dialog open",
    won.status === "win" && won.moves === 4 && won.left === 0 && won.winHidden === false &&
      won.counts.moves === 4 && won.counts.hops === 8 && won.counts.lands === 4 &&
      won.counts.pops === 10 && won.counts.departures === 4 && won.counts.winCascades === 1 &&
      won.winCascade === true && !!won.lastCascade && won.troupes === 0 && won.viewTroupes === 0 &&
      won.lanes === 0,
    JSON.stringify({ status: won.status, moves: won.moves, counts: won.counts, cascade: won.winCascade }));
  check("D: win dialog backdrop is lightened so the cascade shows behind it",
    /rgba\(3,\s*7,\s*18,\s*0\.22\)/.test(won.bg) && /blur\(2px\)/.test(won.blur),
    JSON.stringify({ bg: won.bg, blur: won.blur }));

  await page.waitForFunction(() => {
    const sc = window.__scene, m = sc.motion;
    return m.lastCascade && m.lastCascade.bursts >= 4 && m.lastCascade.rings >= 20 && m.winCascadeActive === true;
  }, null, { timeout: 120000 });
  const midCascade = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion;
    return {
      cascade: { ...m.lastCascade }, active: m.winCascadeActive,
      fxKids: sc.layers.fx.list.length,
      confettiAlive: m.emitters && m.emitters.confetti ? m.emitters.confetti.getAliveParticleCount() : -1,
      winHidden: document.getElementById("winDlg").hidden,
    };
  });
  check("D: cascade runs river wave + mat rings + fireworks + petals concurrently",
    midCascade.active === true && midCascade.cascade.bursts >= 4 && midCascade.cascade.rings >= 20 &&
      midCascade.cascade.stars >= 100 && midCascade.fxKids > 12 && midCascade.winHidden === false,
    JSON.stringify(midCascade));
  const shot = await page.screenshot({ path: SHOTS + "/03-win-cascade.png" });
  check("D: mid-cascade screenshot non-trivial", shot.length > 35000, shot.length);

  await page.waitForFunction(() => window.__scene.motion.winCascadeActive === false, null, { timeout: 120000 });
  const after = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion;
    return {
      active: m.winCascadeActive, lastCascade: m.lastCascade ? { ...m.lastCascade } : null,
      counts: { ...m.counts }, fxKids: sc.layers.fx.list.length,
      ambientKids: sc.layers.ambient.list.length, tweens: sc.tweens.getTweens().length,
      winHidden: document.getElementById("winDlg").hidden,
    };
  });
  check("D: cascade ends after its full schedule and cleans every transient FX sprite",
    after.active === false && after.lastCascade &&
      after.lastCascade.rings === 36 && after.lastCascade.bursts === 9 && after.lastCascade.stars === 289 &&
      after.counts.winRings === 36 && after.counts.winBursts === 9 && after.counts.winStars === 289 &&
      after.fxKids === 6 && after.ambientKids === 2 && after.tweens === 0 && after.winHidden === false,
    JSON.stringify(after));
  check("D: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioE(browser) {
  group("E. reduced motion path, direct lane pop, resize during move, reduced win");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 880, height: 620 }, dpr: 1, level: 31,
    save: makeSave({ settings: { reduced: true }, current: { mode: "journey", level: 31, moves: [] } }),
  });
  let s = await stateSnapshot(page);
  check("E: reduced boot skips ambient FX and keeps only the four core emitters",
    s.reduced === true && s.emitters && s.emitters.burst && s.emitters.stars && s.emitters.dust &&
      s.emitters.trail && s.emitters.confetti === false && s.emitters.riverSparkles === false &&
      s.ambientKids === 0 && s.fxKids === 5 && s.tweens === 0,
    JSON.stringify({ emitters: s.emitters, amb: s.ambientKids, fx: s.fxKids, tweens: s.tweens }));

  // direct reduced popLane: instant queue shift, follower repositioning, no tweens
  const direct = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion;
    const lane = sc.riverLanes[0];
    const before = { q: lane.queue.length, imgs: lane.imgs.length, front: lane.queue[0] };
    m.popLane(lane, lane.queue[0], true);
    const nextColour = lane.queue[0];
    const placed = lane.imgs.map((img, i) => ({
      i, x: Math.round(img.x), wantX: Math.round(m.slotX(lane, i)),
      y: Math.round(img.y), wantY: Math.round(lane.cy),
      sx: Math.round(img.scaleX * 100), wantSx: Math.round(m.slotScale(lane, i) * 100),
    }));
    return {
      before, after: { q: lane.queue.length, imgs: lane.imgs.length, front: nextColour, entry: lane.entry.colour, entryImg: !!lane.entry.img },
      placed, glowTint: lane.glow.tintTopLeft, tweens: sc.tweens.getTweens().length,
      labelColor: lane.nextLbl.style ? lane.nextLbl.style.color : "",
    };
  });
  check("E: reduced popLane shifts the queue and refills the visible window instantly",
    direct.after.q === direct.before.q - 1 && direct.after.imgs === 5 &&
      direct.after.entry === direct.after.front && direct.after.entryImg === true &&
      direct.placed.every(p => p.x === p.wantX && p.y === p.wantY && Math.abs(p.sx - p.wantSx) <= 1) &&
      direct.tweens === 0,
    JSON.stringify({ before: direct.before, after: direct.after, placed: direct.placed.slice(0, 2), tweens: direct.tweens }));

  // resync by restarting the level (rebuilds lanes from the unchanged state)
  await page.evaluate(() => window.__session.restart());
  await page.waitForFunction(() => window.__session.moves === 0 && !window.__session.animBusy &&
    window.__scene.riverLanes[0].queue.length === 42, null, { timeout: 15000 });
  s = await stateSnapshot(page);
  check("E: restart rebuilds the lane queue from state", s.lanes[0].q === 42 && s.lanes[0].imgs === 5, JSON.stringify(s.lanes));

  // first reduced move via mouse click, with a resize while the move is animating
  const sol = await page.evaluate(() => window.__session.solution.slice());
  await clickHead(page, sol[0]);
  const during = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion, se = window.__session;
    return { busy: se.animBusy, moves: se.moves, hops: m.counts.hops, movesC: m.counts.moves, tweens: sc.tweens.getTweens().length };
  });
  check("E: reduced click starts a short tween timeline with no hop chain",
    during.busy === true && during.moves === 1 && during.movesC === 1 && during.hops === 0 && during.tweens > 0,
    JSON.stringify(during));
  await page.setViewportSize({ width: 760, height: 540 });
  await waitIdle(page, 60000);
  s = await stateSnapshot(page);
  check("E: reduced move completes, reveals sleepers, skips transient FX and applies the deferred resize",
    s.moves === 1 && s.hist.join(",") === String(sol[0]) && s.left === 40 && s.reduced === true &&
      s.counts.moves === 1 && s.counts.hops === 0 && s.counts.lands === 1 && s.counts.pops === 2 &&
      s.counts.departures === 1 && s.counts.reveals === 1 && s.counts.pipPops === 0 &&
      s.W === 760 && s.H === 540 && s.layoutW === 760 && s.viewTroupes === s.troupes && s.troupes === 15 &&
      s.fxKids === 5 && s.ambientKids === 0 && s.tweens === 0,
    JSON.stringify({ W: s.W, H: s.H, counts: s.counts, fx: s.fxKids, amb: s.ambientKids, tweens: s.tweens, troupes: s.troupes, vt: s.viewTroupes }));

  // finish the level in reduced mode
  for (let i = 1; i < sol.length; i++) {
    await page.evaluate((id) => window.__session.tryMove(id), sol[i]);
    await waitIdle(page, 60000);
  }
  const end = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion, se = window.__session;
    return {
      status: se.state.status, moves: se.moves, left: se.state.rivers.reduce((a, l) => a + l.length, 0),
      counts: { ...m.counts }, winCascade: m.winCascadeActive, lastCascade: m.lastCascade,
      winHidden: document.getElementById("winDlg").hidden,
      fxKids: sc.layers.fx.list.length, ambientKids: sc.layers.ambient.list.length,
      tweens: sc.tweens.getTweens().length, lanes: sc.riverLanes.length,
    };
  });
  check("E: reduced win skips the cascade entirely while keeping dialog and counters",
    end.status === "win" && end.moves === 16 && end.left === 0 && end.winHidden === false &&
      end.counts.moves === 16 && end.counts.hops === 0 && end.counts.lands === 16 &&
      end.counts.pops === 42 && end.counts.departures === 16 && end.counts.reveals === 2 &&
      end.counts.gates === 1 && end.counts.bumps === 0 && end.counts.pipPops === 0 &&
      end.counts.winCascades === 1 && end.counts.winBursts === 0 && end.counts.winRings === 0 &&
      end.counts.winStars === 0 && end.winCascade === false && end.lastCascade === null &&
      end.fxKids === 5 && end.ambientKids === 0 && end.tweens === 0 && end.lanes === 0,
    JSON.stringify(end));
  const shot = await page.screenshot({ path: SHOTS + "/04-reduced-win.png" });
  check("E: reduced win screenshot non-trivial", shot.length > 15000, shot.length);
  check("E: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioF(browser) {
  group("F. unreduced twin-river level 70: dual lane pops, reveal, gateOpen");
  const { context, page, errors } = await openGame(browser, {
    viewport: { width: 880, height: 620 }, dpr: 1, level: 70,
    save: makeSave({ settings: { reduced: false }, current: { mode: "journey", level: 70, moves: [] } }),
  });
  let s = await stateSnapshot(page);
  /* Board facts from the game and from an engine simulation of the solution,
     so a generator retune cannot invalidate this scenario. */
  const facts = await page.evaluate(async () => {
    const eng = await import(location.origin + "/src/engine/index.js");
    const st = window.__session.state;
    let sim = eng.cloneState(st);
    const steps = [];
    for (const id of window.__session.solution.slice(0, 4)) {
      const res = eng.applyMove(sim, id);
      sim = res.state;
      const c = (t) => res.events.filter((e) => e.type === t).length;
      steps.push({
        id, pops: c("collect"), reveals: c("reveal"), departures: c("depart"), gates: c("gateOpen"),
        left: sim.rivers.reduce((a, l) => a + l.length, 0),
        lanes: sim.rivers.map((l) => l.length),
        sleepy: sim.troupes.filter((t) => t.sleepy).map((t) => t.id),
      });
    }
    return { steps, sleepy: st.troupes.filter((t) => t.sleepy).map((t) => t.id), lanes: st.rivers.map((l) => l.length) };
  });
  const sum = (k, n) => facts.steps.slice(0, n).reduce((a, p) => a + p[k], 0);
  check("F: level 70 builds two twin lanes of 23 lanterns each with 5 visible",
    errors.length === 0 && s.lanes.length === 2 &&
      s.lanes.every((l, i) => l.q === facts.lanes[i] && l.imgs === 5 && l.entry === l.front && l.entryImg === true) &&
      s.lanes[0].fx !== s.lanes[1].fx &&
      s.riverFronts.length === 2 && s.sleepy.length === 2,
    JSON.stringify({ lanes: s.lanes, fronts: s.riverFronts, sleepy: s.sleepy }));

  // direct unreduced popLane on lane 1 spawns pop FX + slide tweens, then restart resyncs
  const direct = await page.evaluate(() => {
    const sc = window.__scene, m = sc.motion;
    const lane = sc.riverLanes[1];
    const before = { q: lane.queue.length, imgs: lane.imgs.length, front: lane.queue[0], next: lane.queue[1] };
    m.popLane(lane, lane.queue[0], false);
    return {
      before,
      after: { q: lane.queue.length, imgs: lane.imgs.length, front: lane.queue[0], entry: lane.entry.colour, entryImg: !!lane.entry.img },
      fxKids: sc.layers.fx.list.length, tweens: sc.tweens.getTweens().length,
      glowTint: lane.glow.tintTopLeft,
    };
  });
  check("F: unreduced popLane pops the front, slides followers, refills the tail and spawns FX",
    direct.after.q === direct.before.q - 1 && direct.after.imgs === 5 &&
      direct.after.front === direct.before.next && direct.after.entry === direct.after.front &&
      direct.after.entryImg === true && direct.fxKids > 6 && direct.tweens > 0,
    JSON.stringify({ before: direct.before, after: direct.after, fxKids: direct.fxKids, tweens: direct.tweens }));
  await page.evaluate(() => window.__session.restart());
  await page.waitForFunction((n) => window.__session.moves === 0 && !window.__session.animBusy &&
    window.__scene.riverLanes.length === 2 && window.__scene.riverLanes[1].queue.length === n, facts.lanes[1], { timeout: 15000 });

  // step 1: the first solution move pops its lanterns across the twin lanes
  const step1 = facts.steps[0];
  await page.evaluate((id) => window.__session.tryMove(id), step1.id);
  await waitIdle(page, 120000);
  s = await stateSnapshot(page);
  check("F: step 1 pops its lanterns and keeps both lanes refilled",
    s.moves === 1 && s.left === step1.left &&
      s.counts.reveals === step1.reveals && s.counts.pops === step1.pops && s.counts.departures === step1.departures && s.counts.lands === 1 &&
      s.lanes.length === 2 && s.lanes.every((l, i) => l.q === step1.lanes[i] && l.imgs === 5 && l.entry === l.front && l.entryImg === true),
    JSON.stringify({ left: s.left, counts: s.counts, lanes: s.lanes }));
  // steps 2 and 3: the third solution move opens the gate
  await page.evaluate((id) => window.__session.tryMove(id), facts.steps[1].id);
  await waitIdle(page, 120000);
  await page.evaluate((id) => window.__session.tryMove(id), facts.steps[2].id);
  await waitIdle(page, 120000);
  s = await stateSnapshot(page);
  check("F: twin-lane progress stays consistent through step 3 and the gate opens",
    s.moves === 3 && s.left === facts.steps[2].left && s.counts.reveals === sum("reveals", 3) && s.counts.gates === sum("gates", 3) &&
      s.counts.pops === sum("pops", 3) && s.counts.departures === sum("departures", 3) && s.counts.hops > 0 &&
      s.gates[0].open === true && s.viewGates[0].open === true && s.viewGates[0].textVisible === false &&
      s.lanes.length === 2 && s.lanes.every((l, i) => l.q === facts.steps[2].lanes[i] && l.imgs === 5 && l.entry === l.front) &&
      s.riverFronts.every(f => f === s.lanes[0].front),
    JSON.stringify({ left: s.left, counts: s.counts, gates: s.gates, lanes: s.lanes, fronts: s.riverFronts }));
  // step 4: the sleeper next to the departing troupe wakes up
  await page.evaluate((id) => window.__session.tryMove(id), facts.steps[3].id);
  await waitIdle(page, 120000);
  s = await stateSnapshot(page);
  check("F: step 4 wakes the sleeper next to the departing troupe",
    s.moves === 4 && s.sleepy.length === facts.steps[3].sleepy.length && s.counts.reveals === sum("reveals", 4),
    JSON.stringify({ sleepy: s.sleepy, counts: s.counts }));
  const shot = await page.screenshot({ path: SHOTS + "/05-l70-twolanes.png" });
  check("F: level 70 screenshot non-trivial", shot.length > 25000, shot.length);
  check("F: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

(async () => {
  const browser = await chromium.launch();
  const scenarios = [scenarioA, scenarioB, scenarioC, scenarioD, scenarioE, scenarioF];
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
