/* Lantern Tumble - mobile playtest (shop + custom panda artwork).
 *
 * Runs the game on an emulated iPhone and on a small 360x640 phone with
 * touch input, then checks the things a desktop run cannot see:
 *   - the shop scrolls, never overflows sideways, and every row draws a preview
 *   - the shop buttons and the settings checkbox are usable tap targets
 *   - buying a panda design works by tapping
 *   - Settings -> Custom panda artwork loads panda.png and the board draws it
 *     with the team colour still painted on top
 *   - a touch tap still moves a troupe, the hint still highlights one
 *   - landscape phone and small phone both fit
 *
 * Usage:
 *   python3 -m http.server 8123 &
 *   node mobile-playtest.js
 */
const { chromium, devices } = require('playwright');
const URL = process.env.GAME_URL || 'http://localhost:8123/index.html';
const results = [];
const ok = (name, cond, info) => results.push((cond ? 'PASS ' : 'FAIL ') + name + (info ? '  [' + info + ']' : ''));

(async () => {
  const browser = await chromium.launch();

  // ---------- phone portrait ----------
  const phone = devices['iPhone 13'];
  const ctx = await browser.newContext({ ...phone });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });

  console.log('device:', phone.viewport.width + 'x' + phone.viewport.height, 'dpr', phone.deviceScaleFactor, 'touch', phone.hasTouch);

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForTimeout(700);

  // ---- shop on a phone ----
  await page.tap('#btnShop');
  await page.waitForSelector('#shopScreen.active');
  await page.waitForTimeout(600);

  const shop = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#shopScreen .shopItem')];
    const panels = [...document.querySelectorAll('#shopScreen .panel')].map(p => ({
      head: p.querySelector('h2').textContent,
      rows: p.querySelectorAll('.shopItem').length,
      height: Math.round(p.getBoundingClientRect().height)
    }));
    let blank = 0, painted = 0;
    rows.forEach(r => {
      const cv = r.querySelector('canvas.shopIcon');
      if (!cv) { blank++; return; }
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let n = 0;
      for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) n++;
      painted += n;
      if (n < 20) blank++;
    });
    const btns = [...document.querySelectorAll('#shopScreen .shopItem button')].map(b => {
      const r = b.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), txt: b.textContent.trim() };
    });
    return {
      rows: rows.length, blank, painted, panels,
      minBtnH: Math.min(...btns.map(b => b.h)),
      minBtnW: Math.min(...btns.map(b => b.w)),
      iconW: Math.round(document.querySelector('.shopIcon').getBoundingClientRect().width),
      iconH: Math.round(document.querySelector('.shopIcon').getBoundingClientRect().height),
      docW: document.documentElement.scrollWidth,
      winW: document.documentElement.clientWidth,
      scrollH: document.querySelector('#shopScreen .scroll').scrollHeight
    };
  });
  console.log('SHOP', JSON.stringify(shop, null, 1));
  ok('the shop lists all 20 items', shop.rows === 20, shop.rows + ' rows');
  ok('every shop item draws a preview', shop.blank === 0, shop.painted + ' painted px');
  ok('no horizontal overflow on the shop', shop.docW <= shop.winW + 1, shop.docW + '/' + shop.winW);
  ok('shop buttons are big enough to tap', shop.minBtnH >= 38 && shop.minBtnW >= 44, 'min ' + shop.minBtnW + 'x' + shop.minBtnH);

  for (const [file, sel] of [['m-shop-helpers', '#shopHelpers'], ['m-shop-pandas', '#shopPandas'], ['m-shop-shapes', '#shopShapes'], ['m-shop-patterns', '#shopPatterns']]) {
    await page.locator(sel).scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.locator(sel).screenshot({ path: '/tmp/' + file + '.png' });
  }
  await page.screenshot({ path: '/tmp/m-shop-full.png' });

  // ---- buy a panda by tapping ----
  await page.evaluate(() => { SAVE.coins = 500; });
  await page.locator('#shopPandas .shopItem').nth(3).scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await page.locator('#shopPandas .shopItem').nth(3).locator('button').tap();
  await page.waitForTimeout(500);
  const bought = await page.evaluate(() => ({ panda: SAVE.panda, owned: SAVE.ownedPandas.slice(), bamboo: SAVE.bamboo }));
  ok('tapping buys and equips a panda design', bought.panda === 'star' && bought.owned.includes('star'), JSON.stringify(bought));

  // ---- settings: custom panda artwork ----
  const hasPandaFile = await page.evaluate(() => new Promise(res => {
    fetch('./panda.png', { method: 'HEAD' }).then(r => res(r.ok)).catch(() => res(false));
  }));
  if (!hasPandaFile) console.log('NOTE: no panda.png next to index.html - the custom panda checks are skipped.');
  await page.tap('#shopBack');
  await page.waitForTimeout(300);
  await page.tap('#btnSettings');
  await page.waitForSelector('#settingsScreen.active');
  await page.waitForTimeout(400);
  await page.locator('#setCustomPanda').scrollIntoViewIfNeeded();
  const box = await page.locator('#setCustomPanda').boundingBox();
  console.log('custom panda checkbox box:', JSON.stringify(box));
  await page.locator('#setCustomPanda').tap();
  await page.waitForTimeout(1500);
  const custom = await page.evaluate(() => ({
    setting: SAVE.settings.customPanda,
    loaded: typeof PANDA_IMG !== 'undefined' && !!PANDA_IMG && PANDA_IMG.naturalWidth > 0
  }));
  if (hasPandaFile) ok('the custom panda switch loads panda.png', custom.setting === true && custom.loaded, JSON.stringify(custom));
  else console.log('SKIPPED: the custom panda switch (no panda.png in this folder)');
  ok('the settings checkbox is a usable tap target', box.width >= 22 && box.height >= 22, box.width + 'x' + box.height);
  await page.locator('#settingsScreen .panel').screenshot({ path: '/tmp/m-settings.png' });

  // ---- the board with the custom panda ----
  await page.tap('#setBack');
  await page.waitForTimeout(300);
  await page.tap('#btnPlay');
  await page.waitForSelector('#gameScreen.active', { timeout: 20000 });
  await page.waitForFunction(() => !G.animBusy, { timeout: 30000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/tmp/m-board-custom.png' });
  await page.locator('#stageWrap').screenshot({ path: '/tmp/m-board-custom-stage.png' });

  const board = await page.evaluate(() => {
    const c = document.getElementById('game');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let nonEmpty = 0;
    for (let i = 0; i < d.length; i += 400) if (d[i + 3] > 10) nonEmpty++;
    const t = G.state.troupes[0];
    const px = hexToPixel(t.head[0], t.head[1]);
    const k = c.width / c.clientWidth;
    const px0 = Math.max(0, Math.round((px[0] - 16) * k)), py0 = Math.max(0, Math.round((px[1] - 16) * k));
    const cell = c.getContext('2d').getImageData(px0, py0, Math.round(32 * k), Math.round(32 * k)).data;
    let cellPx = 0, warm = 0;
    for (let i = 0; i < cell.length; i += 8) {
      if (cell[i + 3] > 30) cellPx++;
      if (cell[i] > 120 && cell[i + 1] < 110) warm++;
    }
    return { canvas: c.width + 'x' + c.height, nonEmpty, cellPx, warm, custom: !!PANDA_IMG };
  });
  console.log('BOARD', JSON.stringify(board));
  ok('the board renders with the custom panda', board.custom && board.cellPx > 50, board.cellPx + ' px in the troupe cell');
  ok('the custom panda keeps a team-colour band', board.warm > 5, board.warm + ' warm px');

  // ---- touch input still works ----
  const before = await page.evaluate(() => G.moves);
  const tap = await page.evaluate(() => {
    const t = G.state.troupes[0];
    const p = hexToPixel(t.head[0], t.head[1]);
    const r = document.getElementById('game').getBoundingClientRect();
    return { x: r.left + p[0], y: r.top + p[1] };
  });
  await page.touchscreen.tap(tap.x, tap.y);
  await page.waitForTimeout(900);
  const after = await page.evaluate(() => ({ moves: G.moves, status: G.state.status }));
  ok('a touch tap still moves a troupe', after.moves === before + 1 || after.status !== 'playing', JSON.stringify(after));

  // ---- a single tap must be enough: no long press, no hold ----
  // Raw touch events let us press and release with no hold at all, and let
  // the finger drift a few pixels before it lifts (what a real thumb does).
  const cdp = await page.context().newCDPSession(page);
  const raw = await page.evaluate(() => {
    const ids = movableIds(G.state);
    const tr = G.state.troupes.find(x => x.id === ids[0]);
    if (!tr) return null;
    const p = hexToPixel(tr.head[0], tr.head[1]);
    const r = document.getElementById('game').getBoundingClientRect();
    return { id: tr.id, x: r.left + p[0], y: r.top + p[1] };
  });
  if (raw) {
    // Input is gated while an animation plays, so wait for the board to settle.
    await page.waitForFunction(() => !G.animBusy, { timeout: 30000 });
    const bRaw = await page.evaluate(() => ({ moves: G.moves, ids: G.state.troupes.map(x => x.id) }));
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: raw.x, y: raw.y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(900);
    const aRaw = await page.evaluate(() => ({ moves: G.moves, ids: G.state.troupes.map(x => x.id) }));
    ok('an instant tap (no hold) moves a troupe', aRaw.moves === bRaw.moves + 1, JSON.stringify(aRaw));

    const raw2 = await page.evaluate(() => {
      const ids = movableIds(G.state);
      const tr = G.state.troupes.find(x => x.id === ids[0]);
      if (!tr) return null;
      const p = hexToPixel(tr.head[0], tr.head[1]);
      const r = document.getElementById('game').getBoundingClientRect();
      return { id: tr.id, x: r.left + p[0], y: r.top + p[1] };
    });
    if (raw2) {
      await page.waitForFunction(() => !G.animBusy, { timeout: 30000 });
      const b2 = await page.evaluate(() => ({ moves: G.moves, ids: G.state.troupes.map(x => x.id) }));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: raw2.x, y: raw2.y }] });
      await page.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: raw2.x + 6, y: raw2.y + 5 }] });
      await page.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(900);
      const a2 = await page.evaluate(() => ({ moves: G.moves, ids: G.state.troupes.map(x => x.id) }));
      ok('a tap that drifts before release still moves the pressed troupe',
        a2.moves === b2.moves + 1 && !a2.ids.includes(raw2.id), JSON.stringify(a2));
    }
  }

  // ---- hint helper (panda in the hint icon) ----
  await page.tap('#hHint');
  await page.waitForTimeout(1200);
  const hint = await page.evaluate(() => ({ focus: G.focusId, helpers: SAVE.helpers.hint }));
  ok('the hint highlights a troupe on mobile', hint.focus != null, JSON.stringify(hint));

  // ---- landscape phone ----
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/tmp/m-landscape-board.png' });
  const land = await page.evaluate(() => ({
    docW: document.documentElement.scrollWidth,
    winW: document.documentElement.clientWidth,
    boardH: Math.round(document.getElementById('game').getBoundingClientRect().height)
  }));
  console.log('LANDSCAPE', JSON.stringify(land));
  ok('landscape phone fits without sideways scrolling', land.docW <= land.winW + 1 && land.boardH > 150, JSON.stringify(land));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await page.tap('#btnPause');
  await page.waitForTimeout(300);
  await page.tap('#pauseQuit');
  await page.waitForTimeout(400);
  await page.tap('#btnShop');
  await page.waitForTimeout(600);
  await page.screenshot({ path: '/tmp/m-shop-full.png' });

  // ---------- small phone (360x640) ----------
  const ctx2 = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: phone.userAgent });
  const p2 = await ctx2.newPage();
  const errs2 = [];
  p2.on('pageerror', e => errs2.push('PAGEERROR ' + e.message));
  p2.on('console', m => { if (m.type() === 'error') errs2.push('CONSOLE ' + m.text()); });
  await p2.goto(URL, { waitUntil: 'load' });
  await p2.tap('#btnShop');
  await p2.waitForTimeout(700);
  const small = await p2.evaluate(() => {
    const rows = [...document.querySelectorAll('#shopScreen .shopItem')];
    let blank = 0;
    rows.forEach(r => {
      const cv = r.querySelector('canvas.shopIcon');
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let n = 0; for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) n++;
      if (n < 20) blank++;
    });
    const btns = [...document.querySelectorAll('#shopScreen .shopItem button')].map(b => Math.round(b.getBoundingClientRect().height));
    return { docW: document.documentElement.scrollWidth, winW: document.documentElement.clientWidth, blank, minBtnH: Math.min(...btns) };
  });
  console.log('SMALL PHONE', JSON.stringify(small));
  ok('small phone: no sideways scrolling in the shop', small.docW <= small.winW + 1, small.docW + '/' + small.winW);
  ok('small phone: every preview still draws', small.blank === 0);
  ok('small phone: buttons meet the 44px touch target', small.minBtnH >= 44, small.minBtnH + 'px');
  await p2.locator('#shopPandas').screenshot({ path: '/tmp/m-small-shop-pandas.png' });
  await p2.tap('#shopBack'); await p2.waitForTimeout(300);
  await p2.tap('#btnPlay');
  await p2.waitForSelector('#gameScreen.active', { timeout: 20000 });
  await p2.waitForFunction(() => !G.animBusy, { timeout: 30000 });
  await p2.waitForTimeout(800);
  await p2.screenshot({ path: '/tmp/m-small-board.png' });
  const smallBoard = await p2.evaluate(() => ({ docW: document.documentElement.scrollWidth, winW: document.documentElement.clientWidth, boardH: Math.round(document.getElementById('game').getBoundingClientRect().height) }));
  ok('small phone: the board still fits', smallBoard.docW <= smallBoard.winW + 1 && smallBoard.boardH > 180, JSON.stringify(smallBoard));
  ok('small phone runs without errors', errs2.length === 0, errs2.join(' | '));
  await ctx2.close();

  console.log(results.join('\n'));
  console.log(errs.length ? '\nERRORS:\n' + errs.join('\n') : '\nNO PAGE ERRORS');
  await ctx.close();
  await browser.close();
})();
