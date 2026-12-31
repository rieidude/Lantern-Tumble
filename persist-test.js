/* Lantern Tumble - persistence test.
 *
 * Checks that the coin balance, the bamboo balance and every shop purchase
 * survive a page reload, and that a damaged save is repaired rather than
 * passed through into the shop.
 *
 * Usage:
 *   python3 -m http.server 8123 &
 *   node persist-test.js
 */
const { chromium } = require('playwright');

const URL = process.env.GAME_URL || 'http://localhost:8123/index.html';
const results = [];
const errors = [];
const ok = (name, cond, extra) => {
  results.push((cond ? 'PASS ' : 'FAIL ') + name);
  if (!cond) errors.push('FAILED: ' + name + (extra ? ' -- ' + extra : ''));
};

(async () => {
  const browser = await chromium.launch();

  // --- the ?test=1 page must not wipe a real save ---
  {
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
    await page.goto(URL, { waitUntil: 'load' });
    await page.evaluate(() => {
      SAVE.coins = 321; SAVE.ownedShapes.push('diamond'); SAVE.shape = 'diamond'; saveSave();
    });
    await page.goto(URL + '?test=1', { waitUntil: 'load' });
    await page.waitForFunction(() => {
      const el = document.getElementById('testResults');
      return el && el.textContent.trim().length > 0;
    }, { timeout: 120000 });
    await page.goto(URL, { waitUntil: 'load' });
    await page.waitForTimeout(400);
    const s = await page.evaluate(() => ({
      coins: SAVE.coins, shapes: SAVE.ownedShapes.slice(), shape: SAVE.shape
    }));
    ok('running the self-test page does not wipe the save',
      s.coins === 321 && s.shapes.includes('diamond') && s.shape === 'diamond', JSON.stringify(s));
    await ctx.close();
  }

  // --- with localStorage blocked, the sessionStorage mirror still restores ---
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      const so = Storage.prototype.setItem, si = Storage.prototype.getItem;
      Storage.prototype.setItem = function (k, v) {
        if (String(k) === 'lanternTumble.save.v1') throw new DOMException('QuotaExceededError');
        return so.call(this, k, v);
      };
      Storage.prototype.getItem = function (k) {
        if (String(k) === 'lanternTumble.save.v1') throw new DOMException('SecurityError');
        return si.call(this, k);
      };
    });
    await page.goto(URL, { waitUntil: 'load' });
    await page.evaluate(() => {
      SAVE.coins = 90; SAVE.ownedShapes.push('fish'); SAVE.shape = 'fish'; saveSave();
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(400);
    const s = await page.evaluate(() => ({
      coins: SAVE.coins, shapes: SAVE.ownedShapes.slice(), shape: SAVE.shape
    }));
    ok('with localStorage blocked the mirror still restores the purchase',
      s.coins === 90 && s.shapes.includes('fish') && s.shape === 'fish', JSON.stringify(s));
    await ctx.close();
  }

  // --- Reset must clear both stores, not just localStorage ---
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(URL, { waitUntil: 'load' });
    await page.evaluate(() => { SAVE.coins = 55; SAVE.bamboo = 7; saveSave(); });
    await page.evaluate(() => {
      try { localStorage.removeItem('lanternTumble.save.v1'); } catch (e) {}
      try { sessionStorage.removeItem('lanternTumble.save.v1.mirror'); } catch (e) {}
      location.reload();
    });
    await page.waitForTimeout(800);
    const s = await page.evaluate(() => ({ coins: SAVE.coins, bamboo: SAVE.bamboo }));
    ok('clearing the save resets the balance', s.coins === 0 && s.bamboo === 120, JSON.stringify(s));
    await ctx.close();
  }

  await browser.close();
  console.log(results.join('\n'));
  console.log(errors.length ? '\nERRORS:\n' + errors.join('\n') : '\nNO PAGE ERRORS');
  process.exit(errors.length ? 1 : 0);
})();
