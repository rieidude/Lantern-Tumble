// Phase 4 browser tests: DOM screens (title, map, shop with live previews,
// settings, how-to), pause/reset/win dialogs, custom panda artwork, PWA
// (manifest, install prompt, service worker, offline play) and phone layout.
// Requires Playwright and a static server for the repo root on port 8123:
//   python3 -m http.server 8123 --directory . &
//   NODE_PATH=/tmp/pwrun/node_modules node test/phase4.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");

const BASE = process.env.GAME_URL || process.env.V2_URL || "http://localhost:8123/";
const SHOTS = process.env.V2_SHOTS || "/tmp/v2-phase4";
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

async function openPage(browser, opts = {}) {
  const { viewport = { width: 1000, height: 720 }, dpr = 1, mobile = false, hasTouch = false, save = null, query = "" } = opts;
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
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errors.push("console: " + m.text());
  });
  await page.goto(BASE + query, { waitUntil: "load" });
  return { context, page, errors };
}

async function waitTitle(page, timeout = 60000) {
  await page.waitForFunction(() => {
    const app = window.__app, sc = window.__scene;
    return app && app.screens && app.renderer && sc && app.screen === "titleScreen";
  }, null, { timeout });
  await page.waitForTimeout(120);
}

async function waitGame(page, mode, level = null, timeout = 90000) {
  await page.waitForFunction(({ mode, level }) => {
    const app = window.__app, s = window.__session, sc = window.__scene;
    return app && app.loaded && !s.loading && s.mode === mode && (level == null || s.level === level) &&
      s.state && sc && sc.ready && app.screen === "gameScreen" && app.mode === mode &&
      (level == null || app.level === level);
  }, { mode, level }, { timeout });
  await page.waitForTimeout(80);
}

async function click(page, id) {
  return page.evaluate((id) => {
    const el = document.getElementById(id);
    if (!el) throw new Error("missing element #" + id);
    el.click();
    return true;
  }, id);
}

async function clickRow(page, group, id) {
  return page.evaluate(({ group, id }) => {
    const row = document.querySelector("#shop" + group + ' .shopItem[data-id="' + id + '"]');
    if (!row) throw new Error("missing shop row " + group + "/" + id);
    const b = row.querySelector("button");
    const action = b.dataset.action;
    b.click();
    const t = document.getElementById("toast");
    return { action, toast: t ? t.textContent : "" };
  }, { group, id });
}

async function rowState(page, group, id) {
  return page.evaluate(({ group, id }) => {
    const row = document.querySelector("#shop" + group + ' .shopItem[data-id="' + id + '"]');
    if (!row) return null;
    const b = row.querySelector("button");
    return {
      sub: row.querySelector(".shopSub") ? row.querySelector(".shopSub").textContent.trim() : null,
      action: b ? b.dataset.action : null,
      btnText: b ? b.textContent.trim() : null,
      disabled: !!(b && b.disabled),
      active: row.classList.contains("active"),
    };
  }, { group, id });
}

async function waitToast(page, text, timeout = 8000) {
  await page.waitForFunction((t) => {
    const el = document.getElementById("toast");
    return el && el.classList.contains("show") && el.textContent.indexOf(t) !== -1;
  }, text, { timeout });
}

async function storedSave(page) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key) || sessionStorage.getItem(key + ".mirror");
    return raw ? JSON.parse(raw) : null;
  }, SAVE_KEY);
}

async function canvasStats(page, selector) {
  return page.evaluate((sel) => {
    const cv = document.querySelector(sel);
    if (!cv) return null;
    const cx = cv.getContext("2d");
    if (!cx) return null;
    const d = cx.getImageData(0, 0, cv.width, cv.height).data;
    let alpha = 0;
    const set = new Set();
    for (let i = 0; i < d.length; i += 16) {
      if (d[i + 3] > 16) {
        alpha++;
        if (set.size < 40) set.add((d[i] >> 4) + "," + (d[i + 1] >> 4) + "," + (d[i + 2] >> 4));
      }
    }
    return { w: cv.width, h: cv.height, alpha, colors: set.size };
  }, selector);
}

async function text(page, id) {
  return page.evaluate((id) => {
    const el = document.getElementById(id);
    return el ? el.textContent.trim() : null;
  }, id);
}

async function waitIdle(page, timeout = 60000) {
  await page.waitForFunction(() => window.__session && !window.__session.animBusy && !window.__session.loading, null, { timeout });
}

async function solveLevel(page) {
  await page.waitForFunction(() => {
    const s = window.__session;
    return s && s.state && s.state.status === "playing" && !s.animBusy && !s.loading && s.solution && s.solution.length;
  }, null, { timeout: 30000 });
  const ids = await page.evaluate(() => window.__session.solution.slice());
  for (const id of ids) {
    const ok = await page.evaluate((id) => {
      const r = window.__session.tryMove(id);
      return !!(r && r.ok);
    }, id);
    if (!ok) throw new Error("solve: tryMove failed for " + id);
    await waitIdle(page);
  }
}

async function settingsState(page) {
  return page.evaluate(() => {
    const ids = ["setMusic", "setSound", "setVibe", "setConfirm", "setSymbols", "setMotion", "setCustomPanda"];
    const out = {};
    for (const id of ids) out[id] = document.getElementById(id).checked;
    return out;
  });
}

async function customPandaState(page) {
  return page.evaluate(async () => {
    const m = await import(new URL("./src/render/textures.js", location.href).href);
    return m.hasCustomPandaImage();
  });
}

async function exchangeInfo(page) {
  return page.evaluate(() => {
    const el = document.getElementById("shopExchange");
    const btns = Array.from(el.querySelectorAll("button")).map((b) => ({ text: b.textContent.trim(), disabled: b.disabled }));
    return {
      balance: el.querySelector(".shopBalance") ? el.querySelector(".shopBalance").textContent.trim() : null,
      buttons: btns,
      note: document.getElementById("exchangeNote") ? document.getElementById("exchangeNote").textContent.trim() : null,
    };
  });
}

async function clickExchange(page, index) {
  return page.evaluate((i) => {
    const b = document.querySelectorAll("#shopExchange .exchangeRow button")[i];
    if (!b) throw new Error("missing exchange button " + i);
    if (b.disabled) throw new Error("exchange button disabled " + i);
    b.click();
    return document.getElementById("toast").textContent;
  }, index);
}

async function shopRows(page) {
  return page.evaluate(() => {
    const groups = ["Helpers", "Pandas", "Shapes", "Patterns"];
    const rows = [];
    for (const g of groups) {
      for (const row of document.querySelectorAll("#shop" + g + " .shopItem")) {
        const cv = row.querySelector("canvas.shopIcon");
        let painted = 0, colors = 0;
        if (cv && cv.width && cv.height) {
          const cx = cv.getContext("2d");
          const d = cx.getImageData(0, 0, cv.width, cv.height).data;
          const set = new Set();
          for (let i = 0; i < d.length; i += 16) {
            if (d[i + 3] > 16) {
              painted++;
              if (set.size < 16) set.add((d[i] >> 4) + "," + (d[i + 1] >> 4) + "," + (d[i + 2] >> 4));
            }
          }
          colors = set.size;
        }
        const b = row.querySelector("button");
        rows.push({
          group: g.toLowerCase(), id: row.dataset.id,
          name: row.querySelector(".shopName") ? row.querySelector(".shopName").textContent.trim() : null,
          sub: row.querySelector(".shopSub") ? row.querySelector(".shopSub").textContent.trim() : null,
          action: b ? b.dataset.action : null, btnText: b ? b.textContent.trim() : null,
          disabled: !!(b && b.disabled), active: row.classList.contains("active"),
          canvas: cv ? { w: cv.width, h: cv.height } : null, painted, colors,
        });
      }
    }
    return rows;
  });
}

async function mapInfo(page) {
  return page.evaluate(() => {
    const panels = Array.from(document.querySelectorAll("#placeList .panel"));
    const nodes = Array.from(document.querySelectorAll("#placeList .node"));
    const cur = nodes.filter((n) => n.classList.contains("current")).map((n) => n.dataset.level);
    const n1 = document.querySelector('.node[data-level="1"]');
    const n2 = document.querySelector('.node[data-level="2"]');
    const n4 = document.querySelector('.node[data-level="4"]');
    const n5 = document.querySelector('.node[data-level="5"]');
    const n12 = document.querySelector('.node[data-level="12"]');
    const n13 = document.querySelector('.node[data-level="13"]');
    const st = (n) => {
      const s = n ? n.querySelector(".st") : null;
      return s ? s.textContent : null;
    };
    return {
      panels: panels.length,
      titles: panels.map((p) => p.querySelector("h2") ? p.querySelector("h2").textContent : null),
      nodes: nodes.length,
      locked: nodes.filter((n) => n.classList.contains("locked")).length,
      done: nodes.filter((n) => n.classList.contains("done")).length,
      current: cur,
      disabled: nodes.filter((n) => n.disabled).length,
      n1Stars: st(n1), n2Stars: st(n2), n4Stars: st(n4), n5Stars: st(n5), n12Stars: st(n12),
      n12Label: n12 ? n12.getAttribute("aria-label") : null,
      n12Current: !!(n12 && n12.classList.contains("current")),
      n5Current: !!(n5 && n5.classList.contains("current")),
      n13Disabled: !!(n13 && n13.disabled),
      n13Label: n13 ? n13.getAttribute("aria-label") : null,
      coinMap: document.getElementById("coinMap").textContent,
    };
  });
}

