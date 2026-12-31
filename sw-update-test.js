/* Lantern Tumble - service worker update test.
 *
 * Checks the "Update ready - tap to refresh" button on the home page:
 * a new service worker must be detected, the button must appear, and
 * tapping it must actually refresh the page onto the new build.
 *
 * The test runs against a throw-away copy of the game on its own port, so
 * the real project files are never touched and the real service worker
 * registration is never disturbed.
 *
 * Usage:
 *   npm i playwright && npx playwright install chromium
 *   node sw-update-test.js
 */
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8131;
const URL = 'http://localhost:' + PORT + '/index.html';
const SRC = __dirname;
const results = [];
const errors = [];
const ok = (name, cond, extra) => {
  results.push((cond ? 'PASS ' : 'FAIL ') + name);
  if (!cond) errors.push('FAILED: ' + name + (extra ? ' -- ' + extra : ''));
};

// the files the service worker caches, so the copy behaves like the real thing
const FILES = ['index.html', 'sw.js', 'manifest.webmanifest', 'icon.svg', 'hero.png',
  'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png',
  'favicon-32.png', 'README.md', 'make-icons.html'];

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lantern-sw-'));
  for (const f of FILES) {
    const from = path.join(SRC, f);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dir, f));
  }
  // a build marker so we can see which build the page is running
  const baseIndex = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const baseSw = fs.readFileSync(path.join(dir, 'sw.js'), 'utf8');

  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--directory', dir],
    { stdio: 'ignore' });
  const cleanup = () => { try { server.kill(); } catch (e) {} fs.rmSync(dir, { recursive: true, force: true }); };
  process.on('exit', cleanup);

  await new Promise(r => setTimeout(r, 1200));

  const browser = await chromium.launch();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('PAGEERROR ' + e.message));
  await page.addInitScript(() => { window.__loadId = Math.random(); });

  // --- the first visit installs the worker ---
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, { timeout: 30000 });
  await page.waitForTimeout(600);
  ok('no update button before any update',
    await page.evaluate(() => document.getElementById('btnUpdate').style.display === 'none'));

  // --- deploy a new build, the way a release would ---
  fs.writeFileSync(path.join(dir, 'index.html'),
    baseIndex.replace('</body>', '<script>window.__BUILD__="next";</script></body>'));
  fs.writeFileSync(path.join(dir, 'sw.js'), baseSw.replace(/lantern-tumble-v\d+/, 'lantern-tumble-next'));

  // the player comes back to the app -> the app checks for a new worker
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  let shown = true;
  try {
    await page.waitForFunction(() => document.getElementById('btnUpdate').style.display !== 'none', { timeout: 30000 });
  } catch (e) { shown = false; }
  ok('the update button appears when a new worker is installed', shown);

  if (shown) {
    const before = await page.evaluate(() => window.__loadId);
    await page.click('#btnUpdate');
    await page.waitForTimeout(4000);
    const after = await page.evaluate(() => window.__loadId);
    const post = await page.evaluate(async () => ({
      build: window.__BUILD__ || 'old',
      caches: await caches.keys(),
      controlled: !!navigator.serviceWorker.controller
    }));
    ok('tapping the button refreshes the page', before !== after, 'loadId ' + before + ' -> ' + after);
    ok('the new build is live after the refresh', post.build === 'next', JSON.stringify(post));
    ok('the new worker replaced the old one', post.caches.length === 1 && post.caches[0] === 'lantern-tumble-next', JSON.stringify(post.caches));
    ok('the page is controlled by the service worker', post.controlled);
    ok('no update button is shown any more',
      await page.evaluate(() => document.getElementById('btnUpdate').style.display === 'none'));
  }

  await ctx.close();
  await browser.close();
  cleanup();
  console.log(results.join('\n'));
  console.log(errors.length ? '\nERRORS:\n' + errors.join('\n') : '\nNO PAGE ERRORS');
  process.exit(errors.length ? 1 : 0);
})();
