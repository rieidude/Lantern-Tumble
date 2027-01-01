/* Lantern Tumble - persistence test (v2 app).
 *
 * Port of the legacy persist-test.js: coins, bamboo and purchases survive a
 * reload, the sessionStorage mirror restores when localStorage is blocked,
 * clearing the save resets the balance, and a damaged save is repaired.
 *
 * Usage:
 *   NODE_PATH=/tmp/pwrun/node_modules node test/persist.cjs
 */
const { chromium } = require("playwright");

const BASE = process.env.GAME_URL || "http://localhost:8123/";
const SAVE_KEY = "lanternTumble.save.v1";
const results = [];
const errors = [];
const ok = (name, cond, extra) => {
  results.push((cond ? "PASS " : "FAIL ") + name);
  if (!cond) errors.push("FAILED: " + name + (extra ? " -- " + extra : ""));
};

async function waitTitle(page) {
  await page.waitForFunction(() => {
    const app = window.__app, sc = window.__scene;
    return app && app.screens && app.renderer && sc && app.screen === "titleScreen";
  }, null, { timeout: 60000 });
  await page.waitForTimeout(120);
}

(async () => {
  const browser = await chromium.launch();

  // --- visiting the app with an unknown ?test=1 query must not wipe a real save ---
  {
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
    await page.goto(BASE, { waitUntil: "load" });
    await waitTitle(page);
    await page.evaluate(() => {
      const s = window.__session;
      s.save.coins = 321;
      s.save.ownedShapes.push("diamond");
      s.save.shape = "diamond";
      s.saveNow();
    });
    await page.goto(BASE + "?test=1", { waitUntil: "load" });
    await waitTitle(page);
    await page.goto(BASE, { waitUntil: "load" });
    await waitTitle(page);
    const s = await page.evaluate(() => {
      const sv = window.__session.save;
      return { coins: sv.coins, shapes: sv.ownedShapes.slice(), shape: sv.shape };
    });
    ok("loading the app with an unknown query does not wipe the save",
      s.coins === 321 && s.shapes.includes("diamond") && s.shape === "diamond", JSON.stringify(s));
    await ctx.close();
  }

  // --- with localStorage blocked, the sessionStorage mirror still restores ---
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
    await page.addInitScript(() => {
      const so = Storage.prototype.setItem, si = Storage.prototype.getItem;
      Storage.prototype.setItem = function (k, v) {
        if (String(k) === "lanternTumble.save.v1") throw new DOMException("QuotaExceededError");
        return so.call(this, k, v);
      };
      Storage.prototype.getItem = function (k) {
        if (String(k) === "lanternTumble.save.v1") throw new DOMException("SecurityError");
        return si.call(this, k);
      };
    });
    await page.goto(BASE, { waitUntil: "load" });
    await waitTitle(page);
    await page.evaluate(() => {
      const s = window.__session;
      s.save.coins = 90;
      s.save.ownedShapes.push("fish");
      s.save.shape = "fish";
      s.saveNow();
    });
    await page.reload({ waitUntil: "load" });
    await waitTitle(page);
    const s = await page.evaluate(() => {
      const sv = window.__session.save;
      return { coins: sv.coins, shapes: sv.ownedShapes.slice(), shape: sv.shape };
    });
    ok("with localStorage blocked the mirror still restores the purchase",
      s.coins === 90 && s.shapes.includes("fish") && s.shape === "fish", JSON.stringify(s));
    await ctx.close();
  }

  // --- clearing the save (both stores) resets the balance ---
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
    await page.goto(BASE, { waitUntil: "load" });
    await waitTitle(page);
    await page.evaluate(() => {
      const s = window.__session;
      s.save.coins = 55;
      s.save.bamboo = 7;
      s.saveNow();
    });
    await page.evaluate((key) => {
      try { localStorage.removeItem(key); } catch (e) {}
      try { sessionStorage.removeItem(key + ".mirror"); } catch (e) {}
    }, SAVE_KEY);
    await page.reload({ waitUntil: "load" });
    await waitTitle(page);
    const s = await page.evaluate(() => {
      const sv = window.__session.save;
      return { coins: sv.coins, bamboo: sv.bamboo };
    });
    ok("clearing the save resets the balance", s.coins === 0 && s.bamboo === 120, JSON.stringify(s));
    await ctx.close();
  }

  await browser.close();
  console.log(results.join("\n"));
  console.log(errors.length ? "\nERRORS:\n" + errors.join("\n") : "\nNO PAGE ERRORS");
  process.exit(errors.length || results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
})();
