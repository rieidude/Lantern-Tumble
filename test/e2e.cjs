/* Lantern Tumble - end-to-end browser test (v2 app).
 *
 * Port of the legacy playwright-e2e.js suite to the Phaser 4 / ES-module app:
 * title -> Play, real pointer taps to play a level to the win dialog, undo,
 * replay-half bamboo, screens/shop previews, purchases, settings/how-to,
 * helpers, audio buses, restart charge dialog + refusal, coin exchange,
 * spare-mat unstick, nightly keeps the journey, reload persistence and
 * damaged-save repair.
 *
 * Usage:
 *   NODE_PATH=/tmp/pwrun/node_modules node test/e2e.cjs
 *   GAME_URL=http://localhost:8123/ NODE_PATH=... node test/e2e.cjs
 */
const { chromium } = require("playwright");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const BASE = process.env.GAME_URL || "http://localhost:8123/";
const SAVE_KEY = "lanternTumble.save.v1";
const ALL_TIPS = { trio: true, rocks: true, sleepy: true, gates: true, misty: true, twin: true };
const results = [];
const errors = [];
const ok = (name, cond, extra) => {
  results.push((cond ? "PASS " : "FAIL ") + name + (extra && !cond ? " -- " + extra : ""));
  if (!cond) errors.push("FAILED: " + name + (extra ? " -- " + extra : ""));
};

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

let engine = null;

