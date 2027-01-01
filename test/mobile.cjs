/* Lantern Tumble - mobile playtest (v2 app).
 *
 * Port of the legacy mobile-playtest.js: emulated iPhone 13 and a small
 * 360x640 phone with touch input. Checks the shop scroll/overflow/previews,
 * tap-target sizes, buying a panda by tapping, Settings -> Custom panda
 * artwork loading panda.png and using it on the board with the team colour
 * scarf, touch taps (instant tap + drift) moving troupes, the hint helper,
 * landscape phone and small-phone layouts.
 *
 * Usage:
 *   NODE_PATH=/tmp/pwrun/node_modules node test/mobile.cjs
 */
const { chromium, devices } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const BASE = process.env.GAME_URL || "http://localhost:8123/";
const SHOTS = process.env.SHOTS || "/tmp/v2-phase5-mobile";
const SAVE_KEY = "lanternTumble.save.v1";
const results = [];
const errors = [];
const ok = (name, cond, info) => {
  results.push((cond ? "PASS " : "FAIL ") + name + (info ? "  [" + info + "]" : ""));
  if (!cond) errors.push("FAILED: " + name + (info ? " -- " + info : ""));
};
fs.mkdirSync(SHOTS, { recursive: true });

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

function wirePage(page, errs, label) {
  page.on("pageerror", (e) => errs.push(label + " PAGEERROR " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errs.push(label + " CONSOLE " + m.text());
  });
}
async function seedSave(context) {
  await context.addInitScript(({ key, data }) => {
    try {
      if (!sessionStorage.getItem("__v2_seed_done")) {
        localStorage.setItem(key, JSON.stringify(data));
        sessionStorage.setItem("__v2_seed_done", "1");
      }
    } catch (e) {}
  }, { key: SAVE_KEY, data: makeSave() });
}
async function waitTitle(page) {
  await page.waitForFunction(() => {
    const app = window.__app, sc = window.__scene;
    return app && app.screens && app.renderer && sc && app.screen === "titleScreen";
  }, null, { timeout: 60000 });
  await page.waitForTimeout(150);
}
async function waitGame(page, mode, level) {
  await page.waitForFunction(({ mode, level }) => {
    const app = window.__app, s = window.__session, sc = window.__scene;
    return app && app.loaded && !s.loading && s.mode === mode && (level == null || s.level === level) &&
      s.state && sc && sc.ready && app.screen === "gameScreen";
  }, { mode, level }, { timeout: 90000 });
  await page.waitForTimeout(100);
}
const clickId = (page, id) => page.evaluate((id) => {
  const el = document.getElementById(id);
  if (!el) throw new Error("missing element #" + id);
  el.click();
  return true;
}, id);
const waitScreen = (page, id, timeout = 30000) => page.waitForFunction((sid) => {
  const el = document.getElementById(sid);
  return el && el.classList.contains("active");
}, id, { timeout });
/* Play can start loading the scene/custom textures in the same tick; under
   headless SwiftShader give the screen switch a retry instead of flaking. */
const startFromTitle = async (page) => {
  await clickId(page, "btnPlay");
  try {
    await waitScreen(page, "gameScreen", 25000);
  } catch (e) {
    await clickId(page, "btnPlay");
    await waitScreen(page, "gameScreen", 60000);
  }
};
const waitIdle = (page, timeout = 60000) => page.waitForFunction(
  () => window.__session && !window.__session.animBusy && !window.__session.loading,
  null, { timeout }
);

async function headPoint(page, id) {
  return page.evaluate((tid) => {
    const s = window.__session;
    const t = s.state.troupes.find((x) => x.id === tid);
    if (!t) return null;
    const L = window.__scene.layout;
    const rect = document.querySelector("#stage canvas").getBoundingClientRect();
    return {
      x: rect.left + L.originX + (t.head[0] + ((t.head[1] & 1) ? 0.5 : 0)) * L.hexW,
      y: rect.top + L.originY + t.head[1] * 1.5 * L.R,
    };
  }, id);
}