async function activeScreen(page) {
  return page.evaluate(() => {
    const a = document.querySelector(".screen.active");
    return a ? a.id : null;
  });
}

async function pauseInfo(page) {
  return page.evaluate(() => ({
    hidden: document.getElementById("pauseDlg").hidden,
    info: document.getElementById("pauseInfo").textContent,
    restart: document.getElementById("pauseRestart").textContent,
    title: document.getElementById("pauseTitle").textContent,
    focused: document.activeElement ? document.activeElement.id : null,
  }));
}

async function sceneLook(page) {
  return page.evaluate(() => {
    const sc = window.__scene;
    const keys = sc.textures.getTextureKeys();
    return {
      troupeKeys: Array.from(sc.views.troupes.values()).map((v) => v.pandas[0] && v.pandas[0].texture ? v.pandas[0].texture.key : null),
      matKeys: sc.views.mats.map((v) => (v.img && v.img.texture ? v.img.texture.key : null)),
      matPandaKeys: sc.views.mats.map((v) => (v.panda && v.panda.texture ? v.panda.texture.key : null)),
      laneKey: sc.riverLanes[0] && sc.riverLanes[0].imgs[0] ? sc.riverLanes[0].imgs[0].texture.key : null,
      customKeys: keys.filter((k) => k.startsWith("panda_custom_")),
      classicKeys: keys.filter((k) => k.startsWith("panda_classic_")),
      reduced: sc.reducedMotion(),
      existsStarShape: keys.some((k) => /^lantern_star_[a-z]+$/.test(k)),
      existsGoldMat: keys.includes("mat_gold"),
      existsBowPanda: keys.some((k) => /^panda_bow_[a-z]+$/.test(k)),
    };
  });
}

async function overflowOf(page) {
  return page.evaluate(() => {
    const a = document.querySelector(".screen.active");
    const scroller = a ? a.querySelector(".scroll, .title-scroll") : null;
    const rect = a ? a.getBoundingClientRect() : null;
    return {
      active: a ? a.id : null,
      innerW: window.innerWidth,
      docScrollW: document.documentElement.scrollWidth,
      bodyScrollW: document.body.scrollWidth,
      screenLeft: rect ? rect.left : 0,
      screenRight: rect ? rect.right : 0,
      scrollW: scroller ? scroller.scrollWidth : 0,
      clientW: scroller ? scroller.clientWidth : 0,
    };
  });
}

async function openPauseByKey(page) {
  await page.keyboard.press("p");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden, null, { timeout: 8000 });
}

/* ============================ scenarios ============================ */

async function scenarioA(browser) {
  group("A. title boot, mascot, badges, deep-link bypass, title buttons (Play/Nightly/Endless)");
  const { context, page, errors } = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({ unlocked: 1, current: { mode: "journey", level: 1, moves: [] } }),
    query: "",
  });
  await waitTitle(page);
  const boot = await page.evaluate(() => ({
    screen: window.__app.screen,
    loaded: window.__app.loaded, ready: window.__app.ready, sceneReady: window.__app.sceneReady,
    hasState: !!window.__session.state,
    url: location.search, title: document.title,
    titleActive: document.getElementById("titleScreen").classList.contains("active"),
    gameActive: document.getElementById("gameScreen").classList.contains("active"),
    bambooTop: document.getElementById("bambooTop").textContent,
    coinTop: document.getElementById("coinTop").textContent,
    streak: document.getElementById("titleStreak").textContent,
    installHidden: document.getElementById("btnInstall").hidden,
    updateHidden: document.getElementById("btnUpdate").hidden,
    iosHidden: document.getElementById("iosHint").hidden,
    manifest: document.querySelector('link[rel="manifest"]') ? document.querySelector('link[rel="manifest"]').getAttribute("href") : null,
    favicon: document.querySelector('link[rel="icon"]') ? document.querySelector('link[rel="icon"]').getAttribute("href") : null,
    apple: document.querySelector('link[rel="apple-touch-icon"]') ? document.querySelector('link[rel="apple-touch-icon"]').getAttribute("href") : null,
    theme: document.querySelector('meta[name="theme-color"]') ? document.querySelector('meta[name="theme-color"]').content : null,
    buttons: ["btnPlay", "btnNightly", "btnEndless", "btnMap", "btnShop", "btnHow", "btnSettings"].every((id) => !!document.getElementById(id)),
  }));
  const hero = await canvasStats(page, "#heroCanvas");
  check("A: boots on the title screen without loading a level (pattern: title only)", 
    boot.screen === "titleScreen" && boot.loaded === false && boot.ready === false && boot.hasState === false &&
      boot.titleActive && !boot.gameActive && boot.url === "" && boot.title === "Lantern Tumble" &&
      boot.buttons && boot.manifest === "./manifest.webmanifest" && boot.favicon === "./icon.svg" &&
      boot.apple === "./apple-touch-icon.png" && boot.theme === "#071021",
    JSON.stringify(boot));
  check("A: title mascot canvas is painted with many colours",
    !!hero && hero.w > 300 && hero.h > 300 && hero.alpha > 1000 && hero.colors >= 8, JSON.stringify(hero));
  check("A: title badges and PWA controls reflect the save / environment",
    boot.bambooTop === "120" && boot.coinTop === "0" && boot.streak === "" &&
      boot.installHidden === true && boot.updateHidden === true && boot.iosHidden === false,
    JSON.stringify(boot));
  await page.screenshot({ path: path.join(SHOTS, "title-desktop.png") });

  // Nightly from the title
  await click(page, "btnNightly");
  await waitGame(page, "nightly", null);
  const nightly = await page.evaluate(() => ({
    mode: window.__app.mode, level: window.__session.level, label: document.getElementById("levelLabel").textContent,
    url: location.search, current: JSON.parse(localStorage.getItem("lanternTumble.save.v1")).current,
  }));
  check("A: Nightly Lantern button starts tonight's nightly puzzle and keeps journey current",
    nightly.mode === "nightly" && nightly.level >= 1 && nightly.label === "Nightly Lantern" &&
      /^\?mode=nightly&level=\d+$/.test(nightly.url) && nightly.current.level === 1 && nightly.current.mode === "journey",
    JSON.stringify(nightly));
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseQuit");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  check("A: pause Quit returns to the title and clears the URL query", (await activeScreen(page)) === "titleScreen" && (await page.evaluate(() => location.search)) === "");

  // Endless from the title (fresh save → endlessStart = 21)
  await click(page, "btnEndless");
  await waitGame(page, "endless", 21);
  const endless = await page.evaluate(() => ({
    mode: window.__app.mode, level: window.__session.level, label: document.getElementById("levelLabel").textContent,
    url: location.search, title: document.title,
  }));
  check("A: Endless button starts an Endless run at level 21 with the right label/url",
    endless.mode === "endless" && endless.level === 21 && endless.label === "Endless 21" &&
      endless.url === "?mode=endless&level=21" && endless.title === "Lantern Tumble · Endless 21",
    JSON.stringify(endless));
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseQuit");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");

  // Play continues the journey
  await click(page, "btnPlay");
  await waitGame(page, "journey", 1);
  const play = await page.evaluate(() => ({
    mode: window.__app.mode, level: window.__session.level, label: document.getElementById("levelLabel").textContent,
    url: location.search, gameActive: document.getElementById("gameScreen").classList.contains("active"),
    titleActive: document.getElementById("titleScreen").classList.contains("active"),
    title: document.title,
  }));
  check("A: Play loads the journey level, swaps to the game screen and updates the title/url",
    play.mode === "journey" && play.level === 1 && play.label === "Level 1" && play.url === "?level=1" &&
      play.gameActive && !play.titleActive && play.title === "Lantern Tumble · Level 1",
    JSON.stringify(play));
  check("A: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();

  // Deep links bypass the title screen
  const deep = await openPage(browser, { query: "?level=1" });
  await deep.page.waitForFunction(
    () => window.__app && window.__app.ready && window.__app.loaded && window.__scene && window.__scene.ready &&
      window.__session && window.__session.state && !window.__session.loading,
    null, { timeout: 60000 }
  );
  const dl = await deep.page.evaluate(() => ({
    titleActive: document.getElementById("titleScreen").classList.contains("active"),
    gameActive: document.getElementById("gameScreen").classList.contains("active"),
    screen: window.__app.screen, level: window.__session.level, mode: window.__session.mode,
    url: location.search, label: document.getElementById("levelLabel").textContent,
  }));
  check("A: ?level=1 deep link bypasses the title and boots straight into the game",
    !dl.titleActive && dl.gameActive && dl.screen === "gameScreen" && dl.level === 1 &&
      dl.mode === "journey" && dl.url === "?level=1" && dl.label === "Level 1",
    JSON.stringify(dl));
  check("A: deep-link context has zero errors", deep.errors.length === 0, deep.errors.join(" | "));
  await deep.context.close();
}

