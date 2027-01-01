// Browser smoke test for the v2 graphics scaffold.
// Requires Playwright (e.g. NODE_PATH=/tmp/pwrun/node_modules) and a static
// server for the repo root on http://localhost:8123:
//   python3 -m http.server 8123 --directory . &
//   node v2/test/smoke.cjs
const { chromium } = require("playwright");

(async () => {
  const url = process.env.V2_URL || "http://localhost:8123/v2/";
  const shotPath = process.env.V2_SHOT || "/tmp/v2-scaffold.png";
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  const checks = [];
  const check = (name, cond, extra) => checks.push({ name, ok: !!cond, extra: extra || "" });

  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => window.__scaffold && window.__scaffold.ready && window.__scaffold.engine, null, { timeout: 30000 });

  const probe = await page.evaluate(() => {
    const c = document.querySelector("canvas");
    return {
      renderer: window.__scaffold.renderer,
      phaser: window.__scaffold.phaser,
      worker: window.__scaffold.worker,
      engine: window.__scaffold.engine,
      engineText: document.querySelector('[data-probe="engine"]').textContent,
      rendererText: document.querySelector('[data-probe="renderer"]').textContent,
      canvas: c ? { w: c.width, h: c.height } : null,
    };
  });
  check("page boots with zero page/console errors", errors.length === 0, errors.join(" | "));
  check("Phaser 4.3.0 is running", probe.phaser === "4.3.0", probe.phaser);
  check("WebGL renderer active", probe.renderer === "webgl", probe.renderer + " / " + probe.rendererText);
  check("canvas has a non-zero size", !!probe.canvas && probe.canvas.w > 0 && probe.canvas.h > 0, JSON.stringify(probe.canvas));
  check("module worker started", probe.worker === true);
  check("worker generated level 1 from the extracted engine", !!probe.engine && probe.engine.troupes === 4 && probe.engine.lanterns === 10 && probe.engine.caps === 10, probe.engineText);

  const sceneInfo = await page.evaluate(() => {
    const scene = window.__game && window.__game.scene.getScene("Scaffold");
    if (!scene) return null;
    return { tweens: scene.tweens.getTweens().length, children: scene.root ? scene.root.length : 0, spark: scene.textures.exists("spark") };
  });
  check("scaffold scene is running with live built-in tweens", !!sceneInfo && sceneInfo.tweens >= 5 && sceneInfo.children > 5, JSON.stringify(sceneInfo));

  const shot = await page.screenshot({ path: shotPath });
  check("desktop screenshot captured (non-trivial content)", shot.length > 30000, shot.length + " bytes -> " + shotPath);

  await page.setViewportSize({ width: 420, height: 760 });
  await page.waitForTimeout(700);
  const resized = await page.evaluate(() => {
    const c = document.querySelector("canvas");
    const scene = window.__game.scene.getScene("Scaffold");
    return { w: c.width, h: c.height, sceneW: scene.scale.width, sceneH: scene.scale.height, tweens: scene.tweens.getTweens().length };
  });
  check("canvas + scene follow a resize to phone size", resized.w === 420 && resized.h === 760 && resized.sceneW === 420 && resized.tweens >= 5, JSON.stringify(resized));
  await page.screenshot({ path: shotPath.replace(/\.png$/, "-phone.png") });
  check("no errors after resize", errors.length === 0, errors.join(" | "));

  await browser.close();
  let pass = 0;
  for (const c of checks) {
    if (c.ok) pass++;
    console.log((c.ok ? "PASS" : "FAIL") + " — " + c.name + (c.extra && !c.ok ? "  [" + c.extra + "]" : ""));
  }
  console.log(pass + "/" + checks.length + " checks passed");
  process.exit(pass === checks.length ? 0 : 1);
})().catch(err => { console.error(err); process.exit(1); });