(async () => {
  const browser = await chromium.launch();

  // ---------- phone portrait ----------
  const phone = devices["iPhone 13"];
  const ctx = await browser.newContext({ ...phone });
  await seedSave(ctx);
  const page = await ctx.newPage();
  const errs = [];
  wirePage(page, errs, "phone");
  console.log("device:", phone.viewport.width + "x" + phone.viewport.height, "dpr", phone.deviceScaleFactor, "touch", phone.hasTouch);

  await page.goto(BASE, { waitUntil: "load" });
  await waitTitle(page);

  // ---- shop on a phone ----
  await clickId(page, "btnShop");
  await waitScreen(page, "shopScreen");
  await page.waitForTimeout(500);

  const shop = await page.evaluate(() => {
    const rows = [...document.querySelectorAll("#shopScreen .shopItem")];
    const panels = [...document.querySelectorAll("#shopScreen .panel")].map((p) => ({
      head: p.querySelector("h2").textContent,
      rows: p.querySelectorAll(".shopItem").length,
      height: Math.round(p.getBoundingClientRect().height),
    }));
    let blank = 0, painted = 0;
    rows.forEach((r) => {
      const cv = r.querySelector("canvas.shopIcon");
      if (!cv) { blank++; return; }
      const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) n++;
      painted += n;
      if (n < 20) blank++;
    });
    const btns = [...document.querySelectorAll("#shopScreen .shopItem button")].map((b) => {
      const r = b.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), txt: b.textContent.trim() };
    });
    const icon = document.querySelector(".shopIcon").getBoundingClientRect();
    return {
      rows: rows.length, blank, painted, panels,
      minBtnH: Math.min(...btns.map((b) => b.h)),
      minBtnW: Math.min(...btns.map((b) => b.w)),
      iconW: Math.round(icon.width), iconH: Math.round(icon.height),
      docW: document.documentElement.scrollWidth,
      winW: document.documentElement.clientWidth,
      scrollH: document.querySelector("#shopScreen .scroll").scrollHeight,
    };
  });
  console.log("SHOP", JSON.stringify(shop));
  ok("the shop lists all 20 items", shop.rows === 20, shop.rows + " rows");
  ok("every shop item draws a preview", shop.blank === 0, shop.painted + " painted px");
  ok("no horizontal overflow on the shop", shop.docW <= shop.winW + 1, shop.docW + "/" + shop.winW);
  ok("shop buttons are big enough to tap", shop.minBtnH >= 38 && shop.minBtnW >= 44, "min " + shop.minBtnW + "x" + shop.minBtnH);

  for (const [file, sel] of [["m-shop-helpers", "#shopHelpers"], ["m-shop-pandas", "#shopPandas"], ["m-shop-shapes", "#shopShapes"], ["m-shop-patterns", "#shopPatterns"]]) {
    await page.locator(sel).scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.locator(sel).screenshot({ path: path.join(SHOTS, file + ".png") });
  }
  await page.screenshot({ path: path.join(SHOTS, "m-shop-full.png") });

  // ---- buy a panda by tapping ----
  await page.evaluate(() => { window.__session.save.coins = 500; });
  await page.locator("#shopPandas .shopItem").nth(3).scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.locator("#shopPandas .shopItem").nth(3).locator("button").tap();
  await page.waitForFunction(() => window.__session.save.panda === "star", null, { timeout: 10000 }).catch(() => {});
  const bought = await page.evaluate(() => {
    const s = window.__session.save;
    return { panda: s.panda, owned: s.ownedPandas.slice(), bamboo: s.bamboo, coins: s.coins };
  });
  ok("tapping buys and equips a panda design", bought.panda === "star" && bought.owned.includes("star"), JSON.stringify(bought));

  // ---- settings: custom panda artwork ----
  const hasPandaFile = await page.evaluate(() => new Promise((res) => {
    const u = new URL("./panda.png", location.href).href;
    fetch(u, { method: "HEAD" }).then((r) => res(r.ok)).catch(() => res(false));
  }));
  if (!hasPandaFile) console.log("NOTE: no panda.png next to index.html - the custom panda checks are skipped.");
  await clickId(page, "shopBack");
  await waitScreen(page, "titleScreen");
  await clickId(page, "btnSettings");
  await waitScreen(page, "settingsScreen");
  await page.waitForTimeout(300);
  await page.locator("#setCustomPanda").scrollIntoViewIfNeeded();
  const box = await page.locator("#setCustomPanda").boundingBox();
  console.log("custom panda checkbox box:", JSON.stringify(box));
  await page.locator("#setCustomPanda").tap();
  await page.waitForFunction(() => window.__session.save.settings.customPanda === true, null, { timeout: 10000 }).catch(() => {});
  let custom = null;
  if (hasPandaFile) {
    await page.waitForFunction(() => {
      const t = document.getElementById("toast");
      return t && t.textContent.indexOf("Custom panda loaded") !== -1;
    }, null, { timeout: 15000 }).catch(() => {});
    custom = await page.evaluate(async () => {
      const T = await import(new URL("./src/render/textures.js", location.href).href);
      return { setting: window.__session.save.settings.customPanda, loaded: T.hasCustomPandaImage() };
    });
    ok("the custom panda switch loads panda.png", custom.setting === true && custom.loaded, JSON.stringify(custom));
  } else {
    console.log("SKIPPED: the custom panda switch (no panda.png in this folder)");
  }
  ok("the settings checkbox is a usable tap target", box.width >= 22 && box.height >= 22, box.width + "x" + box.height);
  await page.locator("#settingsScreen .panel").screenshot({ path: path.join(SHOTS, "m-settings.png") });

  // ---- the board with the custom panda ----
  await clickId(page, "setBack");
  await waitScreen(page, "titleScreen");
  await startFromTitle(page);
  await waitGame(page, "journey", 1);
  await waitIdle(page);
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOTS, "m-board-custom.png") });
  await page.locator("#stage").screenshot({ path: path.join(SHOTS, "m-board-custom-stage.png") });

  const board = await page.evaluate(async () => {
    const T = await import(new URL("./src/render/textures.js", location.href).href);
    const E = await import(new URL("./src/engine/index.js", location.href).href);
    const sc = window.__scene;
    const cv = document.querySelector("#stage canvas");
    const troupes = Array.from(sc.views.troupes.values());
    const keys = sc.textures.getTextureKeys();
    const troupeKeys = troupes.map((v) => (v.pandas && v.pandas[0] && v.pandas[0].texture ? v.pandas[0].texture.key : null));
    const matPandaKeys = sc.views.mats.map((v) => (v.panda && v.panda.texture ? v.panda.texture.key : null));
    const customKeys = keys.filter((k) => k.startsWith("panda_custom_"));
    /* sample the baked custom texture canvas for the team-colour scarf band */
    let scarfPx = 0, texCanvas = false;
    const s = window.__session;
    const t = s.state.troupes[0];
    const firstKey = troupeKeys[0];
    if (firstKey && firstKey.startsWith("panda_custom_")) {
      const tex = sc.textures.get(firstKey);
      const src = tex && tex.getSourceImage ? tex.getSourceImage() : null;
      if (src && typeof src.getContext === "function") {
        texCanvas = true;
        const col = E.COLOURS.find((c) => c.id === t.colour) || E.COLOURS[0];
        const hex = col.hex.replace("#", "");
        const cr = parseInt(hex.slice(0, 2), 16), cg = parseInt(hex.slice(2, 4), 16), cb = parseInt(hex.slice(4, 6), 16);
        const cx = src.getContext("2d");
        const d = cx.getImageData(0, 0, src.width, src.height).data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] > 200 && Math.abs(d[i] - cr) <= 6 && Math.abs(d[i + 1] - cg) <= 6 && Math.abs(d[i + 2] - cb) <= 6) scarfPx++;
        }
      }
    }
    return {
      customImage: T.hasCustomPandaImage(),
      canvas: cv ? cv.width + "x" + cv.height : null,
      troupeKeys, matPandaKeys, customKeys: customKeys.slice(0, 4),
      texCanvas, scarfPx,
      firstColour: t.colour,
    };
  });
  console.log("BOARD", JSON.stringify(board));
  ok("the board renders with the custom panda",
    board.customImage === true && board.canvas && board.troupeKeys.length > 0 &&
      board.troupeKeys.every((k) => /^panda_custom_\d+_[a-z]+$/.test(k || "")) &&
      board.matPandaKeys.every((k) => /^panda_custom_\d+_[a-z]+$/.test(k || "")) &&
      board.customKeys.length > 0,
    JSON.stringify(board));
  ok("the custom panda keeps a team-colour band", board.texCanvas && board.scarfPx > 20,
    board.scarfPx + " scarf px on " + board.firstColour);

  // ---- touch input still works ----
  const firstTap = await page.evaluate(() => {
    const s = window.__session;
    const t = s.state.troupes[0];
    const p = { head: t.head.slice() };
    const L = window.__scene.layout;
    const r = document.querySelector("#stage canvas").getBoundingClientRect();
    return {
      id: t.id,
      x: r.left + L.originX + (p.head[0] + ((p.head[1] & 1) ? 0.5 : 0)) * L.hexW,
      y: r.top + L.originY + p.head[1] * 1.5 * L.R,
      moves: s.moves,
    };
  });
  await page.touchscreen.tap(firstTap.x, firstTap.y);
  await page.waitForTimeout(900);
  const afterFirst = await page.evaluate(() => ({ moves: window.__session.moves, status: window.__session.state.status }));
  ok("a touch tap still moves a troupe",
    afterFirst.moves === firstTap.moves + 1 || afterFirst.status !== "playing", JSON.stringify(afterFirst));
  await waitIdle(page);

  // ---- a single tap must be enough: no long press, no hold ----
  // Raw touch events let us press and release with no hold at all, and let
  // the finger drift a few pixels before it lifts (what a real thumb does).
  const cdp = await ctx.newCDPSession(page);
  const raw = await page.evaluate(async () => {
    const E = await import(new URL("./src/engine/index.js", location.href).href);
    const s = window.__session;
    const id = E.movableIds(s.state)[0];
    const tr = s.state.troupes.find((x) => x.id === id);
    if (!tr) return null;
    const L = window.__scene.layout;
    const r = document.querySelector("#stage canvas").getBoundingClientRect();
    return {
      id,
      x: r.left + L.originX + (tr.head[0] + ((tr.head[1] & 1) ? 0.5 : 0)) * L.hexW,
      y: r.top + L.originY + tr.head[1] * 1.5 * L.R,
    };
  });
  if (raw) {
    await waitIdle(page);
    const bRaw = await page.evaluate(() => ({ moves: window.__session.moves, ids: window.__session.state.troupes.map((x) => x.id) }));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: raw.x, y: raw.y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForFunction((b) => window.__session.moves > b, bRaw.moves, { timeout: 15000 }).catch(() => {});
    await waitIdle(page);
    const aRaw = await page.evaluate(() => ({ moves: window.__session.moves, ids: window.__session.state.troupes.map((x) => x.id) }));
    ok("an instant tap (no hold) moves a troupe", aRaw.moves === bRaw.moves + 1, JSON.stringify(aRaw));

    const raw2 = await page.evaluate(async () => {
      const E = await import(new URL("./src/engine/index.js", location.href).href);
      const s = window.__session;
      const id = E.movableIds(s.state)[0];
      const tr = s.state.troupes.find((x) => x.id === id);
      if (!tr) return null;
      const L = window.__scene.layout;
      const r = document.querySelector("#stage canvas").getBoundingClientRect();
      return {
        id,
        x: r.left + L.originX + (tr.head[0] + ((tr.head[1] & 1) ? 0.5 : 0)) * L.hexW,
        y: r.top + L.originY + tr.head[1] * 1.5 * L.R,
      };
    });
    if (raw2) {
      await waitIdle(page);
      const b2 = await page.evaluate(() => ({ moves: window.__session.moves, ids: window.__session.state.troupes.map((x) => x.id) }));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: raw2.x, y: raw2.y }] });
      await page.waitForTimeout(40);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: raw2.x + 6, y: raw2.y + 5 }] });
      await page.waitForTimeout(40);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForFunction((b) => window.__session.moves > b, b2.moves, { timeout: 15000 }).catch(() => {});
      await waitIdle(page);
      const a2 = await page.evaluate(() => ({ moves: window.__session.moves, ids: window.__session.state.troupes.map((x) => x.id) }));
      ok("a tap that drifts before release still moves the pressed troupe",
        a2.moves === b2.moves + 1 && !a2.ids.includes(raw2.id), JSON.stringify({ b2, a2 }));
    }
  } else {
    ok("a movable troupe is available for the raw touch checks", false, "none movable");
  }

  // ---- hint helper ----
  await clickId(page, "hHint");
  await page.waitForFunction(() => window.__session.focusId != null, null, { timeout: 20000 }).catch(() => {});
  const hint = await page.evaluate(() => ({ focus: window.__session.focusId, helpers: window.__session.save.helpers.hint }));
  ok("the hint highlights a troupe on mobile", hint.focus != null, JSON.stringify(hint));

  // ---- landscape phone ----
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(SHOTS, "m-landscape-board.png") });
  const land = await page.evaluate(() => ({
    docW: document.documentElement.scrollWidth,
    winW: document.documentElement.clientWidth,
    boardH: Math.round(document.querySelector("#stage canvas").getBoundingClientRect().height),
  }));
  console.log("LANDSCAPE", JSON.stringify(land));
  ok("landscape phone fits without sideways scrolling", land.docW <= land.winW + 1 && land.boardH > 150, JSON.stringify(land));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await clickId(page, "btnPause");
  await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden, null, { timeout: 10000 }).catch(() => {});
  await clickId(page, "pauseQuit");
  await waitScreen(page, "titleScreen");
  await clickId(page, "btnShop");
  await waitScreen(page, "shopScreen");
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(SHOTS, "m-shop-full.png") });
  ok("phone run has no page or console errors", errs.length === 0, errs.join(" | "));
  await ctx.close();

  // ---------- small phone (360x640) ----------
  const ctx2 = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: phone.userAgent });
  await seedSave(ctx2);
  const p2 = await ctx2.newPage();
  const errs2 = [];
  wirePage(p2, errs2, "small");
  await p2.goto(BASE, { waitUntil: "load" });
  await waitTitle(p2);
  await clickId(p2, "btnShop");
  await waitScreen(p2, "shopScreen");
  await p2.waitForTimeout(700);
  const small = await p2.evaluate(() => {
    const rows = [...document.querySelectorAll("#shopScreen .shopItem")];
    let blank = 0;
    rows.forEach((r) => {
      const cv = r.querySelector("canvas.shopIcon");
      const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) n++;
      if (n < 20) blank++;
    });
    const btns = [...document.querySelectorAll("#shopScreen .shopItem button")].map((b) => Math.round(b.getBoundingClientRect().height));
    return {
      docW: document.documentElement.scrollWidth,
      winW: document.documentElement.clientWidth,
      blank,
      minBtnH: Math.min(...btns),
    };
  });
  console.log("SMALL PHONE", JSON.stringify(small));
  ok("small phone: no sideways scrolling in the shop", small.docW <= small.winW + 1, small.docW + "/" + small.winW);
  ok("small phone: every preview still draws", small.blank === 0);
  ok("small phone: buttons meet the 44px touch target", small.minBtnH >= 44, small.minBtnH + "px");
  await p2.locator("#shopPandas").screenshot({ path: path.join(SHOTS, "m-small-shop-pandas.png") });
  await clickId(p2, "shopBack");
  await waitScreen(p2, "titleScreen");
  await startFromTitle(p2);
  await waitGame(p2, "journey", 1);
  await waitIdle(p2);
  await p2.waitForTimeout(800);
  await p2.screenshot({ path: path.join(SHOTS, "m-small-board.png") });
  const smallBoard = await p2.evaluate(() => ({
    docW: document.documentElement.scrollWidth,
    winW: document.documentElement.clientWidth,
    boardH: Math.round(document.querySelector("#stage canvas").getBoundingClientRect().height),
  }));
  ok("small phone: the board still fits", smallBoard.docW <= smallBoard.winW + 1 && smallBoard.boardH > 180, JSON.stringify(smallBoard));
  ok("small phone runs without errors", errs2.length === 0, errs2.join(" | "));
  await ctx2.close();

  await browser.close();
  console.log(results.join("\n"));
  console.log(errs.concat(errs2).length ? "\nERRORS:\n" + errs.concat(errs2).join("\n") : "\nNO PAGE ERRORS");
  process.exit(results.some((r) => r.startsWith("FAIL")) || errs.concat(errs2).length ? 1 : 0);
})();