async function scenarioB(browser) {
  group("B. journey map: 10 places × 10 nodes, stars/current/locked, node click loads level");
  const { context, page, errors } = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({
      unlocked: 12, stars: { 1: 3, 2: 2, 3: 3, 5: 1, 12: 2 }, coins: 42, bamboo: 100,
      current: { mode: "journey", level: 12, moves: [] },
    }),
    query: "",
  });
  await waitTitle(page);
  await click(page, "btnMap");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "mapScreen");
  const info = await mapInfo(page);
  check("B: map renders 20 place panels (Bamboo Hollow … Celestial Spires) with 200 level nodes",
    info.panels === 20 && info.nodes === 200 && info.titles[0] === "Bamboo Hollow" &&
      info.titles[19] === "Celestial Spires" && info.titles.length === 20,
    JSON.stringify(info.titles));
  check("B: unlock/stars/current state matches the save (12 done, 188 locked, node 12 current)",
    info.done === 12 && info.locked === 188 && info.disabled === 188 && info.current.length === 1 &&
      info.current[0] === "12" && info.n12Current && info.coinMap === "42",
    JSON.stringify(info));
  check("B: node stars and aria labels are rendered",
    info.n1Stars === "★★★" && info.n2Stars === "★★" && info.n12Stars === "★★" &&
      info.n12Label === "Level 12, 2 stars" && info.n13Disabled === true && info.n13Label === "Level 13 (locked)",
    JSON.stringify(info));
  await page.screenshot({ path: path.join(SHOTS, "map-desktop.png") });

  await click(page, "mapBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  check("B: map Back returns to the title screen", (await activeScreen(page)) === "titleScreen");

  await click(page, "btnMap");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "mapScreen");
  await page.evaluate(() => document.querySelector('.node[data-level="13"]').click());
  await page.waitForTimeout(150);
  const lockedStill = await page.evaluate(() => ({
    screen: document.querySelector(".screen.active").id,
    level: window.__session.level, appLevel: window.__app.level,
  }));
  check("B: clicking a locked node does nothing", lockedStill.screen === "mapScreen" && lockedStill.appLevel !== 13, JSON.stringify(lockedStill));

  await page.evaluate(() => document.querySelector('.node[data-level="5"]').click());
  await waitGame(page, "journey", 5);
  const loaded = await page.evaluate(() => ({
    url: location.search, screen: window.__app.screen, label: document.getElementById("levelLabel").textContent,
    mapActive: document.getElementById("mapScreen").classList.contains("active"),
  }));
  check("B: clicking an unlocked node starts that journey level",
    loaded.url === "?level=5" && loaded.screen === "gameScreen" && loaded.label === "Level 5" && !loaded.mapActive,
    JSON.stringify(loaded));
  check("B: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioC(browser) {
  group("C. shop: 20 painted previews, exchange math, purchases/equip, persistence and board appearance");
  const { context, page, errors } = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({ unlocked: 20, bamboo: 1255, coins: 0, current: { mode: "journey", level: 1, moves: [] } }),
    query: "",
  });
  await waitTitle(page);
  await click(page, "btnShop");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "shopScreen");
  const rows = await shopRows(page);
  const groupsCount = {};
  for (const r of rows) groupsCount[r.group] = (groupsCount[r.group] || 0) + 1;
  check("C: shop lists 20 items (3 helpers, 5 pandas, 6 shapes, 6 patterns)",
    rows.length === 20 && groupsCount.helpers === 3 && groupsCount.pandas === 5 &&
      groupsCount.shapes === 6 && groupsCount.patterns === 6,
    JSON.stringify(groupsCount));
  check("C: every shop preview canvas is painted (no blank icons) at 76×58 CSS px (DPR 1)",
    rows.every((r) => r.canvas && r.canvas.w === 76 && r.canvas.h === 58 && r.painted > 60 && r.colors >= 2),
    JSON.stringify(rows.filter((r) => !(r.canvas && r.painted > 60 && r.colors >= 2)).map((r) => ({ id: r.id, painted: r.painted, colors: r.colors }))));
  const activeIds = rows.filter((r) => r.active).map((r) => r.group + ":" + r.id);
  const actions = rows.reduce((a, r) => { a[r.action] = (a[r.action] || 0) + 1; return a; }, {});
  check("C: starter cosmetics are active/locked in and the other 17 rows are buyable",
    activeIds.length === 3 && activeIds.includes("pandas:classic") && activeIds.includes("shapes:round") &&
      activeIds.includes("patterns:plain") && actions.buy === 17 && actions.active === 3 && actions.equip === undefined &&
      rows.filter((r) => r.active).every((r) => r.disabled && r.btnText === "In use ✓" && r.sub === "In use now"),
    JSON.stringify({ activeIds, actions }));
  const helpers = rows.filter((r) => r.group === "helpers");
  check("C: helper rows show names, coin prices 8/10/8 and current inventory",
    helpers.map((h) => h.id).join(",") === "spare,whistle,hint" &&
      helpers.map((h) => h.btnText).join(",") === "8,10,8" &&
      helpers.every((h) => /you have 3/.test(h.sub)),
    JSON.stringify(helpers.map((h) => ({ id: h.id, btnText: h.btnText, sub: h.sub }))));
  const ex0 = await exchangeInfo(page);
  check("C: exchange panel starts at 1255 bamboo / 0 coins with all three buttons enabled",
    ex0.balance === "You have 1255 bamboo 🎋 and 0 coins." &&
      ex0.note === "10 bamboo = 1 coin. Levels pay bamboo; the shop takes coins." &&
      ex0.buttons.length === 3 && ex0.buttons[0].text === "1" && ex0.buttons[1].text === "10" &&
      ex0.buttons[2].text === "All (125 )" && ex0.buttons.every((b) => !b.disabled),
    JSON.stringify(ex0));
  await page.screenshot({ path: path.join(SHOTS, "shop-desktop.png") });

  // insufficient coins before any exchange
  const failBuy = await clickRow(page, "Shapes", "petal");
  const afterFail = await storedSave(page);
  const petalState = await rowState(page, "Shapes", "petal");
  check("C: buying with too few coins shows 'Not enough coins' and changes nothing",
    failBuy.toast === "Not enough coins" && afterFail.coins === 0 && afterFail.shape === "round" &&
      !afterFail.ownedShapes.includes("petal") && petalState.action === "buy" && petalState.disabled === false,
    JSON.stringify({ failBuy, coins: afterFail.coins, petalState }));

  // exchange 1 / 10 / All
  const t1 = await clickExchange(page, 0);
  const ex1 = await exchangeInfo(page);
  const s1 = await storedSave(page);
  check("C: Exchange 1 turns 10 bamboo into 1 coin (toast + badges + save)",
    t1 === "+1 coins" && ex1.balance === "You have 1245 bamboo 🎋 and 1 coins." &&
      (await text(page, "coinShop")) === "1" && s1.bamboo === 1245 && s1.coins === 1,
    JSON.stringify({ t1, ex1, bamboo: s1.bamboo, coins: s1.coins }));
  const t10 = await clickExchange(page, 1);
  const ex10 = await exchangeInfo(page);
  const s10 = await storedSave(page);
  check("C: Exchange 10 turns 100 bamboo into 10 coins",
    t10 === "+10 coins" && ex10.balance === "You have 1145 bamboo 🎋 and 11 coins." &&
      (await text(page, "coinShop")) === "11" && s10.bamboo === 1145 && s10.coins === 11,
    JSON.stringify({ t10, ex10, bamboo: s10.bamboo, coins: s10.coins }));
  const tAll = await clickExchange(page, 2);
  const exAll = await exchangeInfo(page);
  const sAll = await storedSave(page);
  check("C: Exchange All converts the remaining 114 coins and leaves 5 bamboo",
    tAll === "+114 coins" && exAll.balance === "You have 5 bamboo 🎋 and 125 coins." &&
      exAll.buttons.every((b) => b.disabled) && exAll.buttons[2].text === "All (0 )" &&
      (await text(page, "coinShop")) === "125" && sAll.bamboo === 5 && sAll.coins === 125,
    JSON.stringify({ tAll, exAll, bamboo: sAll.bamboo, coins: sAll.coins }));

  // buy cosmetics and a helper
  const buyStar = await clickRow(page, "Shapes", "star");
  const starState = await rowState(page, "Shapes", "star");
  const sStar = await storedSave(page);
  check("C: buying the Star lantern spends 40 coins, owns and equips it",
    buyStar.action === "buy" && sStar.coins === 85 && sStar.shape === "star" &&
      sStar.ownedShapes.includes("star") && sStar.bamboo === 5 &&
      starState.active && starState.disabled && starState.action === "active" &&
      starState.btnText === "In use ✓" && starState.sub === "In use now" &&
      (await rowState(page, "Shapes", "round")).action === "equip" &&
      (await text(page, "coinShop")) === "85",
    JSON.stringify({ coins: sStar.coins, shape: sStar.shape, starState }));
  const buyBow = await clickRow(page, "Pandas", "bow");
  const sBow = await storedSave(page);
  check("C: buying the Bow panda spends 35 coins, owns and equips it",
    buyBow.action === "buy" && sBow.coins === 50 && sBow.panda === "bow" &&
      sBow.ownedPandas.includes("bow") && (await rowState(page, "Pandas", "bow")).active &&
      (await rowState(page, "Pandas", "classic")).action === "equip",
    JSON.stringify({ coins: sBow.coins, panda: sBow.panda }));
  const buyGold = await clickRow(page, "Patterns", "gold");
  const sGold = await storedSave(page);
  check("C: buying the Gold weave spends 35 coins, owns and equips it",
    buyGold.action === "buy" && sGold.coins === 15 && sGold.pattern === "gold" &&
      sGold.ownedPatterns.includes("gold") && (await rowState(page, "Patterns", "gold")).active,
    JSON.stringify({ coins: sGold.coins, pattern: sGold.pattern }));
  const buySpare = await clickRow(page, "Helpers", "spare");
  const spareState = await rowState(page, "Helpers", "spare");
  const sSpare = await storedSave(page);
  check("C: buying a Spare mat spends 8 coins and stacks the inventory to 4",
    buySpare.action === "buy" && sSpare.coins === 7 && sSpare.helpers.spare === 4 &&
      sSpare.shape === "star" && sSpare.panda === "bow" && sSpare.pattern === "gold" &&
      /you have 4/.test(spareState.sub) && spareState.action === "buy" && !spareState.disabled,
    JSON.stringify({ coins: sSpare.coins, helpers: sSpare.helpers, spareState }));

  // not enough coins for a Hint (8 > 7)
  const failHint = await clickRow(page, "Helpers", "hint");
  const sHint = await storedSave(page);
  check("C: a second purchase with 7 coins is refused without changing the save",
    failHint.toast === "Not enough coins" && sHint.coins === 7 && sHint.helpers.hint === 3 &&
      sHint.helpers.spare === 4,
    JSON.stringify({ failHint, coins: sHint.coins, helpers: sHint.helpers }));

  // free equip of owned cosmetics
  const eqRound = await clickRow(page, "Shapes", "round");
  const sRound = await storedSave(page);
  const eqStar = await clickRow(page, "Shapes", "star");
  const sStar2 = await storedSave(page);
  check("C: equipping owned cosmetics is free and swaps the active row",
    eqStar.action === "equip" && sRound.shape === "round" && sRound.coins === 7 &&
      eqRound.action === "equip" && sStar2.shape === "star" && sStar2.coins === 7 &&
      (await rowState(page, "Shapes", "star")).active &&
      (await rowState(page, "Shapes", "round")).action === "equip",
    JSON.stringify({ shape1: sRound.shape, shape2: sStar2.shape, coins: sStar2.coins }));

  // back to title, badges, then play to check board appearance
  await click(page, "shopBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  const titleBadges = await page.evaluate(() => ({
    coinTop: document.getElementById("coinTop").textContent,
    bambooTop: document.getElementById("bambooTop").textContent,
  }));
  check("C: shop Back returns to the title and refreshes the top badges",
    titleBadges.coinTop === "7" && titleBadges.bambooTop === "5", JSON.stringify(titleBadges));

  await click(page, "btnPlay");
  await waitGame(page, "journey", 1);
  const look = await sceneLook(page);
  const hud = await page.evaluate(() => ({
    spare: document.getElementById("spareCount").textContent,
    hint: document.getElementById("hintCount").textContent,
    coins: document.getElementById("coinGame").textContent,
    bamboo: document.getElementById("bambooGame").textContent,
  }));
  check("C: the board uses the purchased shape, mat pattern and panda design",
    /^lantern_star_[a-z]+$/.test(look.laneKey || "") &&
      look.matKeys.length > 0 && look.matKeys.every((k) => k === "mat_gold") &&
      look.troupeKeys.length > 0 && look.troupeKeys.every((k) => /^panda_bow_[a-z]+$/.test(k || "")) &&
      look.matPandaKeys.every((k) => /^panda_bow_[a-z]+$/.test(k || "")) &&
      look.existsStarShape && look.existsGoldMat && look.existsBowPanda,
    JSON.stringify(look));
  check("C: the HUD reflects the purchased helper and coin/bamboo balance",
    hud.spare === "4" && hud.hint === "3" && hud.coins === "7" && hud.bamboo === "5", JSON.stringify(hud));
  check("C: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioD(browser) {
  group("D. settings: persisted checkboxes, custom panda artwork, large symbols/reduced motion, reset dialog");
  const { context, page, errors } = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({
      unlocked: 20, current: { mode: "journey", level: 2, moves: [] }, bamboo: 50, coins: 10,
      settings: { music: true, sound: true, vibrate: true, confirm: false, largeSym: false, reduced: true, customPanda: false },
    }),
    query: "",
  });
  await waitTitle(page);
  await click(page, "btnSettings");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "settingsScreen");
  const st0 = await settingsState(page);
  check("D: settings screen reflects the save's checkbox values",
    st0.setMusic && st0.setSound && st0.setVibe && !st0.setConfirm &&
      !st0.setSymbols && st0.setMotion && !st0.setCustomPanda,
    JSON.stringify(st0));

  await click(page, "setConfirm");
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem("lanternTumble.save.v1") || "null");
    return s && s.settings && s.settings.confirm === true;
  });
  await click(page, "setMusic");
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem("lanternTumble.save.v1") || "null");
    return s && s.settings && s.settings.music === false;
  });
  const st1 = await settingsState(page);
  check("D: toggling Confirm and Music updates the checkbox and persists immediately",
    st1.setConfirm === true && st1.setMusic === false, JSON.stringify(st1));

  // custom panda on
  await click(page, "setCustomPanda");
  await waitToast(page, "Custom panda loaded");
  await page.waitForFunction(async () => {
    const m = await import(new URL("./src/render/textures.js", location.href).href);
    return m.hasCustomPandaImage();
  }, null, { timeout: 15000 });
  const sCustom = await storedSave(page);
  check("D: enabling custom panda artwork loads panda.png, toasts and persists",
    sCustom.settings.customPanda === true && (await customPandaState(page)) === true &&
      (await settingsState(page)).setCustomPanda === true,
    JSON.stringify(sCustom.settings));

  await click(page, "setSymbols");
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem("lanternTumble.save.v1") || "null");
    return s && s.settings && s.settings.largeSym === true;
  });
  await click(page, "setBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");

  // shop note about custom panda
  await click(page, "btnShop");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "shopScreen");
  const pandaNote = await text(page, "shopPandaNote");
  const shopRowsCustom = await shopRows(page);
  check("D: shop shows the custom panda note while previews still draw the panda designs",
    pandaNote === "A custom panda.png is in use and overrides these designs." &&
      shopRowsCustom.filter((r) => r.group === "pandas").length === 5 &&
      shopRowsCustom.filter((r) => r.group === "pandas").every((r) => r.painted > 60 && r.colors >= 2),
    JSON.stringify({ pandaNote, painted: shopRowsCustom.filter((r) => r.group === "pandas").map((r) => [r.id, r.painted, r.colors]) }));
  await click(page, "shopBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");

  // play with custom panda + large symbols + reduced motion
  await click(page, "btnPlay");
  await waitGame(page, "journey", 2);
  const lookCustom = await sceneLook(page);
  check("D: board uses the custom panda texture everywhere when panda.png is active",
    lookCustom.troupeKeys.length > 0 && lookCustom.troupeKeys.every((k) => /^panda_custom_\d+_[a-z]+$/.test(k || "")) &&
      lookCustom.matPandaKeys.every((k) => /^panda_custom_\d+_[a-z]+$/.test(k || "")) &&
      lookCustom.customKeys.length > 0 && lookCustom.customKeys.some((k) => /^panda_custom_\d+_[a-z]+$/.test(k)),
    JSON.stringify(lookCustom));
  check("D: larger symbols produce _xl lantern textures, mat pattern is plain and reduced motion is on",
    /^lantern_round_[a-z]+_xl$/.test(lookCustom.laneKey || "") &&
      lookCustom.matKeys.every((k) => k === "mat_plain") && lookCustom.reduced === true,
    JSON.stringify(lookCustom));

  // leave the game, turn custom panda & reduced motion off
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseQuit");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  await click(page, "btnSettings");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "settingsScreen");
  await click(page, "setCustomPanda");
  await page.waitForFunction(async () => {
    const m = await import(new URL("./src/render/textures.js", location.href).href);
    const s = JSON.parse(localStorage.getItem("lanternTumble.save.v1") || "null");
    return !m.hasCustomPandaImage() && s && s.settings && s.settings.customPanda === false;
  }, null, { timeout: 15000 });
  await click(page, "setMotion");
  await page.waitForFunction(() => {
    const s = JSON.parse(localStorage.getItem("lanternTumble.save.v1") || "null");
    return s && s.settings && s.settings.reduced === false;
  });
  check("D: turning custom panda and reduced motion off clears the custom texture and persists",
    (await customPandaState(page)) === false &&
      (await settingsState(page)).setCustomPanda === false &&
      (await settingsState(page)).setMotion === false &&
      (await storedSave(page)).settings.reduced === false);
  await click(page, "setBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  await click(page, "btnPlay");
  await waitGame(page, "journey", 2);
  const lookClassic = await sceneLook(page);
  check("D: after disabling custom artwork the board returns to the equipped classic panda and full motion, keeping large symbols",
    lookClassic.troupeKeys.length > 0 && lookClassic.troupeKeys.every((k) => /^panda_classic_[a-z]+$/.test(k || "")) &&
      lookClassic.matPandaKeys.every((k) => /^panda_classic_[a-z]+$/.test(k || "")) &&
      lookClassic.classicKeys.length > 0 && lookClassic.reduced === false &&
      /^lantern_round_[a-z]+_xl$/.test(lookClassic.laneKey || ""),
    JSON.stringify(lookClassic));

  // reset dialog: Keep, then confirm reload
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseQuit");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  await click(page, "btnSettings");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "settingsScreen");
  await click(page, "btnReset");
  const resetShown = await page.evaluate(() => !document.getElementById("resetDlg").hidden && document.getElementById("resetTitle").textContent);
  await click(page, "resetNo");
  const resetKept = await page.evaluate(() => ({
    hidden: document.getElementById("resetDlg").hidden,
    screen: document.querySelector(".screen.active").id,
    unlocked: JSON.parse(localStorage.getItem("lanternTumble.save.v1")).unlocked,
    coins: JSON.parse(localStorage.getItem("lanternTumble.save.v1")).coins,
  }));
  check("D: Reset dialog opens, Keep my progress closes it without touching the save",
    resetShown === "Reset everything?" && resetKept.hidden === true &&
      resetKept.screen === "settingsScreen" && resetKept.unlocked === 20 && resetKept.coins === 10,
    JSON.stringify({ resetShown, resetKept }));

  await click(page, "btnReset");
  const nav = page.waitForNavigation({ waitUntil: "load", timeout: 30000 });
  await page.evaluate(() => document.getElementById("resetYes").click()).catch(() => {});
  await nav;
  await waitTitle(page);
  const afterReset = await page.evaluate((key) => ({
    screen: window.__app.screen,
    titleActive: document.getElementById("titleScreen").classList.contains("active"),
    url: location.search,
    bambooTop: document.getElementById("bambooTop").textContent,
    coinTop: document.getElementById("coinTop").textContent,
    saveRaw: localStorage.getItem(key),
    mirrorRaw: sessionStorage.getItem(key + ".mirror"),
  }), SAVE_KEY);
  await click(page, "btnSettings");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "settingsScreen");
  const stReset = await settingsState(page);
  await click(page, "setBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  await click(page, "btnMap");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "mapScreen");
  const mapReset = await mapInfo(page);
  check("D: Yes, reset clears the save, reloads to the title and restores default values/settings/progress",
    afterReset.screen === "titleScreen" && afterReset.titleActive && afterReset.url === "" &&
      afterReset.bambooTop === "120" && afterReset.coinTop === "0" &&
      afterReset.saveRaw === null && afterReset.mirrorRaw === null &&
      stReset.setMusic && stReset.setSound && stReset.setVibe && !stReset.setConfirm &&
      !stReset.setSymbols && !stReset.setMotion && !stReset.setCustomPanda &&
      mapReset.done === 1 && mapReset.locked === 199 && mapReset.current.length === 1 && mapReset.current[0] === "1",
    JSON.stringify({ afterReset, stReset, done: mapReset.done, current: mapReset.current }));
  check("D: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioE(browser) {
  group("E. pause dialog (keyboard, restart link, how, quit), paid restart, win Map/Title buttons");
  const { context, page, errors } = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({
      unlocked: 10, coins: 30, bamboo: 20, current: { mode: "journey", level: 4, moves: [] },
    }),
    query: "?level=4",
  });
  await waitGame(page, "journey", 4);
  await page.keyboard.press("p");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden, null, { timeout: 8000 });
  const p0 = await pauseInfo(page);
  check("E: pressing P opens the pause dialog with level/moves info and Restart label",
    !p0.hidden && p0.info === "Level 4 · 0 moves" && p0.restart === "Restart" &&
      p0.title === "Paused" && p0.focused === "pauseResume",
    JSON.stringify(p0));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("pauseDlg").hidden);
  check("E: Escape closes the pause dialog and leaves the game active",
    (await activeScreen(page)) === "gameScreen" && (await page.evaluate(() => window.__session.moves)) === 0);

  // one legal move
  const sol = await page.evaluate(() => window.__session.solution.slice());
  check("E: level 4 solution has more than one move", sol.length > 1, sol.length);
  const moved = await page.evaluate((id) => {
    const r = window.__session.tryMove(id);
    return !!(r && r.ok);
  }, sol[0]);
  check("E: first solution move is accepted", moved === true);
  await waitIdle(page);

  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  const p1 = await pauseInfo(page);
  check("E: after a move the pause dialog shows 1 move and a 25-coin restart label",
    p1.info === "Level 4 · 1 moves" && p1.restart === "Restart (25 coins)", JSON.stringify(p1));

  // pause → restart → cancel → back to pause → Escape
  await click(page, "pauseRestart");
  await page.waitForFunction(() => !document.getElementById("restartDlg").hidden && document.getElementById("pauseDlg").hidden);
  const restartDlg = await page.evaluate(() => ({
    title: document.getElementById("restartTitle").textContent,
    msg: document.getElementById("restartMsg").textContent,
    pauseHidden: document.getElementById("pauseDlg").hidden,
  }));
  check("E: pause Restart opens the paid restart confirmation",
    restartDlg.title === "Restart for 25 coins?" && /costs 25 coins\. You have 30\./.test(restartDlg.msg) && restartDlg.pauseHidden,
    JSON.stringify(restartDlg));
  await click(page, "restartNo");
  await page.waitForFunction(() => document.getElementById("restartDlg").hidden && !document.getElementById("pauseDlg").hidden);
  const reopened = await pauseInfo(page);
  check("E: cancelling the paid restart returns to the pause dialog",
    !reopened.hidden && reopened.info === "Level 4 · 1 moves", JSON.stringify(reopened));
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.getElementById("pauseDlg").hidden);
  check("E: Escape from the reopened pause dialog charges nothing",
    (await page.evaluate(() => window.__session.moves)) === 1 && (await storedSave(page)).coins === 30 && (await text(page, "coinGame")) === "30");

  // resume
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseResume");
  await page.waitForFunction(() => document.getElementById("pauseDlg").hidden);
  check("E: Resume closes the dialog and returns to the game",
    (await activeScreen(page)) === "gameScreen" && (await page.evaluate(() => window.__session.moves)) === 1);

  // pause → how → back → title -> play resumes
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseHow");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "howScreen");
  const howFromPause = await page.evaluate(() => ({
    pauseHidden: document.getElementById("pauseDlg").hidden,
    active: document.querySelector(".screen.active").id,
  }));
  const howStats = await canvasStats(page, "#howCanvas");
  check("E: pause How to play opens the how-to screen with a painted diagram",
    howFromPause.pauseHidden && howFromPause.active === "howScreen" &&
      howStats && howStats.alpha > 500 && howStats.colors > 5,
    JSON.stringify({ howFromPause, howStats }));
  await click(page, "howBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  const backTitle = await page.evaluate(() => ({ url: location.search, title: document.title }));
  check("E: how-to Back returns to the title and clears the level query",
    backTitle.url === "" && backTitle.title === "Lantern Tumble", JSON.stringify(backTitle));

  await click(page, "btnPlay");
  await waitGame(page, "journey", 4);
  const resumed = await page.evaluate(() => ({
    moves: window.__session.moves, status: window.__session.state.status,
    url: location.search, movesHud: document.getElementById("hudMoves").textContent,
  }));
  check("E: Play after pause→how resumes level 4 with the move intact",
    resumed.moves === 1 && resumed.status === "playing" && resumed.url === "?level=4" && resumed.movesHud === "1",
    JSON.stringify(resumed));

  // paid restart confirm
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseRestart");
  await page.waitForFunction(() => !document.getElementById("restartDlg").hidden);
  const toastBefore = await page.evaluate(() => document.getElementById("toast").textContent);
  await click(page, "restartYes");
  await page.waitForFunction(() => {
    const s = window.__session, app = window.__app;
    return app.loaded && !s.loading && !s.animBusy && s.moves === 0 && s.undoStack.length === 0 &&
      document.getElementById("restartDlg").hidden && document.getElementById("pauseDlg").hidden;
  }, null, { timeout: 30000 });
  const afterPaid = await page.evaluate(() => ({
    coins: JSON.parse(localStorage.getItem("lanternTumble.save.v1")).coins,
    hudCoins: document.getElementById("coinGame").textContent,
    moves: window.__session.moves, status: window.__session.state.status,
    toast: document.getElementById("toast").textContent,
    restartHidden: document.getElementById("restartDlg").hidden,
  }));
  check("E: confirming the paid restart charges 25 coins and reloads a fresh level",
    afterPaid.coins === 5 && afterPaid.hudCoins === "5" && afterPaid.moves === 0 &&
      afterPaid.status === "playing" && afterPaid.toast === "-25 coins for the restart" && afterPaid.restartHidden,
    JSON.stringify({ afterPaid, toastBefore }));

  // win → Map
  await solveLevel(page);
  await page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 20000 });
  const winHero = await canvasStats(page, "#winHero");
  const win = await page.evaluate(() => ({
    title: document.getElementById("winTitle").textContent,
    eyebrow: document.getElementById("winEyebrow").textContent,
    stars: document.getElementById("winStars").textContent,
    starsLabel: document.getElementById("winStars").getAttribute("aria-label"),
    text: document.getElementById("winText").textContent,
    mapBtn: document.getElementById("winMap").textContent,
    quitBtn: document.getElementById("winQuit").textContent,
    nextBtn: document.getElementById("winNext").textContent,
    nextDisabled: document.getElementById("winNext").disabled,
    save: JSON.parse(localStorage.getItem("lanternTumble.save.v1")),
  }));
  check("E: winning opens the restyled dialog with mascot, stars, Map and Title buttons",
    win.title === "Level clear!" && win.eyebrow === "Level cleared" &&
      win.stars === "★★★" && win.starsLabel === "3 of 3 stars" &&
      /Level 4 cleared in \d+ moves?\. \+\d+ bamboo earned\./.test(win.text) &&
      win.mapBtn === "Map" && win.quitBtn === "Title" && win.nextBtn === "Next level" && !win.nextDisabled &&
      !!winHero && winHero.alpha > 500 && winHero.colors >= 6,
    JSON.stringify({ win: { ...win, save: undefined }, winHero }));
  check("E: the win records stars, advances current to level 5 and unlocks the next level",
    win.save.stars["4"] === 3 && win.save.current.mode === "journey" && win.save.current.level === 5 &&
      win.save.current.moves.length === 0 && win.save.unlocked === 10 && win.save.coins === 5,
    JSON.stringify(win.save.current) + " stars=" + JSON.stringify(win.save.stars));
  await page.screenshot({ path: path.join(SHOTS, "win-dialog.png") });

  await click(page, "winMap");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "mapScreen" && document.getElementById("winDlg").hidden);
  const mapAfter = await mapInfo(page);
  check("E: win Map opens the map with level 4 starred and level 5 marked current",
    mapAfter.n4Stars === "★★★" && mapAfter.done === 10 && mapAfter.locked === 190 &&
      mapAfter.current.length === 1 && mapAfter.current[0] === "5" && mapAfter.n5Current &&
      mapAfter.coinMap === "5",
    JSON.stringify(mapAfter));
  await click(page, "mapBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  check("E: map Back after a win returns to the title", (await activeScreen(page)) === "titleScreen" && (await page.evaluate(() => location.search)) === "");

  await click(page, "btnPlay");
  await waitGame(page, "journey", 5);
  check("E: Play after the win continues at level 5",
    (await text(page, "levelLabel")) === "Level 5" && (await page.evaluate(() => location.search)) === "?level=5");
  await click(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(page, "pauseQuit");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  check("E: pause Quit from level 5 returns to the title and keeps the journey current at 5",
    (await page.evaluate(() => location.search)) === "" && (await storedSave(page)).current.level === 5);
  check("E: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();

  // winQuit from level 1
  const w = await openPage(browser, {
    viewport: { width: 900, height: 640 },
    save: makeSave({ unlocked: 1, coins: 0, bamboo: 0, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=1",
  });
  await waitGame(w.page, "journey", 1);
  await solveLevel(w.page);
  await w.page.waitForFunction(() => !document.getElementById("winDlg").hidden, null, { timeout: 20000 });
  await click(w.page, "winQuit");
  await w.page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen" && document.getElementById("winDlg").hidden);
  const quit = await w.page.evaluate(() => ({
    screen: window.__app.screen, url: location.search, title: document.title,
    gameActive: document.getElementById("gameScreen").classList.contains("active"),
  }));
  check("E: win Title closes the dialog and returns to the title screen",
    quit.screen === "titleScreen" && quit.url === "" && quit.title === "Lantern Tumble" && !quit.gameActive,
    JSON.stringify(quit));
  check("E: win/quit context has zero errors", w.errors.length === 0, w.errors.join(" | "));
  await w.context.close();
}

async function scenarioF(browser) {
  group("F. how-to screen: painted diagram, rule text, Back and Got-it buttons");
  const { context, page, errors } = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({ unlocked: 1 }),
    query: "",
  });
  await waitTitle(page);
  await click(page, "btnHow");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "howScreen");
  const how = await page.evaluate(() => {
    const cv = document.getElementById("howCanvas");
    const t = document.getElementById("howScreen").textContent;
    return {
      w: cv.width, h: cv.height,
      hasGoal: t.includes("The goal"),
      hasSend: t.includes("1 · Send a troupe"),
      hasCap: t.includes("Solo 2, Duo 4, Trio 6"),
      hasCoins: t.includes("10 bamboo = 1 coin"),
      hasStuck: t.includes("Stuck?"),
      gotIt: document.getElementById("howGotIt").textContent,
    };
  });
  const stats = await canvasStats(page, "#howCanvas");
  check("F: how-to screen renders the 660×250 diagram canvas painted with textures and text",
    how.w === 660 && how.h === 250 && !!stats && stats.alpha > 1000 && stats.colors >= 8,
    JSON.stringify({ how, stats }));
  check("F: how-to copy covers goal, troupe sending, mat capacity, exchange rate and stuck help",
    how.hasGoal && how.hasSend && how.hasCap && how.hasCoins && how.hasStuck && /Got it/.test(how.gotIt),
    JSON.stringify(how));
  await click(page, "howBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  check("F: how-to Back returns to the title", (await activeScreen(page)) === "titleScreen");

  await click(page, "btnHow");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "howScreen");
  await click(page, "howGotIt");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");
  check("F: Got it - let's play returns to the title", (await activeScreen(page)) === "titleScreen" && (await page.evaluate(() => location.search)) === "");
  check("F: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioG(browser) {
  group("G. PWA: manifest/icons, SW control/cache, install prompt, update hidden, offline reload + play");
  const swSrc = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
  const swVersion = (swSrc.match(/const VERSION\s*=\s*"([^"]+)"/) || [])[1];
  const { context, page, errors } = await openPage(browser, { viewport: { width: 900, height: 640 }, query: "" });
  await waitTitle(page);
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller, null, { timeout: 30000 });
  await page.waitForFunction(async (ver) => {
    const keys = await caches.keys();
    if (!keys.includes(ver)) return false;
    const c = await caches.open(ver);
    const reqs = await c.keys();
    return reqs.some((r) => r.url.endsWith("/index.html")) && reqs.some((r) => r.url.endsWith("/styles.css")) &&
      reqs.some((r) => r.url.endsWith("/src/ui/screens.js"));
  }, swVersion, { timeout: 30000 });

  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const href = link ? link.href : null;
    const res = await fetch(href);
    const j = await res.json();
    const icons = [];
    for (const ic of j.icons || []) {
      const r = await fetch(new URL(ic.src, href));
      const b = await r.blob();
      icons.push({ src: ic.src, sizes: ic.sizes, purpose: ic.purpose || "", type: ic.type, status: r.status, bytes: b.size });
    }
    return { href, status: res.status, name: j.name, short: j.short_name, display: j.display, start: j.start_url, scope: j.scope, icons };
  });
  check("G: manifest is linked, fetchable and declares the app metadata and four icons",
    manifest.href.endsWith("/manifest.webmanifest") && manifest.status === 200 &&
      manifest.name === "Lantern Tumble" && manifest.display === "standalone" &&
      manifest.start === "./" && manifest.scope === "./" &&
      manifest.icons.length === 4 &&
      manifest.icons.every((i) => i.status === 200 && i.bytes > 100) &&
      manifest.icons.some((i) => i.sizes === "192x192") && manifest.icons.some((i) => i.sizes === "512x512") &&
      manifest.icons.some((i) => /maskable/.test(i.purpose)) && manifest.icons.some((i) => /svg/.test(i.type)),
    JSON.stringify(manifest));

  const cache = await page.evaluate(async (ver) => {
    const keys = await caches.keys();
    const out = { keys, urls: [], count: 0 };
    if (keys.includes(ver)) {
      const c = await caches.open(ver);
      const reqs = await c.keys();
      out.count = reqs.length;
      out.urls = reqs.map((r) => new URL(r.url).pathname);
    }
    return out;
  }, swVersion);
  const required = [
    "index.html", "styles.css", "manifest.webmanifest", "icon.svg", "favicon-32.png",
    "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png",
    "vendor/phaser/phaser.esm.min.js", "src/main.js", "src/ui/screens.js", "src/ui/model.js",
    "src/ui/previews.js", "src/platform/pwa.js", "src/render/textures.js", "src/engine/worker.js",
  ];
  const missing = required.filter((p) => !cache.urls.some((u) => u.endsWith("/" + p)));
  check("G: service worker is active, controls the page and precaches the v2 runtime into one versioned cache",
    cache.keys.length === 1 && cache.keys[0] === swVersion && cache.count >= 30 && missing.length === 0,
    JSON.stringify({ keys: cache.keys, count: cache.count, missing }));

  const flags = await page.evaluate(() => ({
    controlled: window.__app.pwa.controlled,
    updateShown: window.__app.pwa.updateShown,
    installAvailable: window.__app.pwa.installAvailable,
    installHidden: document.getElementById("btnInstall").hidden,
    updateHidden: document.getElementById("btnUpdate").hidden,
    iosHidden: document.getElementById("iosHint").hidden,
  }));
  check("G: update button hidden, install button hidden until prompted, iOS hint visible",
    flags.controlled && !flags.updateShown && !flags.installAvailable &&
      flags.installHidden && flags.updateHidden && !flags.iosHidden,
    JSON.stringify(flags));

  // synthetic beforeinstallprompt → install button → prompt()
  await page.evaluate(() => {
    window.__installPrompted = 0;
    const ev = new Event("beforeinstallprompt");
    ev.prompt = () => { window.__installPrompted++; };
    ev.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(ev);
  });
  const afterPromptEvent = await page.evaluate(() => ({
    hidden: document.getElementById("btnInstall").hidden,
    available: window.__app.pwa.installAvailable,
  }));
  await page.click("#btnInstall", { timeout: 10000 });
  await page.waitForFunction(() => window.__installPrompted === 1 && !window.__app.pwa.installAvailable, null, { timeout: 8000 });
  check("G: beforeinstallprompt reveals the install button and tapping it calls prompt()",
    afterPromptEvent.hidden === false && afterPromptEvent.available === true &&
      (await page.evaluate(() => window.__installPrompted)) === 1,
    JSON.stringify(afterPromptEvent));

  // offline reload, then start a level offline
  await context.setOffline(true);
  let offlineOk = true;
  try {
    await page.reload({ waitUntil: "load", timeout: 60000 });
    await waitTitle(page, 60000);
  } catch (e) { offlineOk = false; }
  const offlineTitle = offlineOk ? await page.evaluate(() => ({
    screen: window.__app.screen,
    titleActive: document.getElementById("titleScreen").classList.contains("active"),
    url: location.search,
    swControlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
  })) : null;
  check("G: offline reload serves the cached title screen through the service worker",
    offlineOk && offlineTitle && offlineTitle.screen === "titleScreen" && offlineTitle.titleActive &&
      offlineTitle.url === "" && offlineTitle.swControlled,
    JSON.stringify(offlineTitle));

  if (offlineOk) {
    await click(page, "btnPlay");
    await waitGame(page, "journey", 1, 90000);
    const offlineGame = await page.evaluate(() => {
      const s = window.__session.state;
      return {
        level: window.__session.level,
        mode: window.__session.mode,
        troupes: s.troupes.length,
        lanterns: s.rivers.reduce((a, l) => a + l.length, 0),
        mats: s.mats.length,
        url: location.search,
        label: document.getElementById("levelLabel").textContent,
        worker: window.__app.worker,
      };
    });
    check("G: a level starts and generates offline (worker + cached modules)",
      offlineGame.level === 1 && offlineGame.mode === "journey" && offlineGame.troupes === 4 &&
        offlineGame.lanterns === 10 && offlineGame.mats === 3 && offlineGame.url === "?level=1" &&
        offlineGame.label === "Level 1" && offlineGame.worker === true,
      JSON.stringify(offlineGame));
  }
  await context.setOffline(false);
  check("G: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioH(browser) {
  group("H. phone layout 390×844 @2x: title/map/shop/settings/how/game fit without horizontal overflow");
  const { context, page, errors } = await openPage(browser, {
    viewport: { width: 390, height: 844 }, dpr: 2, mobile: true, hasTouch: true,
    save: makeSave({ unlocked: 12, coins: 25, bamboo: 200, current: { mode: "journey", level: 3, moves: [] } }),
    query: "",
  });
  await waitTitle(page);

  const fits = (o) => o && o.docScrollW <= o.innerW + 1 && o.bodyScrollW <= o.innerW + 1 &&
    o.screenLeft >= -0.5 && o.screenRight <= o.innerW + 0.5 &&
    (!o.clientW || o.scrollW <= o.clientW + 1);

  const oTitle = await overflowOf(page);
  await page.screenshot({ path: path.join(SHOTS, "mobile-title.png") });
  check("H: phone title screen fits the 390px viewport (mascot, buttons, no horizontal overflow)",
    fits(oTitle) && oTitle.active === "titleScreen" && (await canvasStats(page, "#heroCanvas")).w === 340,
    JSON.stringify(oTitle));

  await click(page, "btnMap");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "mapScreen");
  const oMap = await overflowOf(page);
  const mapMobile = await mapInfo(page);
  await page.screenshot({ path: path.join(SHOTS, "mobile-map.png") });
  check("H: phone map screen renders all 20 panels/200 nodes inside the viewport",
    fits(oMap) && oMap.active === "mapScreen" && mapMobile.panels === 20 && mapMobile.nodes === 200,
    JSON.stringify({ oMap, panels: mapMobile.panels }));
  await click(page, "mapBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");

  await click(page, "btnShop");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "shopScreen");
  const oShop = await overflowOf(page);
  const rowsMobile = await shopRows(page);
  await page.screenshot({ path: path.join(SHOTS, "mobile-shop.png") });
  check("H: phone shop fits the viewport and draws 20 DPR2 preview canvases (152×116)",
    fits(oShop) && oShop.active === "shopScreen" && rowsMobile.length === 20 &&
      rowsMobile.every((r) => r.canvas && r.canvas.w === 152 && r.canvas.h === 116 && r.painted > 60 && r.colors >= 2),
    JSON.stringify({ oShop, bad: rowsMobile.filter((r) => !(r.canvas && r.canvas.w === 152 && r.painted > 60)).map((r) => r.id) }));
  await click(page, "shopBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");

  await click(page, "btnSettings");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "settingsScreen");
  const oSettings = await overflowOf(page);
  await page.screenshot({ path: path.join(SHOTS, "mobile-settings.png") });
  check("H: phone settings screen fits the viewport", fits(oSettings) && oSettings.active === "settingsScreen", JSON.stringify(oSettings));
  await click(page, "setBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");

  await click(page, "btnHow");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "howScreen");
  const oHow = await overflowOf(page);
  const howCss = await page.evaluate(() => {
    const cv = document.getElementById("howCanvas");
    const r = cv.getBoundingClientRect();
    return { cssW: r.width, cssH: r.height };
  });
  await page.screenshot({ path: path.join(SHOTS, "mobile-how.png") });
  check("H: phone how-to screen fits the viewport and scales the diagram canvas responsively",
    fits(oHow) && oHow.active === "howScreen" && howCss.cssW <= 390 && Math.abs(howCss.cssW / howCss.cssH - 660 / 250) < 0.05,
    JSON.stringify({ oHow, howCss }));
  await click(page, "howBack");
  await page.waitForFunction(() => document.querySelector(".screen.active") && document.querySelector(".screen.active").id === "titleScreen");

  await click(page, "btnPlay");
  await waitGame(page, "journey", 3);
  const mobileGame = await page.evaluate(() => {
    const cv = document.querySelector("#stage canvas");
    const r = cv.getBoundingClientRect();
    const hud = document.getElementById("hud").getBoundingClientRect();
    const dock = document.getElementById("dock").getBoundingClientRect();
    return {
      canvas: { w: cv.width, h: cv.height, cssW: r.width, cssH: r.height },
      scW: window.__scene.W, dpr: window.__scene.dpr,
      hud: { left: hud.left, right: hud.right, top: hud.top },
      dock: { left: dock.left, right: dock.right, bottom: dock.bottom },
      innerW: window.innerWidth, innerH: window.innerHeight,
      docScrollW: document.documentElement.scrollWidth,
    };
  });
  await page.screenshot({ path: path.join(SHOTS, "mobile-game.png") });
  check("H: phone game screen fills 390×844 at DPR2 with HUD/dock inside the viewport",
    mobileGame.canvas.w === 780 && mobileGame.canvas.h === 1688 &&
      mobileGame.canvas.cssW === 390 && mobileGame.canvas.cssH === 844 &&
      mobileGame.scW === 390 && mobileGame.dpr === 2 &&
      mobileGame.hud.left >= -0.5 && mobileGame.hud.right <= 390.5 &&
      mobileGame.dock.left >= -0.5 && mobileGame.dock.right <= 390.5 &&
      mobileGame.docScrollW <= 391,
    JSON.stringify(mobileGame));
  check("H: zero page/console errors", errors.length === 0, errors.join(" | "));
  await context.close();
}

