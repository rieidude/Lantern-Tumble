/* Lantern Tumble v2 - service worker update test.
 *
 * Checks the "Update ready - tap to refresh" button in the v2 app:
 * a new service worker must be detected, the button must appear, and
 * tapping it must actually refresh the page onto the new build.
 *
 * Runs against a throw-away copy of the shipped runtime on its own port,
 * so the real project files and service worker registration are never
 * disturbed.
 *
 * Usage:
 *   NODE_PATH=/tmp/pwrun/node_modules node test/sw-update.cjs
 */
const { chromium } = require("playwright");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const PORT = Number(process.env.V2_SW_PORT || 8132);
const SRC = path.resolve(__dirname, "..");
const results = [];
const errors = [];
function ok(name, cond, extra) {
  results.push((cond ? "PASS " : "FAIL ") + name + (cond || !extra ? "" : " -- " + extra));
  if (!cond) errors.push("FAILED: " + name + (extra ? " -- " + extra : ""));
}

function waitForServer(port, timeoutMs = 8000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const tick = () => {
      const req = http.get({ host: "127.0.0.1", port, path: "/index.html", timeout: 1000 }, (res) => {
        res.resume();
        resolve(true);
      });
      req.on("error", () => {
        if (Date.now() - start > timeoutMs) resolve(false);
        else setTimeout(tick, 150);
      });
      req.on("timeout", () => { req.destroy(); });
    };
    tick();
  });
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lantern-v2-sw-"));
  /* Copy only the shipped runtime (never .git, docs, tests or screenshots). */
  const RUNTIME_FILES = [
    "index.html", "styles.css", "manifest.webmanifest", "sw.js",
    "icon.svg", "favicon-32.png", "icon-192.png", "icon-512.png",
    "icon-maskable-512.png", "apple-touch-icon.png", "panda.png",
  ];
  const RUNTIME_DIRS = ["src", "vendor"];
  for (const f of RUNTIME_FILES) {
    const from = path.join(SRC, f);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(dir, f));
  }
  for (const d of RUNTIME_DIRS) {
    fs.cpSync(path.join(SRC, d), path.join(dir, d), { recursive: true });
  }
  const baseIndex = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const baseSw = fs.readFileSync(path.join(dir, "sw.js"), "utf8");
  const oldVersion = (baseSw.match(/const VERSION\s*=\s*"([^"]+)"/) || [])[1];
  const newVersion = "lantern-tumble-v2-next";

  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1", "--directory", dir], { stdio: "ignore" });
  const cleanup = () => {
    try { server.kill(); } catch (e) {}
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  };
  process.on("exit", cleanup);

  const up = await waitForServer(PORT);
  ok("temp static server is up on port " + PORT, up);
  if (!up) throw new Error("static server did not start");

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 900, height: 640 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push("PAGEERROR " + e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/ReadPixels|GL Driver/.test(m.text())) errors.push("CONSOLE " + m.text());
  });
  await page.addInitScript(() => { window.__loadId = Math.random(); });

  // --- the first visit installs the worker ---
  await page.goto("http://127.0.0.1:" + PORT + "/index.html", { waitUntil: "load" });
  await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller !== null, null, { timeout: 30000 });
  await page.waitForFunction(
    () => window.__app && window.__app.screens && window.__app.renderer && window.__app.screen === "titleScreen",
    null, { timeout: 30000 }
  );
  await page.waitForTimeout(600);
  const initial = await page.evaluate(async (ver) => ({
    hidden: document.getElementById("btnUpdate").hidden,
    updateShown: window.__app.pwa.updateShown,
    controlled: window.__app.pwa.controlled,
    caches: await caches.keys(),
  }), oldVersion);
  ok("no update button before any update",
    initial.hidden === true && initial.updateShown === false && initial.controlled === true,
    JSON.stringify(initial));
  ok("initial service worker cache uses the current version",
    initial.caches.length === 1 && initial.caches[0] === oldVersion,
    JSON.stringify(initial.caches));

  // --- deploy a new build, the way a release would ---
  fs.writeFileSync(path.join(dir, "index.html"),
    baseIndex.replace("</body>", '<script>window.__BUILD__="next";</script></body>'));
  fs.writeFileSync(path.join(dir, "sw.js"),
    baseSw.replace(/const VERSION\s*=\s*"[^"]+"/, 'const VERSION = "' + newVersion + '"'));

  // the player comes back to the app -> the app checks for a new worker
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: false, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  let shown = true;
  try {
    await page.waitForFunction(() => document.getElementById("btnUpdate").hidden === false, null, { timeout: 30000 });
  } catch (e) { shown = false; }
  ok("the update button appears when a new worker is installed", shown);

  if (shown) {
    const before = await page.evaluate(() => window.__loadId);
    const nav = page.waitForNavigation({ waitUntil: "load", timeout: 30000 }).catch(() => null);
    await page.click("#btnUpdate");
    await nav;
    await page.waitForFunction(
      () => window.__app && window.__app.screens && window.__app.renderer && window.__app.screen === "titleScreen",
      null, { timeout: 40000 }
    );
    const after = await page.evaluate(async () => ({
      loadId: window.__loadId,
      build: window.__BUILD__ || "old",
      caches: await caches.keys(),
      controlled: !!(navigator.serviceWorker && navigator.serviceWorker.controller),
      updateHidden: document.getElementById("btnUpdate").hidden,
      updateShown: window.__app.pwa.updateShown,
    }));
    ok("tapping the button refreshes the page", before !== after.loadId, "loadId " + before + " -> " + after.loadId);
    ok("the new build is live after the refresh", after.build === "next", JSON.stringify(after));
    ok("the new worker replaced the old one",
      after.caches.length === 1 && after.caches[0] === newVersion, JSON.stringify(after.caches));
    ok("the page is controlled by the service worker", after.controlled === true);
    ok("no update button is shown any more after the refresh",
      after.updateHidden === true && after.updateShown === false,
      "hidden=" + after.updateHidden + " shown=" + after.updateShown);
  }

  await ctx.close();
  await browser.close();
  cleanup();
  console.log(results.join("\n"));
  console.log(errors.length ? "\nERRORS:\n" + errors.join("\n") : "\nNO PAGE ERRORS");
  process.exit(errors.length || results.some((r) => r.startsWith("FAIL")) ? 1 : 0);
})().catch((err) => {
  cleanup();
  console.error(err);
  console.log(results.join("\n"));
  console.log(errors.join("\n"));
  process.exit(1);
});
