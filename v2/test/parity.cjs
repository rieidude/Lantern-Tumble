// Parity check: the extracted v2 engine generates the exact same boards as the
// legacy index.html for a sample of levels across every difficulty band.
// Needs Playwright + a static server for the repo root on port 8123:
//   node v2/test/parity.cjs
const { chromium } = require("playwright");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

(async () => {
  const engine = await import(pathToFileURL(path.resolve(__dirname, "../src/engine/index.js")).href);
  const levels = [1, 2, 3, 5, 10, 18, 27, 33, 44, 52, 61, 68, 77, 88, 100];
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(process.env.LEGACY_URL || "http://localhost:8123/index.html", { waitUntil: "load" });
  const legacy = await page.evaluate((levels) => {
    const out = {};
    for (const l of levels) out[l] = JSON.stringify(findLevel(l).state);
    return out;
  }, levels);
  await browser.close();
  let ok = 0;
  for (const l of levels) {
    const mine = JSON.stringify(engine.findLevel(l).state);
    const same = mine === legacy[l];
    if (same) ok++;
    console.log((same ? "PASS" : "FAIL") + " — level " + l + (same ? " matches legacy board" : " DIFFERS from legacy"));
  }
  console.log(ok + "/" + levels.length + " levels identical to legacy");
  process.exit(ok === levels.length ? 0 : 1);
})().catch(err => { console.error(err); process.exit(1); });
