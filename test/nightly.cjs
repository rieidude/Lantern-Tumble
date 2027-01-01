/* Lantern Tumble - the Nightly Lantern playthrough test (v2 app).
 *
 * Port of the legacy nightly-test.js: opens tonight's nightly level with the
 * real button and taps every troupe of the solution with the mouse, waiting
 * for each move to land, then checks the win dialog, reward, streak, journey
 * preservation and the way back onto the journey.
 *
 * Usage:
 *   NODE_PATH=/tmp/pwrun/node_modules node test/nightly.cjs
 */
const { chromium } = require("playwright");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const BASE = process.env.GAME_URL || "http://localhost:8123/";
const SAVE_KEY = "lanternTumble.save.v1";
const results = [];
const errors = [];
const ok = (name, cond, extra) => {
  results.push((cond ? "PASS " : "FAIL ") + name + (extra && !cond ? " -- " + extra : ""));
  if (!cond) errors.push("FAILED: " + name + (extra ? " -- " + extra : ""));
};

let browser = null;
let page = null;

function makeSave(over = {}) {
  const base = {
    version: 1, unlocked: 12, stars: {}, bamboo: 120, coins: 0,
    helpers: { spare: 3, whistle: 3, hint: 3 },
    ownedShapes: ["round"], ownedPatterns: ["plain"], ownedPandas: ["classic"],
    shape: "round", pattern: "plain", panda: "classic",
    settings: { music: true, sound: true, vibrate: true, confirm: false, largeSym: false, reduced: true, customPanda: false },
    streak: 0, lastNightly: "", seenTips: {},
    current: { mode: "journey", level: 7, moves: [] },
    endlessBest: 0, savedAt: 1,
  };
  return {
    ...base, ...over,
    helpers: { ...base.helpers, ...(over.helpers || {}) },
    settings: { ...base.settings, ...(over.settings || {}) },
  };
}

let engine = null;

