/* Lantern Tumble - the Nightly Lantern playthrough test.
 *
 * The nightly win used to be proved by calling onWin() from the console.
 * That skipped the whole game: nobody had ever played a nightly level from
 * the first tap to the win dialog. This script does exactly that - it opens
 * tonight's nightly level with the real button and taps every troupe of the
 * solution with the mouse, waiting for each move to land before the next
 * tap, so the whole nightly path (pointer -> rules -> animation -> win ->
 * reward -> back onto the journey) is exercised for real.
 *
 * Usage:
 *   npm i playwright && npx playwright install chromium
 *   python3 -m http.server 8123 &
 *   node nightly-test.js
 */
const { chromium } = require('playwright');

const URL = process.env.GAME_URL || 'http://localhost:8123/index.html';
const results = [];
const errors = [];
const ok = (name, cond, extra) => {
  results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra && !cond ? ' -- ' + extra : ''));
  if (!cond) errors.push('FAILED: ' + name + (extra ? ' -- ' + extra : ''));
};

let browser = null;
let page = null;

async function main() {
  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  page = await ctx.newPage();
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE ' + m.text()); });

  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForSelector('#titleScreen.active', { timeout: 20000 });

  // count the real pointer events that reach the board
  await page.evaluate(() => {
    window.__pointerTaps = 0;
    document.getElementById('game').addEventListener('pointerup', () => { window.__pointerTaps++; });
  });

  // --- open tonight's nightly level with the real button ---
  await page.click('#btnNightly');
  await page.waitForSelector('#gameScreen.active', { timeout: 20000 });
  await page.waitForFunction(() => !G.animBusy, { timeout: 30000 });

  // the whole board has to be on screen, or a tap would land nowhere
  const box = await page.evaluate(() => {
    const r = document.getElementById('game').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, vh: innerHeight };
  });
  if (box.bottom > box.vh || box.top < 0) {
    await page.setViewportSize({ width: 1280, height: Math.ceil(box.bottom - box.top + 160) });
    await page.waitForTimeout(300);
  }

  const start = await page.evaluate(() => ({
    mode: G.mode, level: G.level, daily: dailyNumber(),
    title: document.getElementById('levelTitle').textContent,
    troupes: G.state.troupes.length,
    lanterns: G.state.rivers.reduce((a, l) => a + l.length, 0),
    solution: G.solution.slice(),
    confirm: !!SAVE.settings.confirm,
    bamboo: SAVE.bamboo,
    saved: JSON.parse(JSON.stringify(SAVE.current))
  }));
  ok("the nightly button opens tonight's nightly level",
    start.mode === 'nightly' && start.level === start.daily && /nightly/i.test(start.title),
    JSON.stringify(start));
  ok('the nightly level is a real level with a solution to play',
    start.solution.length > 0 && start.troupes > 0 && start.lanterns > 0, JSON.stringify(start));

  // A tip modal covers the board, so a player dismisses it before playing.
  const dismissTip = async () => {
    const shown = await page.evaluate(() => document.getElementById('tooltip').classList.contains('show'));
    if (!shown) return false;
    await page.click('#tooltip .btn.primary');
    await page.waitForTimeout(150);
    return true;
  };

  const tapTroupe = async (id) => {
    // input is ignored while the animation queue is busy, and the move that
    // just finished may have raised a tip modal over the board - so wait
    // for the board to settle first, then clear the tip, then tap.
    await page.waitForFunction(() => !G.animBusy, { timeout: 30000 });
    await dismissTip();
    const pt = await page.evaluate((tid) => {
      const t = G.state.troupes.find(x => x.id === tid);
      if (!t) return null;
      const px = hexToPixel(t.head[0], t.head[1]);
      const r = document.getElementById('game').getBoundingClientRect();
      return { x: r.left + px[0], y: r.top + px[1] };
    }, id);
    if (!pt) return null;
    const before = await page.evaluate(() => G.moves);
    // a plain mouse pointer, exactly like a player
    await page.mouse.click(pt.x, pt.y);
    if (start.confirm) await page.mouse.click(pt.x, pt.y);   // "tap again to send" mode
    return before;
  };

  // --- play the level by tapping ---
  let played = 0, problem = null;
  for (const id of start.solution) {
    const before = await tapTroupe(id);
    if (before === null) { problem = 'troupe ' + id + ' was not on the meadow'; break; }
    played++;
    try {
      await page.waitForFunction(b => G.moves > b, before, { timeout: 15000 });
    } catch (e) {
      problem = 'the tap on troupe ' + id + ' did not register a move ' + JSON.stringify(
        await page.evaluate(() => ({
          moves: G.moves, status: G.state.status, busy: G.animBusy, pending: G.pendingConfirm,
          tip: document.getElementById('tooltip').classList.contains('show'),
          stuck: document.getElementById('stuckDlg').classList.contains('show'),
          win: document.getElementById('winDlg').classList.contains('show')
        })));
      break;
    }
  }
  ok('every tap of the solution registered a move', !problem, problem || '');

  await page.waitForFunction(() => !G.animBusy, { timeout: 30000 });
  await page.waitForSelector('#winDlg.show', { timeout: 20000 }).catch(() => {});

  const after = await page.evaluate(() => ({
    status: G.state.status, moves: G.moves, history: G.history.slice(),
    troupes: G.state.troupes.length,
    lanterns: G.state.rivers.reduce((a, l) => a + l.length, 0),
    mats: G.state.mats.map(m => m.troupeId),
    helpersUsed: G.helpersUsed, pointerTaps: window.__pointerTaps,
    winShown: document.getElementById('winDlg').classList.contains('show'),
    winTitle: document.getElementById('winTitle').textContent,
    winStars: document.getElementById('winStars').textContent,
    winNext: document.getElementById('winNext').textContent,
    winText: document.getElementById('winText').textContent,
    bamboo: SAVE.bamboo, streak: SAVE.streak, lastNightly: SAVE.lastNightly, today: todayKey(),
    saved: JSON.parse(JSON.stringify(SAVE.current)), journey: journeyContinueLevel(),
    reward: bambooReward(G.level, false)
  }));

  ok('the taps reached the board as real pointer events',
    after.pointerTaps === played * (start.confirm ? 2 : 1),
    'taps=' + after.pointerTaps + ' moves=' + played);
  ok('the moves are exactly the taps of the solution, in order',
    after.moves === start.solution.length && after.history.join(',') === start.solution.join(','),
    after.history.join(',') + ' vs ' + start.solution.join(','));
  ok('the nightly level is won by tapping',
    after.status === 'win' && after.troupes === 0 && after.lanterns === 0 && after.mats.every(m => m == null),
    JSON.stringify({ status: after.status, troupes: after.troupes, lanterns: after.lanterns, mats: after.mats }));
  ok('the level was won without a helper', after.helpersUsed === 0, 'helpers=' + after.helpersUsed);
  ok('the win dialog appears', after.winShown);
  ok('the dialog names the nightly', /nightly/i.test(after.winTitle), after.winTitle);
  ok('the dialog offers to continue the journey', /continue/i.test(after.winNext), after.winNext);
  ok('the dialog names the journey level',
    after.winText.indexOf('level ' + after.journey) !== -1, after.winText);
  ok('a night without helpers is worth three stars', after.winStars === '\u2605\u2605\u2605', after.winStars);
  ok('the win pays the bamboo reward',
    after.bamboo === start.bamboo + after.reward, after.bamboo + ' vs ' + (start.bamboo + after.reward));
  ok('the nightly counts as cleared today', after.lastNightly === after.today,
    after.lastNightly + ' vs ' + after.today);
  ok('the streak counts the day', after.streak === 1, 'streak=' + after.streak);
  ok('the nightly did not overwrite the journey position',
    after.saved.mode === 'journey' && after.saved.level === start.saved.level,
    JSON.stringify(after.saved));

  // --- the win dialog sends the player back onto the journey ---
  let cont = null;
  if (after.winShown) {
    await page.click('#winNext');
    await page.waitForTimeout(1500);
    await page.waitForFunction(() => !G.animBusy, { timeout: 30000 });
    cont = await page.evaluate(() => ({
      mode: G.mode, level: G.level, journey: journeyContinueLevel(),
      game: document.getElementById('gameScreen').classList.contains('active'),
      title: document.getElementById('levelTitle').textContent,
      winHidden: !document.getElementById('winDlg').classList.contains('show')
    }));
  }
  ok('continuing after the nightly win returns to the journey',
    !!cont && cont.mode === 'journey' && cont.level === cont.journey && cont.game && cont.winHidden,
    cont ? JSON.stringify(cont) : 'there was no win dialog to continue from');

  await ctx.close();
}

(async () => {
  try {
    await main();
  } catch (e) {
    errors.push('CRASH ' + (e && e.message ? e.message : String(e)));
    if (page) {
      try {
        const dump = await page.evaluate(() => ({
          mode: G.mode, level: G.level, status: G.state && G.state.status,
          moves: G.moves, history: G.history.slice(),
          troupes: G.state && G.state.troupes.length,
          lanterns: G.state && G.state.rivers.reduce((a, l) => a + l.length, 0),
          mats: G.state && G.state.mats.map(m => m.troupeId),
          busy: G.animBusy, pending: G.pendingConfirm, helpersUsed: G.helpersUsed,
          win: document.getElementById('winDlg').classList.contains('show'),
          stuck: document.getElementById('stuckDlg').classList.contains('show'),
          tip: document.getElementById('tooltip').classList.contains('show')
        }));
        errors.push('STATE ' + JSON.stringify(dump));
      } catch (e2) {}
    }
  }
  if (browser) await browser.close();
  console.log(results.join('\n'));
  console.log(errors.length ? '\nERRORS:\n' + errors.join('\n') : '\nNO PAGE ERRORS');
  process.exit(errors.length ? 1 : 0);
})();
