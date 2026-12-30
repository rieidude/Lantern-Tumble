/* Lantern Tumble - end-to-end browser test.
 *
 * Usage:
 *   npm i playwright && npx playwright install chromium
 *   python3 -m http.server 8123 &
 *   node playwright-e2e.js
 *
 * Re-run this after any change to boot(), markup IDs, input handling or the
 * level generator. It asserts on real DOM/canvas state and fails on any
 * uncaught page error.
 */
const { chromium } = require('playwright');

const URL = process.env.GAME_URL || 'http://localhost:8123/index.html';
const results = [];
const errors = [];
const ok = (name, cond) => {
  results.push((cond ? 'PASS ' : 'FAIL ') + name);
  if (!cond) errors.push('FAILED: ' + name);
};

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });

  // animations gate input, so wait for the queue to drain between moves
  const idle = () => page.waitForFunction(() => !G.animBusy, { timeout: 30000 });

  await page.goto(URL, { waitUntil: 'load' });
  await page.click('#btnPlay');
  await page.waitForSelector('#gameScreen.active', { timeout: 20000 });
  await idle();

  const tapTroupe = async (id) => {
    const p = await page.evaluate((tid) => {
      const s = G.state, t = s.troupes.find(x => x.id === tid);
      if (!t) return null;
      const px = hexToPixel(t.head[0], t.head[1]);
      const r = document.getElementById('game').getBoundingClientRect();
      return { x: r.left + px[0], y: r.top + px[1] };
    }, id);
    if (!p) return false;
    await page.mouse.click(p.x, p.y);
    return true;
  };

  // --- play a level to the win dialog ---
  const sol = await page.evaluate(() => G.solution);
  const first = await page.evaluate(() => G.state.troupes[0].id);
  await tapTroupe(first);
  await idle();
  let st = await page.evaluate(() => ({
    moves: G.moves,
    mats: G.state.mats.map(m => m.troupeId),
    left: G.state.rivers.reduce((a, l) => a + l.length, 0)
  }));
  ok('tapping a troupe registers a move', st.moves === 1);
  ok('the move is visible on the board', st.mats.some(m => m !== null) || st.left < 10);

  await page.click('#hUndo');
  await page.waitForTimeout(400);
  ok('undo restores the move count', await page.evaluate(() => G.moves === 0));

  for (const id of sol) {
    if (await page.evaluate(() => G.state.status !== 'playing')) break;
    await tapTroupe(id);
    await idle();
  }
  await page.waitForTimeout(600);
  ok('the win dialog appears', await page.evaluate(() => document.getElementById('winDlg').classList.contains('show')));
  await page.click('#winQuit');
  await page.waitForTimeout(600);
  ok('the win dialog closes', await page.evaluate(() => !document.getElementById('winDlg').classList.contains('show')));

  // --- screens ---
  await page.click('#btnMap'); await page.waitForTimeout(400);
  ok('the map opens', await page.evaluate(() => document.getElementById('mapScreen').classList.contains('active')));
  await page.click('#mapBack'); await page.waitForTimeout(300);
  await page.click('#btnShop'); await page.waitForTimeout(400);
  ok('the shop opens', await page.evaluate(() => document.getElementById('shopScreen').classList.contains('active')));
  const shop = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('#shopScreen .shopItem')];
    let blank = 0;
    rows.forEach(r => {
      const cv = r.querySelector('canvas.shopIcon');
      if (!cv) { blank++; return; }
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let painted = 0;
      for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) painted++;
      if (painted < 20) blank++;
    });
    return { rows: rows.length, blank };
  });
  ok('every shop item has a drawn preview', shop.rows === 20 && shop.blank === 0);
  const pandaRows = await page.evaluate(() => [...document.querySelectorAll('#shopPandas .shopItem')].map(r => {
    const cv = r.querySelector('canvas.shopIcon');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 40) if (d[i + 3] > 20 && (d[i] > 45 || d[i + 1] > 45 || d[i + 2] > 45)) n++;
    return { name: r.querySelector('.shopName').textContent, painted: n };
  }));
  ok('the shop sells five panda designs, each drawn', pandaRows.length === 5 && pandaRows.every(r => r.painted > 20));
  const shopBuy = await page.evaluate(() => {
    SAVE.bamboo = 500;
    const before = SAVE.shape;
    const btn = document.querySelectorAll('#shopShapes .shopItem')[2].querySelector('button');
    btn.click();
    return { before, after: SAVE.shape, owned: SAVE.ownedShapes.length, bamboo: SAVE.bamboo };
  });
  ok('buying a lantern shape owns and equips it', shopBuy.after !== shopBuy.before && shopBuy.owned >= 2 && shopBuy.bamboo < 500);
  const pandaBuy = await page.evaluate(() => {
    SAVE.bamboo = 500;
    const before = SAVE.panda;
    document.querySelectorAll('#shopPandas .shopItem')[1].querySelector('button').click();
    return { before, after: SAVE.panda, owned: SAVE.ownedPandas.length };
  });
  ok('buying a panda design owns and equips it', pandaBuy.after !== pandaBuy.before && pandaBuy.owned >= 2);
  await page.click('#shopBack'); await page.waitForTimeout(300);
  await page.click('#btnSettings'); await page.waitForTimeout(300);
  ok('the settings open', await page.evaluate(() => document.getElementById('settingsScreen').classList.contains('active')));
  await page.click('#setBack'); await page.waitForTimeout(300);
  await page.click('#btnHow'); await page.waitForTimeout(500);
  ok('how-to play opens', await page.evaluate(() => document.getElementById('howScreen').classList.contains('active')));
  ok('the how-to diagram is drawn', await page.evaluate(() => {
    const c = document.getElementById('howCanvas');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] > 30) n++;
    return n > 200;
  }));
  await page.click('#howBack'); await page.waitForTimeout(300);

  // --- helpers ---
  await page.click('#btnPlay'); await page.waitForTimeout(2500); await idle();
  await page.click('#hHint'); await page.waitForTimeout(1500);
  const hint = await page.evaluate(() => ({ focus: G.focusId, helpers: G.helpersUsed, hints: SAVE.helpers.hint }));
  ok('a hint highlights a troupe', hint.focus !== null && hint.focus !== undefined);
  ok('a hint costs one helper and one star', hint.hints === 2 && hint.helpers === 1);
  await page.click('#hSpare'); await page.waitForTimeout(700);
  ok('a spare mat adds a 5th mat', await page.evaluate(() => G.state.mats.length === 5));
  ok('the mat row still fits the screen', await page.evaluate(() =>
    layout.matRowX + layout.matSlot * G.state.mats.length <= document.getElementById('game').clientWidth - 4));
  await page.click('#btnPause'); await page.waitForTimeout(400);
  ok('the pause dialog opens', await page.evaluate(() => document.getElementById('pauseDlg').classList.contains('show')));
  await page.click('#pauseResume'); await page.waitForTimeout(300);

  await ctx.close();
  await browser.close();
  console.log(results.join('\n'));
  console.log(errors.length ? '\nERRORS:\n' + errors.join('\n') : '\nNO PAGE ERRORS');
  process.exit(errors.length ? 1 : 0);
})();