(async () => {
  engine = await import(pathToFileURL(path.resolve(__dirname, "../src/engine/index.js")).href);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(({ key, data }) => {
    try {
      if (!sessionStorage.getItem("__v2_seed_done")) {
        localStorage.setItem(key, JSON.stringify(data));
        sessionStorage.setItem("__v2_seed_done", "1");
      }
    } catch (e) {}
  }, { key: SAVE_KEY, data: makeSave() });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errors.push("CONSOLE " + m.text());
  });

  const waitTitle = async () => {
    await page.waitForFunction(() => {
      const app = window.__app, sc = window.__scene;
      return app && app.screens && app.renderer && sc && app.screen === "titleScreen";
    }, null, { timeout: 60000 });
    await page.waitForTimeout(120);
  };
  const waitGame = async (mode, level, timeout = 90000) => {
    await page.waitForFunction(({ mode, level }) => {
      const app = window.__app, s = window.__session, sc = window.__scene;
      return app && app.loaded && !s.loading && s.mode === mode && (level == null || s.level === level) &&
        s.state && sc && sc.ready && app.screen === "gameScreen" && app.mode === mode &&
        (level == null || app.level === level);
    }, { mode, level }, { timeout });
    await page.waitForTimeout(80);
  };
  const clickId = (id) => page.evaluate((id) => {
    const el = document.getElementById(id);
    if (!el) throw new Error("missing element #" + id);
    el.click();
    return true;
  }, id);
  const waitIdle = (timeout = 60000) => page.waitForFunction(
    () => window.__session && !window.__session.animBusy && !window.__session.loading,
    null, { timeout }
  );
  const headPixel = (id) => page.evaluate((tid) => {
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
  const tapTroupe = async (id) => {
    const p = await headPixel(id);
    if (!p) return false;
    await page.mouse.click(p.x, p.y);
    return true;
  };
  const solveByTaps = async (ids) => {
    for (const id of ids) {
      const playing = await page.evaluate(() => window.__session.state.status === "playing");
      if (!playing) break;
      const found = await tapTroupe(id);
      if (!found) throw new Error("troupe " + id + " missing during solve");
      await waitIdle();
    }
  };
  const waitWin = () => page.waitForFunction(
    () => !document.getElementById("winDlg").hidden,
    null, { timeout: 25000 }
  );
  const waitScreen = (id) => page.waitForFunction((sid) => {
    const el = document.getElementById(sid);
    return el && el.classList.contains("active");
  }, id, { timeout: 20000 });

  try {
    await page.goto(BASE, { waitUntil: "load" });
    await waitTitle();

    // --- play a level to the win dialog ---
    await clickId("btnPlay");
    await waitScreen("gameScreen");
    await waitGame("journey", 1);
    await waitIdle();

    const sol = await page.evaluate(() => window.__session.solution.slice());
    const first = await page.evaluate(() => window.__session.state.troupes[0].id);
    await tapTroupe(first);
    await waitIdle();
    const st = await page.evaluate(() => {
      const s = window.__session;
      return {
        moves: s.moves,
        mats: s.state.mats.map((m) => m.troupeId),
        left: s.state.rivers.reduce((a, l) => a + l.length, 0),
      };
    });
    ok("tapping a troupe registers a move", st.moves === 1, JSON.stringify(st));
    ok("the move is visible on the board", st.mats.some((m) => m !== null) || st.left < 10, JSON.stringify(st));

    // --- the scene is really built and painted (WebGL/Phaser equivalent) ---
    const scenery = await page.evaluate(() => {
      const sc = window.__scene, app = window.__app, s = window.__session.state;
      const cv = document.querySelector("#stage canvas");
      return {
        renderer: app.renderer,
        layers: Object.keys(sc.layers).length,
        troupes: sc.views.troupes.size,
        mats: sc.views.mats.length,
        riverLanes: sc.riverLanes.length,
        stateTroupes: s.troupes.length,
        stateMats: s.mats.length,
        stateRivers: s.rivers.length,
        canvas: cv ? { w: cv.width, h: cv.height } : null,
      };
    });
    ok("the board renders with Phaser WebGL on all 11 layers",
      scenery.renderer === "webgl" && scenery.layers === 11 && scenery.canvas && scenery.canvas.w > 0 && scenery.canvas.h > 0,
      JSON.stringify(scenery));
    ok("the meadow, mats and river are populated from the level state",
      scenery.troupes === scenery.stateTroupes && scenery.mats === scenery.stateMats && scenery.riverLanes === scenery.stateRivers,
      JSON.stringify(scenery));

    await clickId("btnUndo");
    await page.waitForTimeout(400);
    ok("undo restores the move count", await page.evaluate(() => window.__session.moves === 0));

    await solveByTaps(sol);
    await waitWin();
    ok("the win dialog appears", await page.evaluate(() => !document.getElementById("winDlg").hidden));
    await clickId("winQuit");
    await page.waitForTimeout(500);
    ok("the win dialog closes", await page.waitForFunction(() => document.getElementById("winDlg").hidden && window.__app.screen === "titleScreen", null, { timeout: 10000 }).then(() => true).catch(() => false));
    await waitTitle();

    // --- the bamboo economy ---
    // A level that was already cleared can be replayed for free, and pays half.
    const bambooBefore = await page.evaluate(() => window.__session.save.bamboo);
    await page.evaluate(() => window.__app.startGame(1, "journey"));
    await waitGame("journey", 1);
    await waitIdle();
    const freeReplay = await page.evaluate(() => ({
      charge: window.__session.restartCost(),
      label: document.getElementById("btnRestart").textContent,
    }));
    ok("replaying a cleared level is free", freeReplay.charge === 0 && freeReplay.label === "Restart", JSON.stringify(freeReplay));
    await solveByTaps(sol);
    await waitWin();
    const repeatBamboo = await page.evaluate(() => window.__session.save.bamboo);
    const expectedHalf = engine.bambooReward(1, true);
    ok("clearing a level again pays half the bamboo",
      repeatBamboo - bambooBefore === expectedHalf,
      "gained " + (repeatBamboo - bambooBefore) + " expected " + expectedHalf);
    const halfText = await page.evaluate(() => document.getElementById("winText").textContent);
    ok("the win text mentions the half reward", /half reward/i.test(halfText), halfText);
    await clickId("winQuit");
    await waitTitle();

    // --- screens ---
    await clickId("btnMap");
    await waitScreen("mapScreen");
    ok("the map opens", await page.evaluate(() => document.getElementById("mapScreen").classList.contains("active")));
    await clickId("mapBack");
    await waitScreen("titleScreen");
    await clickId("btnShop");
    await waitScreen("shopScreen");
    await page.waitForTimeout(200);
    ok("the shop opens", await page.evaluate(() => document.getElementById("shopScreen").classList.contains("active")));
    const shop = await page.evaluate(() => {
      const rows = [...document.querySelectorAll("#shopScreen .shopItem")];
      let blank = 0;
      rows.forEach((r) => {
        const cv = r.querySelector("canvas.shopIcon");
        if (!cv) { blank++; return; }
        const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
        let painted = 0;
        for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) painted++;
        if (painted < 20) blank++;
      });
      return { rows: rows.length, blank };
    });
    ok("every shop item has a drawn preview", shop.rows === 20 && shop.blank === 0, JSON.stringify(shop));
    const pandaRows = await page.evaluate(() => [...document.querySelectorAll("#shopPandas .shopItem")].map((r) => {
      const cv = r.querySelector("canvas.shopIcon");
      const d = cv.getContext("2d").getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) n++;
      return { name: r.querySelector(".shopName").textContent, painted: n };
    }));
    ok("the shop sells five panda designs, each drawn", pandaRows.length === 5 && pandaRows.every((r) => r.painted > 20), JSON.stringify(pandaRows));
    const shopBuy = await page.evaluate(() => {
      const s = window.__session;
      s.save.coins = 500;
      s.saveNow();
      window.__app.showShop();
      const before = s.save.shape;
      const btn = document.querySelectorAll("#shopShapes .shopItem")[2].querySelector("button");
      btn.click();
      return { before, after: s.save.shape, owned: s.save.ownedShapes.length, coins: s.save.coins };
    });
    ok("buying a lantern shape owns and equips it",
      shopBuy.after !== shopBuy.before && shopBuy.owned >= 2 && shopBuy.coins < 500, JSON.stringify(shopBuy));
    const pandaBuy = await page.evaluate(() => {
      const s = window.__session;
      s.save.coins = 500;
      s.saveNow();
      window.__app.showShop();
      const before = s.save.panda;
      document.querySelectorAll("#shopPandas .shopItem")[1].querySelector("button").click();
      return { before, after: s.save.panda, owned: s.save.ownedPandas.length };
    });
    ok("buying a panda design owns and equips it",
      pandaBuy.after !== pandaBuy.before && pandaBuy.owned >= 2, JSON.stringify(pandaBuy));
    await clickId("shopBack");
    await waitScreen("titleScreen");
    await clickId("btnSettings");
    await waitScreen("settingsScreen");
    ok("the settings open", await page.evaluate(() => document.getElementById("settingsScreen").classList.contains("active")));
    await clickId("setBack");
    await waitScreen("titleScreen");
    await clickId("btnHow");
    await waitScreen("howScreen");
    ok("how-to play opens", await page.evaluate(() => document.getElementById("howScreen").classList.contains("active")));
    ok("the how-to diagram is drawn", await page.evaluate(() => {
      const c = document.getElementById("howCanvas");
      const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 400) if (d[i] > 30) n++;
      return n > 200;
    }));
    await clickId("howBack");
    await waitScreen("titleScreen");

    // --- helpers ---
    await clickId("btnPlay");
    await waitScreen("gameScreen");
    await waitGame("journey", 2);
    await waitIdle();
    await clickId("hHint");
    await page.waitForFunction(() => window.__session.focusId != null, null, { timeout: 15000 });
    const hint = await page.evaluate(() => ({
      focus: window.__session.focusId,
      helpers: window.__session.helpersUsed,
      hints: window.__session.save.helpers.hint,
    }));
    ok("a hint highlights a troupe", hint.focus !== null && hint.focus !== undefined, JSON.stringify(hint));
    ok("a hint costs one helper and one star", hint.hints === 2 && hint.helpers === 1, JSON.stringify(hint));
    await clickId("hSpare");
    await page.waitForFunction(() => window.__session.state.mats.length === 4, null, { timeout: 10000 });
    ok("a spare mat adds a 4th mat", await page.evaluate(() => window.__session.state.mats.length === 4));
    ok("the mat row still fits the screen", await page.evaluate(() => {
      const L = window.__scene.layout;
      return L.rowX >= 0 && L.rowX + L.slotW * 4 <= L.W + 0.5;
    }));
    await clickId("btnPause");
    await page.waitForFunction(() => !document.getElementById("pauseDlg").hidden, null, { timeout: 10000 });
    ok("the pause dialog opens", await page.evaluate(() => !document.getElementById("pauseDlg").hidden));
    await clickId("pauseResume");
    await page.waitForFunction(() => document.getElementById("pauseDlg").hidden, null, { timeout: 10000 });

    // --- audio: with every sound option off, nothing is played ---
    const audio = await page.evaluate(async () => {
      const a = window.__audio;
      a.init();
      a.resume();
      a.stopMusic();
      const AC = window.AudioContext || window.webkitAudioContext;
      let created = 0;
      const osc = AC.prototype.createOscillator, buf = AC.prototype.createBufferSource;
      AC.prototype.createOscillator = function () { created++; return osc.call(this); };
      AC.prototype.createBufferSource = function () { created++; return buf.call(this); };
      const save = window.__session.save;
      const run = async (music, sound) => {
        save.settings.music = music;
        save.settings.sound = sound;
        a.applySettings();
        const before = created;
        a.whoosh();
        a.chime(1);
        a.boop();
        await new Promise((res) => setTimeout(res, 120));
        return created - before;
      };
      const on = await run(true, true);
      const off = await run(false, false);
      const out = { on, off, music: a.musicGain.gain.value, sfx: a.sfxGain.gain.value };
      AC.prototype.createOscillator = osc;
      AC.prototype.createBufferSource = buf;
      return out;
    });
    ok("sound and music play when the switches are on", audio.on > 0, "nodes=" + audio.on);
    ok("nothing is played when every sound option is unchecked", audio.off === 0, "nodes=" + audio.off);
    ok("the music bus is muted when music is off", audio.music === 0, "gain=" + audio.music);
    ok("the sound bus is muted when sound effects are off", audio.sfx === 0, "gain=" + audio.sfx);

    // --- restart really starts the level over ---
    await page.evaluate(() => {
      const s = window.__session;
      s.save.settings.music = true;
      s.save.settings.sound = true;
      window.__audio.applySettings();
    });
    const rest = await page.evaluate(() => ({ troupes: window.__session.state.troupes.length }));
    const movable = await page.evaluate(async () => {
      const E = await import(new URL("./src/engine/index.js", location.href).href);
      return E.movableIds(window.__session.state)[0] ?? null;
    });
    ok("a movable troupe is available before restart", movable != null);
    await tapTroupe(movable);
    await waitIdle();
    ok("a move happened before the restart", await page.evaluate(() => window.__session.moves === 1));

    await page.evaluate(() => { const s = window.__session; s.save.coins = 100; s.saveNow(); });
    const coinsBefore = await page.evaluate(() => window.__session.save.coins);
    await clickId("btnRestart");
    await page.waitForFunction(() => !document.getElementById("restartDlg").hidden, null, { timeout: 10000 });
    ok("restarting an uncleared level asks before charging",
      await page.evaluate(() => !document.getElementById("restartDlg").hidden));
    ok("the restart dialog states the price",
      await page.evaluate(() => /25/.test(document.getElementById("restartMsg").textContent)));
    await clickId("restartYes");
    await page.waitForFunction(() => {
      const s = window.__session, app = window.__app;
      return app.loaded && !s.loading && !s.animBusy && s.mode === "journey" && s.level === 2 && s.moves === 0;
    }, null, { timeout: 30000 });
    await page.waitForTimeout(150);
    const restarted = await page.evaluate(() => {
      const s = window.__session;
      return {
        moves: s.moves, history: s.history.length, troupes: s.state.troupes.length,
        saved: (s.save.current && s.save.current.moves || []).length,
        coins: s.save.coins,
      };
    });
    ok("Restart clears the move count", restarted.moves === 0, JSON.stringify(restarted));
    ok("Restart puts every troupe back on the meadow", restarted.troupes === rest.troupes, JSON.stringify(restarted));
    ok("Restart clears the saved moves for the level", restarted.saved === 0, JSON.stringify(restarted));
    ok("the restart cost 25 coins", restarted.coins === coinsBefore - 25,
      "coins " + coinsBefore + " -> " + restarted.coins);

    // Too few coins: the restart is refused and nothing is charged.
    await page.evaluate(() => { const s = window.__session; s.save.coins = 5; s.saveNow(); });
    const movable2 = await page.evaluate(async () => {
      const E = await import(new URL("./src/engine/index.js", location.href).href);
      return E.movableIds(window.__session.state)[0] ?? null;
    });
    await tapTroupe(movable2);
    await waitIdle();
    const poor = await page.evaluate(() => ({ coins: window.__session.save.coins, moves: window.__session.moves }));
    await clickId("btnRestart");
    await page.waitForTimeout(600);
    const poorAfter = await page.evaluate(() => {
      const s = window.__session;
      return {
        coins: s.save.coins, moves: s.moves,
        dialog: !document.getElementById("restartDlg").hidden,
        toast: document.getElementById("toast").textContent,
      };
    });
    ok("a player who cannot pay cannot restart, and is not charged",
      poorAfter.coins === poor.coins && poorAfter.moves === poor.moves && !poorAfter.dialog,
      JSON.stringify(poorAfter));
    ok("the refusal explains the coin cost", /25 coins/.test(poorAfter.toast), poorAfter.toast);

    // --- coins: the shop is paid in coins, bought with bamboo ---
    await page.evaluate(() => window.__app.showTitle());
    await waitTitle();
    await clickId("btnShop");
    await waitScreen("shopScreen");
    ok("the shop has a bamboo-to-coin exchange panel", await page.evaluate(() =>
      !!document.getElementById("shopExchange") && document.querySelectorAll("#shopExchange button").length === 3));
    const swap = await page.evaluate(() => {
      const s = window.__session;
      s.save.bamboo = 100;
      s.save.coins = 0;
      s.saveNow();
      window.__app.showShop();
      document.querySelectorAll("#shopExchange button")[1].click();
      return { bamboo: s.save.bamboo, coins: s.save.coins };
    });
    ok("100 bamboo exchange for 10 coins", swap.bamboo === 0 && swap.coins === 10, JSON.stringify(swap));
    const swapAll = await page.evaluate(() => {
      const s = window.__session;
      s.save.bamboo = 155;
      s.save.coins = 0;
      s.saveNow();
      window.__app.showShop();
      document.querySelectorAll("#shopExchange button")[2].click();
      return { bamboo: s.save.bamboo, coins: s.save.coins };
    });
    ok("\"All\" exchanges the whole balance and keeps the remainder", swapAll.bamboo === 5 && swapAll.coins === 15, JSON.stringify(swapAll));
    const coinBuy = await page.evaluate(() => {
      const s = window.__session;
      s.save.coins = 100;
      s.save.bamboo = 500;
      s.saveNow();
      window.__app.showShop();
      const row = [...document.querySelectorAll("#shopShapes .shopItem")]
        .find((r) => r.querySelector(".shopSub").textContent === "Not owned yet");
      const cost = parseInt(row.querySelector("button").textContent, 10);
      row.querySelector("button").click();
      return { cost, bamboo: s.save.bamboo, coins: s.save.coins };
    });
    ok("a shop item is bought with coins, not bamboo",
      coinBuy.coins === 100 - coinBuy.cost && coinBuy.bamboo === 500, JSON.stringify(coinBuy));
    const broke = await page.evaluate(() => {
      const s = window.__session;
      s.save.coins = 1;
      s.saveNow();
      window.__app.showShop();
      const row = [...document.querySelectorAll("#shopPandas .shopItem")]
        .find((r) => r.querySelector(".shopSub").textContent === "Not owned yet");
      row.querySelector("button").click();
      return { coins: s.save.coins, toast: document.getElementById("toast").textContent };
    });
    ok("buying without enough coins is refused", broke.coins === 1 && /coins/i.test(broke.toast), JSON.stringify(broke));
    const econ = await page.evaluate(async () => {
      const M = await import(new URL("./src/ui/model.js", location.href).href);
      const cat = M.catalogue(window.__session.save);
      const items = [...cat.helpers, ...cat.pandas, ...cat.shapes, ...cat.patterns];
      return { catalogue: items.reduce((a, i) => a + (i.cost || 0), 0) };
    });
    let journeyBamboo = 0;
    for (let l = 1; l <= 200; l++) journeyBamboo += engine.bambooReward(l, false);
    const journeyCoins = Math.floor(journeyBamboo / 10);
    ok("the whole shop costs more than one playthrough earns", econ.catalogue > journeyCoins,
      "catalogue=" + econ.catalogue + " coins vs journey=" + journeyCoins + " coins");

    // --- spare mat: it must unstick the board and actually accept a troupe ---
    await page.evaluate(() => {
      const s = window.__session;
      s.save.current = { mode: "journey", level: 2, moves: [] };
      s.saveNow();
      window.__app.startGame(2, "journey");
    });
    await waitGame("journey", 2);
    await waitIdle();
    const spareSetup = await page.evaluate(async () => {
      const E = await import(new URL("./src/engine/index.js", location.href).href);
      const s = window.__session;
      const state = E.cloneState(s.startState);
      const used = state.troupes.slice(0, state.mats.length);
      state.mats.forEach((m, i) => {
        const t = used[i];
        m.troupeId = t.id;
        m.colour = t.colour;
        m.size = t.size;
        m.carried = 0;
      });
      state.troupes = state.troupes.slice(state.mats.length);
      const have = new Set(state.mats.map((m) => m.colour));
      const all = ["red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"];
      const c = all.find((x) => !have.has(x)) || "red";
      state.rivers = [[{ c, misty: false }, { c, misty: false }]];
      state.status = E.computeStatus(state);
      s.state = state;
      s.history = [];
      s.moves = 0;
      s.undoStack = [];
      s.save.helpers.spare = 1;
      s.saveNow();
      s.emit("level", { level: s.level, mode: s.mode });
      s.emit("state");
      s.emit("stuck");
      return { status: state.status, mats: state.mats.length, meadow: state.troupes.length };
    });
    ok("a board with every mat busy is flagged stuck", spareSetup.status === "stuck" && spareSetup.meadow > 0, JSON.stringify(spareSetup));
    await page.waitForTimeout(400);
    const dlg = await page.evaluate(() => ({
      shown: !document.getElementById("stuckDlg").hidden,
      spareDisabled: document.getElementById("stuckSpare").disabled,
    }));
    ok("the stuck dialog offers the spare mat", dlg.shown && dlg.spareDisabled === false, JSON.stringify(dlg));

    await clickId("stuckSpare");
    await page.waitForTimeout(700);
    const afterSpare = await page.evaluate(() => {
      const s = window.__session;
      return {
        status: s.state.status,
        mats: s.state.mats.length,
        free: s.state.mats.filter((m) => m.troupeId == null).length,
        hidden: document.getElementById("stuckDlg").hidden,
      };
    });
    ok("the spare mat unsticks the board",
      afterSpare.status === "playing" && afterSpare.mats === spareSetup.mats + 1 && afterSpare.free === 1 && afterSpare.hidden,
      JSON.stringify(afterSpare));

    // and something can actually be sent to it
    const tapPoint = await page.evaluate(async () => {
      const E = await import(new URL("./src/engine/index.js", location.href).href);
      const s = window.__session;
      const id = E.movableIds(s.state)[0];
      if (id == null) return null;
      const t = s.state.troupes.find((x) => x.id === id);
      const L = window.__scene.layout;
      const rect = document.querySelector("#stage canvas").getBoundingClientRect();
      return {
        id,
        x: rect.left + L.originX + (t.head[0] + ((t.head[1] & 1) ? 0.5 : 0)) * L.hexW,
        y: rect.top + L.originY + t.head[1] * 1.5 * L.R,
      };
    });
    const movesBefore = await page.evaluate(() => window.__session.moves);
    if (tapPoint) { await page.mouse.click(tapPoint.x, tapPoint.y); await waitIdle(); }
    const afterTap = await page.evaluate(() => {
      const s = window.__session;
      return { moves: s.moves, mats: s.state.mats.map((m) => m.troupeId), status: s.state.status };
    });
    ok("a troupe can be sent to the spare mat",
      !!tapPoint && afterTap.moves === movesBefore + 1 && afterTap.mats.includes(tapPoint.id), JSON.stringify(afterTap));
    // every mat is busy again now, so the game raises the stuck dialog again - close it
    await page.evaluate(() => {
      const el = document.getElementById("stuckDlg");
      if (!el.hidden) document.getElementById("stuckClose").click();
    });
    await page.waitForTimeout(200);

    // --- the nightly must not steal the journey, and must lead back to it ---
    await page.evaluate(() => window.__app.showTitle());
    await waitTitle();
    await clickId("btnNightly");
    await waitScreen("gameScreen");
    const daily = engine.dailyNumber();
    await waitGame("nightly", daily);
    await waitIdle();
    await page.evaluate(() => window.__app.hideTooltip());
    const journeyBefore = await page.evaluate(() => JSON.parse(JSON.stringify(window.__session.save.current)));
    await page.evaluate(() => {
      const s = window.__session;
      s.helpersUsed = 1;
      s.animBusy = true;
      s.state.status = "win";
      s.finishMove();
    });
    await page.waitForTimeout(700);
    const nightWin = await page.evaluate(() => ({
      label: document.getElementById("winNext").textContent,
      title: document.getElementById("winTitle").textContent,
      text: document.getElementById("winText").textContent,
      saved: window.__session.save.current,
    }));
    ok("the nightly does not overwrite the journey position",
      nightWin.saved.mode === "journey" && nightWin.saved.level === journeyBefore.level, JSON.stringify(nightWin));
    ok("the nightly win offers to continue the journey", /continue/i.test(nightWin.label), JSON.stringify(nightWin));
    ok("the nightly dialog names the nightly", /nightly/i.test(nightWin.title), nightWin.title);
    await clickId("winNext");
    await waitGame("journey", journeyBefore.level);
    await waitIdle();
    const afterNight = await page.evaluate(() => ({
      mode: window.__session.mode,
      level: window.__session.level,
      game: document.getElementById("gameScreen").classList.contains("active"),
    }));
    ok("continuing after a nightly win returns to the journey",
      afterNight.mode === "journey" && afterNight.game && afterNight.level === journeyBefore.level, JSON.stringify(afterNight));

    // --- persistence: coins and purchases must survive a reload ---
    const buyStar = await page.evaluate(() => {
      const s = window.__session;
      s.save.bamboo = 500;
      s.save.coins = 100;
      s.saveNow();
      window.__app.showTitle();
      document.getElementById("btnShop").click();
      const row = [...document.querySelectorAll("#shopShapes .shopItem")]
        .find((r) => r.querySelector(".shopName").textContent === "Star lantern");
      const cost = parseInt(row.querySelector("button").textContent, 10);
      row.querySelector("button").click();
      return { cost, coins: s.save.coins };
    });
    await page.waitForTimeout(400);
    await page.reload({ waitUntil: "load" });
    await waitTitle();
    const afterReload = await page.evaluate(() => {
      const s = window.__session.save;
      return { coins: s.coins, bamboo: s.bamboo, shapes: s.ownedShapes.slice(), shape: s.shape };
    });
    ok("a shop purchase survives a page reload",
      afterReload.shapes.includes("star") && afterReload.shape === "star", JSON.stringify(afterReload));
    ok("the coin balance survives a page reload",
      afterReload.coins === 100 - buyStar.cost, JSON.stringify(afterReload) + " cost=" + buyStar.cost);
    ok("the bamboo balance survives a page reload", afterReload.bamboo === 500, JSON.stringify(afterReload));

    // an exchange must survive too
    await page.evaluate(() => {
      const s = window.__session;
      s.save.bamboo = 250;
      s.save.coins = 0;
      s.saveNow();
      window.__app.showTitle();
      document.getElementById("btnShop").click();
      document.querySelectorAll("#shopExchange button")[1].click();
    });
    await page.waitForTimeout(300);
    await page.reload({ waitUntil: "load" });
    await waitTitle();
    const afterSwap = await page.evaluate(() => {
      const s = window.__session.save;
      return { bamboo: s.bamboo, coins: s.coins };
    });
    ok("a bamboo-to-coin exchange survives a page reload",
      afterSwap.bamboo === 150 && afterSwap.coins === 10, JSON.stringify(afterSwap));

    // a damaged save must be repaired, not passed through
    await page.evaluate((key) => {
      localStorage.setItem(key, JSON.stringify({ version: 1, coins: "80", bamboo: -5, ownedShapes: "nope" }));
      sessionStorage.removeItem(key + ".mirror");
    }, SAVE_KEY);
    await page.reload({ waitUntil: "load" });
    await waitTitle();
    const repaired = await page.evaluate(() => {
      const s = window.__session.save;
      return {
        coins: s.coins, type: typeof s.coins, bamboo: s.bamboo,
        shapes: Array.isArray(s.ownedShapes) ? s.ownedShapes.slice() : s.ownedShapes,
      };
    });
    ok("a damaged save is repaired on load",
      repaired.type === "number" && repaired.coins === 80 && repaired.bamboo === 0 && Array.isArray(repaired.shapes),
      JSON.stringify(repaired));
  } catch (e) {
    errors.push("CRASH " + (e && e.stack ? e.stack : String(e)));
  }

  await ctx.close();
  await browser.close();
  console.log(results.join("\n"));
  console.log(errors.length ? "\nERRORS:\n" + errors.join("\n") : "\nNO PAGE ERRORS");
  process.exit(errors.length || results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
})();