async function scenarioI(browser) {
  group("I. journey gate: no jumping ahead, and the 500-coin skip");

  /* --- a fresh player: only the frontier is open --- */
  const fresh = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({ unlocked: 1, coins: 0, bamboo: 120, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=1",
  });
  await waitGame(fresh.page, "journey", 1);
  const nav = await fresh.page.evaluate(() => ({
    nextDisabled: document.getElementById("btnNextLevel").disabled,
    prevDisabled: document.getElementById("btnPrevLevel").disabled,
    level: window.__session.level,
  }));
  check("I: the next arrow is disabled on the frontier level - no jumping ahead",
    nav.nextDisabled === true && nav.prevDisabled === true && nav.level === 1, JSON.stringify(nav));

  await click(fresh.page, "btnPause");
  await fresh.page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  const pauseOffer = await fresh.page.evaluate(() => {
    const b = document.getElementById("pauseSkip");
    return { hidden: b.hidden, disabled: b.disabled, text: b.textContent.trim(), cost: window.__app.skipCost };
  });
  check("I: the pause menu offers the skip but refuses it without the coins",
    pauseOffer.hidden === false && pauseOffer.disabled === true &&
      pauseOffer.text.includes(String(pauseOffer.cost) + " coins"),
    JSON.stringify(pauseOffer));
  await click(fresh.page, "pauseQuit");
  await fresh.page.waitForFunction(() => document.querySelector(".screen.active").id === "titleScreen");
  await click(fresh.page, "btnMap");
  await fresh.page.waitForFunction(() => document.querySelector(".screen.active").id === "mapScreen");
  const map = await fresh.page.evaluate(() => {
    const nodes = [...document.querySelectorAll("#placeList .node")];
    const frontier = nodes.find((n) => n.classList.contains("next"));
    const btn = document.getElementById("mapSkip");
    const panel = document.getElementById("mapSkipPanel");
    return {
      locked: nodes.filter((n) => n.classList.contains("locked")).length,
      nextCount: nodes.filter((n) => n.classList.contains("next")).length,
      nextLevel: frontier ? frontier.dataset.level : null,
      nextLabel: frontier ? frontier.getAttribute("aria-label") : null,
      panelHidden: panel ? panel.hidden : null,
      btnDisabled: btn ? btn.disabled : null,
      btnText: btn ? btn.textContent.trim() : null,
      panelText: (document.getElementById("mapSkipText") || {}).textContent || "",
      cost: window.__app.skipCost,
    };
  });
  check("I: the map locks all 199 levels above the frontier and marks the frontier 'next up'",
    map.locked === 199 && map.nextCount === 1 && map.nextLevel === "1" && /next up/.test(map.nextLabel || ""),
    JSON.stringify(map));
  check("I: the map offers the skip but refuses it without the coins",
    map.panelHidden === false && map.btnDisabled === true &&
      map.btnText.includes(String(map.cost) + " coins") && map.panelText.includes(String(map.cost) + " coins"),
    JSON.stringify(map));
  check("I: zero page/console errors", fresh.errors.length === 0, fresh.errors.join(" | "));
  await fresh.context.close();

  /* --- a deep link cannot jump ahead of the frontier either --- */
  const deep = await openPage(browser, {
    save: makeSave({ unlocked: 1, coins: 0, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=50",
  });
  await deep.page.waitForFunction(() => window.__app && window.__app.loaded && !window.__session.loading, null, { timeout: 60000 });
  await deep.page.waitForFunction(() => /locked/i.test(document.getElementById("toast").textContent), null, { timeout: 10000 });
  const deepState = await deep.page.evaluate(() => ({
    level: window.__session.level, url: location.search,
    toast: document.getElementById("toast").textContent,
  }));
  check("I: a ?level=50 deep link is clamped to the frontier and says so",
    deepState.level === 1 && deepState.url === "?level=1" && /locked/i.test(deepState.toast), JSON.stringify(deepState));
  check("I: deep-link context has zero errors", deep.errors.length === 0, deep.errors.join(" | "));
  await deep.context.close();

  /* --- a player with coins buys past the level that blocks them --- */
  const rich = await openPage(browser, {
    viewport: { width: 1000, height: 720 },
    save: makeSave({ unlocked: 1, coins: 100, bamboo: 120, current: { mode: "journey", level: 1, moves: [] } }),
    query: "",
  });
  await waitTitle(rich.page);
  await click(rich.page, "btnPlay");
  await waitGame(rich.page, "journey", 1);
  await click(rich.page, "btnPause");
  await rich.page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  const richPause = await rich.page.evaluate(() => {
    const b = document.getElementById("pauseSkip");
    return { hidden: b.hidden, disabled: b.disabled, text: b.textContent.trim(), cost: window.__app.skipCost };
  });
  check("I: standing on the frontier, the pause menu offers the skip at the skip price",
    richPause.hidden === false && richPause.disabled === false && /Skip level 1/.test(richPause.text) &&
      richPause.text.includes(String(richPause.cost) + " coins"), JSON.stringify(richPause));
  await rich.page.keyboard.press("Escape");
  await rich.page.waitForFunction(() => document.getElementById("pauseDlg").hidden);

  await click(rich.page, "btnPause");
  await rich.page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(rich.page, "pauseQuit");
  await rich.page.waitForFunction(() => document.querySelector(".screen.active").id === "titleScreen");
  await click(rich.page, "btnMap");
  await rich.page.waitForFunction(() => document.querySelector(".screen.active").id === "mapScreen");
  const offer = await rich.page.evaluate(() => {
    const btn = document.getElementById("mapSkip");
    return {
      hidden: document.getElementById("mapSkipPanel").hidden,
      disabled: btn.disabled, text: btn.textContent.trim(), cost: window.__app.skipCost,
    };
  });
  check("I: the map offers the skip at the skip price", offer.hidden === false && offer.disabled === false &&
    offer.text.includes(String(offer.cost) + " coins"), JSON.stringify(offer));

  await click(rich.page, "mapSkip");
  await rich.page.waitForFunction(() => !document.getElementById("skipDlg").hidden);
  const dlg = await rich.page.evaluate(() => ({
    title: document.getElementById("skipTitle").textContent,
    msg: document.getElementById("skipMsg").textContent,
    yes: document.getElementById("skipYes").textContent.trim(),
    coins: window.__session.save.coins,
    cost: window.__app.skipCost,
  }));
  check("I: the skip asks first, names the price and charges nothing yet",
    /Skip level 1/.test(dlg.title) && dlg.msg.includes(String(dlg.cost) + " coins") &&
      dlg.yes.includes(String(dlg.cost)) && dlg.coins === 100,
    JSON.stringify(dlg));

  await click(rich.page, "skipNo");
  await rich.page.waitForFunction(() => document.getElementById("skipDlg").hidden);
  const cancelled = await rich.page.evaluate(() => ({
    coins: window.__session.save.coins, unlocked: window.__session.save.unlocked, level: window.__session.level,
  }));
  check("I: cancelling the skip changes nothing",
    cancelled.coins === 100 && cancelled.unlocked === 1 && cancelled.level === 1, JSON.stringify(cancelled));

  await click(rich.page, "mapSkip");
  await rich.page.waitForFunction(() => !document.getElementById("skipDlg").hidden);
  await click(rich.page, "skipYes");
  await waitGame(rich.page, "journey", 2);
  const after = await rich.page.evaluate(() => ({
    coins: window.__session.save.coins,
    unlocked: window.__session.save.unlocked,
    skipped: window.__session.save.skipped,
    current: window.__session.save.current,
    level: window.__session.level,
    url: location.search,
    screen: window.__app.screen,
    nextDisabled: document.getElementById("btnNextLevel").disabled,
  }));
  check("I: buying the skip charges the skip price, marks the level skipped and opens the next one",
    after.coins === 50 && after.unlocked === 2 && after.skipped && after.skipped["1"] === true &&
      after.current && after.current.level === 2 && after.current.moves.length === 0 &&
      after.level === 2 && after.url === "?level=2" && after.screen === "gameScreen" &&
      after.nextDisabled === true, JSON.stringify(after));
  const stored = await storedSave(rich.page);
  check("I: the skip is written to the save",
    stored && stored.skipped && stored.skipped["1"] === true && stored.unlocked === 2 && stored.coins === 50,
    JSON.stringify(stored && { skipped: stored.skipped, unlocked: stored.unlocked, coins: stored.coins }));

  await rich.page.reload({ waitUntil: "load" });
  await rich.page.waitForFunction(() => window.__app && window.__app.ready && window.__app.loaded, null, { timeout: 60000 });
  const reloaded = await rich.page.evaluate(() => ({
    skipped: window.__session.save.skipped, unlocked: window.__session.save.unlocked,
    coins: window.__session.save.coins,
  }));
  check("I: the skipped level survives a reload",
    reloaded.skipped && reloaded.skipped["1"] === true && reloaded.unlocked === 2 && reloaded.coins === 50,
    JSON.stringify(reloaded));

  await rich.page.evaluate(() => window.__app.showMap());
  await rich.page.waitForFunction(() => document.querySelector(".screen.active").id === "mapScreen");
  const mapAfter = await rich.page.evaluate(() => {
    const n1 = document.querySelector('.node[data-level="1"]');
    const n2 = document.querySelector('.node[data-level="2"]');
    const n3 = document.querySelector('.node[data-level="3"]');
    return {
      skipped: n1 ? n1.classList.contains("skipped") : null,
      n2Next: n2 ? n2.classList.contains("next") : null,
      n3Locked: n3 ? n3.classList.contains("locked") : null,
      n1Label: n1 ? n1.getAttribute("aria-label") : null,
    };
  });
  check("I: the map shows level 1 as skipped and level 2 as the new frontier",
    mapAfter.skipped === true && mapAfter.n2Next === true && mapAfter.n3Locked === true &&
      /skipped/.test(mapAfter.n1Label || ""), JSON.stringify(mapAfter));
  check("I: zero page/console errors", rich.errors.length === 0, rich.errors.join(" | "));
  await rich.context.close();

  /* --- the pause menu can buy the skip too --- */
  const viaPause = await openPage(browser, {
    save: makeSave({ unlocked: 1, coins: 100, bamboo: 120, current: { mode: "journey", level: 1, moves: [] } }),
    query: "?level=1",
  });
  await waitGame(viaPause.page, "journey", 1);
  await click(viaPause.page, "btnPause");
  await viaPause.page.waitForFunction(() => !document.getElementById("pauseDlg").hidden);
  await click(viaPause.page, "pauseSkip");
  await viaPause.page.waitForFunction(() => !document.getElementById("skipDlg").hidden);
  await click(viaPause.page, "skipYes");
  await waitGame(viaPause.page, "journey", 2);
  const pauseBuy = await viaPause.page.evaluate(() => ({
    coins: window.__session.save.coins, skipped: window.__session.save.skipped,
    unlocked: window.__session.save.unlocked, level: window.__session.level,
  }));
  check("I: the pause menu can buy the skip as well",
    pauseBuy.coins === 50 && pauseBuy.skipped && pauseBuy.skipped["1"] === true &&
      pauseBuy.unlocked === 2 && pauseBuy.level === 2, JSON.stringify(pauseBuy));
  check("I: zero page/console errors", viaPause.errors.length === 0, viaPause.errors.join(" | "));
  await viaPause.context.close();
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