async function main() {
  engine = await import(pathToFileURL(path.resolve(__dirname, "../src/engine/index.js")).href);
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  await ctx.addInitScript(({ key, data }) => {
    try {
      if (!sessionStorage.getItem("__v2_seed_done")) {
        localStorage.setItem(key, JSON.stringify(data));
        sessionStorage.setItem("__v2_seed_done", "1");
      }
    } catch (e) {}
  }, { key: SAVE_KEY, data: makeSave() });
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errors.push("CONSOLE " + m.text());
  });

  const waitIdle = (timeout = 60000) => page.waitForFunction(
    () => window.__session && !window.__session.animBusy && !window.__session.loading,
    null, { timeout }
  );
  const waitTitle = async () => {
    await page.waitForFunction(() => {
      const app = window.__app, sc = window.__scene;
      return app && app.screens && app.renderer && sc && app.screen === "titleScreen";
    }, null, { timeout: 60000 });
    await page.waitForTimeout(120);
  };
  const dismissTip = async () => {
    const shown = await page.evaluate(() => !document.getElementById("tooltip").hidden);
    if (!shown) return false;
    await page.evaluate(() => document.getElementById("tooltipOk").click());
    await page.waitForTimeout(150);
    return true;
  };

  await page.goto(BASE, { waitUntil: "load" });
  await waitTitle();

  // count the real pointer events that reach the board canvas
  await page.evaluate(() => document.getElementById("btnNightly").click());
  await page.waitForFunction(() => window.__app && window.__app.screen === "gameScreen" && window.__session && window.__session.mode === "nightly" && !window.__session.loading && window.__session.state && window.__scene && window.__scene.ready, null, { timeout: 60000 });
  await waitIdle();
  await page.evaluate(() => {
    window.__pointerTaps = 0;
    document.querySelector("#stage canvas").addEventListener("pointerup", () => { window.__pointerTaps++; });
  });

  // the whole board has to be on screen, or a tap would land nowhere
  const box = await page.evaluate(() => {
    const r = document.querySelector("#stage canvas").getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, vh: innerHeight };
  });
  if (box.bottom > box.vh + 1 || box.top < -1) {
    await page.setViewportSize({ width: 1280, height: Math.ceil(box.bottom - box.top + 160) });
    await page.waitForTimeout(300);
  }

  const start = await page.evaluate(() => {
    const s = window.__session;
    return {
      mode: s.mode, level: s.level,
      title: document.getElementById("levelLabel").textContent,
      troupes: s.state.troupes.length,
      lanterns: s.state.rivers.reduce((a, l) => a + l.length, 0),
      solution: s.solution.slice(),
      confirm: !!s.save.settings.confirm,
      bamboo: s.save.bamboo,
      saved: JSON.parse(JSON.stringify(s.save.current)),
    };
  });
  const daily = engine.dailyNumber();
  ok("the nightly button opens tonight's nightly level",
    start.mode === "nightly" && start.level === daily && /nightly/i.test(start.title),
    JSON.stringify(start));
  ok("the nightly level is a real level with a solution to play",
    start.solution.length > 0 && start.troupes > 0 && start.lanterns > 0, JSON.stringify(start));

  const tapTroupe = async (id) => {
    await waitIdle();
    await dismissTip();
    const pt = await page.evaluate((tid) => {
      const s = window.__session;
      const t = s.state.troupes.find((x) => x.id === tid);
      if (!t) return null;
      const L = window.__scene.layout;
      const r = document.querySelector("#stage canvas").getBoundingClientRect();
      return {
        x: r.left + L.originX + (t.head[0] + ((t.head[1] & 1) ? 0.5 : 0)) * L.hexW,
        y: r.top + L.originY + t.head[1] * 1.5 * L.R,
      };
    }, id);
    if (!pt) return null;
    const before = await page.evaluate(() => window.__session.moves);
    await page.mouse.click(pt.x, pt.y);
    if (start.confirm) await page.mouse.click(pt.x, pt.y);
    return before;
  };

  // --- play the level by tapping ---
  let played = 0, problem = null;
  for (const id of start.solution) {
    const before = await tapTroupe(id);
    if (before === null) { problem = "troupe " + id + " was not on the meadow"; break; }
    played++;
    try {
      await page.waitForFunction((b) => window.__session.moves > b, before, { timeout: 15000 });
    } catch (e) {
      problem = "the tap on troupe " + id + " did not register a move " + JSON.stringify(
        await page.evaluate(() => ({
          moves: window.__session.moves, status: window.__session.state.status, busy: window.__session.animBusy,
          pending: window.__session.pendingConfirm,
          tip: !document.getElementById("tooltip").hidden,
          stuck: !document.getElementById("stuckDlg").hidden,
          win: !document.getElementById("winDlg").hidden,
        })));
      break;
    }
  }
  ok("every tap of the solution registered a move", !problem, problem || "");

  await waitIdle();
  await page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 20000 }).catch(() => {});

  const after = await page.evaluate(() => {
    const s = window.__session;
    return {
      status: s.state.status, moves: s.moves, history: s.history.slice(),
      troupes: s.state.troupes.length,
      lanterns: s.state.rivers.reduce((a, l) => a + l.length, 0),
      mats: s.state.mats.map((m) => m.troupeId),
      helpersUsed: s.helpersUsed, pointerTaps: window.__pointerTaps,
      winShown: !document.getElementById("winDlg").hidden,
      winTitle: document.getElementById("winTitle").textContent,
      winStars: document.getElementById("winStars").textContent,
      winNext: document.getElementById("winNext").textContent,
      winText: document.getElementById("winText").textContent,
      bamboo: s.save.bamboo, streak: s.save.streak, lastNightly: s.save.lastNightly,
      saved: JSON.parse(JSON.stringify(s.save.current)),
      reward: s.constructor ? null : null,
    };
  });
  const today = engine.todayKey();
  const reward = engine.bambooReward(daily, false);
  const journey = after.saved && after.saved.mode === "journey" ? after.saved.level : start.saved.level;

  ok("the taps reached the board as real pointer events",
    after.pointerTaps === played * (start.confirm ? 2 : 1),
    "taps=" + after.pointerTaps + " moves=" + played);
  ok("the moves are exactly the taps of the solution, in order",
    after.moves === start.solution.length && after.history.join(",") === start.solution.join(","),
    after.history.join(",") + " vs " + start.solution.join(","));
  ok("the nightly level is won by tapping",
    after.status === "win" && after.troupes === 0 && after.lanterns === 0 && after.mats.every((m) => m == null),
    JSON.stringify({ status: after.status, troupes: after.troupes, lanterns: after.lanterns, mats: after.mats }));
  ok("the level was won without a helper", after.helpersUsed === 0, "helpers=" + after.helpersUsed);
  ok("the win dialog appears", after.winShown);
  ok("the dialog names the nightly", /nightly/i.test(after.winTitle), after.winTitle);
  ok("the dialog offers to continue the journey", /continue/i.test(after.winNext), after.winNext);
  ok("the dialog names the journey level",
    after.winText.indexOf("level " + journey) !== -1, after.winText);
  ok("a night without helpers is worth three stars", after.winStars === "\u2605\u2605\u2605", after.winStars);
  ok("the win pays the bamboo reward", after.bamboo === start.bamboo + reward,
    after.bamboo + " vs " + (start.bamboo + reward));
  ok("the nightly counts as cleared today", after.lastNightly === today,
    after.lastNightly + " vs " + today);
  ok("the streak counts the day", after.streak === 1, "streak=" + after.streak);
  ok("the nightly did not overwrite the journey position",
    after.saved.mode === "journey" && after.saved.level === start.saved.level,
    JSON.stringify(after.saved));

  // --- the win dialog sends the player back onto the journey ---
  let cont = null;
  if (after.winShown) {
    await page.evaluate(() => document.getElementById("winNext").click());
    await page.waitForFunction((lv) => {
      const app = window.__app, s = window.__session, sc = window.__scene;
      return app && app.loaded && !s.loading && s.mode === "journey" && s.level === lv &&
        s.state && sc && sc.ready && app.screen === "gameScreen";
    }, journey, { timeout: 60000 });
    await waitIdle();
    cont = await page.evaluate(() => {
      const s = window.__session;
      return {
        mode: s.mode, level: s.level,
        game: document.getElementById("gameScreen").classList.contains("active"),
        title: document.getElementById("levelLabel").textContent,
        winHidden: document.getElementById("winDlg").hidden,
      };
    });
  }
  ok("continuing after the nightly win returns to the journey",
    !!cont && cont.mode === "journey" && cont.level === journey && cont.game && cont.winHidden &&
      cont.title === "Level " + journey,
    cont ? JSON.stringify(cont) : "there was no win dialog to continue from");

  await ctx.close();
}

(async () => {
  try {
    await main();
  } catch (e) {
    errors.push("CRASH " + (e && e.message ? e.message : String(e)));
    if (page) {
      try {
        const dump = await page.evaluate(() => ({
          mode: window.__session.mode, level: window.__session.level,
          status: window.__session.state && window.__session.state.status,
          moves: window.__session.moves, history: window.__session.history.slice(),
          troupes: window.__session.state && window.__session.state.troupes.length,
          lanterns: window.__session.state && window.__session.state.rivers.reduce((a, l) => a + l.length, 0),
          mats: window.__session.state && window.__session.state.mats.map((m) => m.troupeId),
          busy: window.__session.animBusy, pending: window.__session.pendingConfirm,
          helpersUsed: window.__session.helpersUsed,
          win: !document.getElementById("winDlg").hidden,
          stuck: !document.getElementById("stuckDlg").hidden,
          tip: !document.getElementById("tooltip").hidden,
        }));
        errors.push("STATE " + JSON.stringify(dump));
      } catch (e2) {}
    }
  }
  if (browser) await browser.close();
  console.log(results.join("\n"));
  console.log(errors.length ? "\nERRORS:\n" + errors.join("\n") : "\nNO PAGE ERRORS");
  process.exit(errors.length || results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
})();
