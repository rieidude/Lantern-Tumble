// Phase 4 unit tests: pure screen model (shop catalogue/purchases/exchange,
// journey map), manifest/icon/service-worker coverage, and PWA plumbing with
// a fake window/document/navigator. No browser needed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  BAMBOO_PER_COIN, HELPER_SHOP, catalogue, exchangeState, exchangeCoins,
  exchangeAll, buyItem, equipItem, ensureBaselineOwned, mapModel,
} from "../src/ui/model.js";
import { initPwa } from "../src/platform/pwa.js";
import { PLACES, SHAPES, PATTERNS, PANDAS } from "../src/engine/config.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fixture(over = {}) {
  return {
    version: 1, unlocked: 1, stars: {}, bamboo: 120, coins: 0,
    helpers: { spare: 3, whistle: 3, hint: 3 },
    ownedShapes: ["round"], ownedPatterns: ["plain"], ownedPandas: ["classic"],
    shape: "round", pattern: "plain", panda: "classic",
    settings: {}, streak: 0, lastNightly: "", seenTips: {},
    current: { mode: "journey", level: 1, moves: [] }, endlessBest: 0, savedAt: 1,
    ...over,
  };
}

test("catalogue: 20 items across helpers/pandas/shapes/patterns with legacy prices and button states", () => {
  const save = fixture();
  const cat = catalogue(save);
  assert.equal(cat.helpers.length, 3);
  assert.equal(cat.pandas.length, PANDAS.length);
  assert.equal(cat.shapes.length, SHAPES.length);
  assert.equal(cat.patterns.length, PATTERNS.length);
  assert.equal(cat.helpers.length + cat.pandas.length + cat.shapes.length + cat.patterns.length, 20);

  assert.deepEqual(cat.helpers.map((h) => h.id), HELPER_SHOP.map((h) => h.id));
  assert.deepEqual(cat.helpers.map((h) => h.cost), [8, 10, 8]);
  for (const h of cat.helpers) {
    assert.equal(h.status.action, "buy");
    assert.equal(h.status.disabled, false);
    assert.match(h.sub, /you have 3/);
    assert.deepEqual(h.preview, { kind: "helper", id: h.id });
  }

  // starter cosmetics are active and disabled; the rest are buyable at their config price
  const active = [
    cat.shapes.find((s) => s.id === "round"),
    cat.patterns.find((p) => p.id === "plain"),
    cat.pandas.find((p) => p.id === "classic"),
  ];
  for (const item of active) {
    assert.equal(item.status.action, "active");
    assert.equal(item.status.disabled, true);
    assert.equal(item.status.active, true);
    assert.equal(item.sub, "In use now");
  }
  for (const s of cat.shapes.filter((x) => x.id !== "round")) {
    assert.equal(s.status.action, "buy");
    assert.equal(s.status.cost, SHAPES.find((x) => x.id === s.id).cost);
    assert.equal(s.sub, "Not owned yet");
    assert.deepEqual(s.preview, { kind: "shape", id: s.id });
  }
  for (const p of cat.patterns.filter((x) => x.id !== "plain")) {
    assert.equal(p.status.action, "buy");
    assert.equal(p.status.cost, PATTERNS.find((x) => x.id === p.id).cost);
    assert.deepEqual(p.preview, { kind: "pattern", id: p.id });
  }
  for (const p of cat.pandas.filter((x) => x.id !== "classic")) {
    assert.equal(p.status.action, "buy");
    assert.equal(p.status.cost, PANDAS.find((x) => x.id === p.id).cost);
    assert.deepEqual(p.preview, { kind: "panda", id: p.id });
  }

  // owned but not equipped → free equip
  save.ownedShapes.push("star");
  const star = catalogue(save).shapes.find((s) => s.id === "star");
  assert.equal(star.status.action, "equip");
  assert.equal(star.status.disabled, false);
  assert.equal(star.sub, "Owned");
});

test("shop exchange: 10 bamboo = 1 coin, single/10/all math, refusals", () => {
  assert.equal(BAMBOO_PER_COIN, 10);
  const save = fixture({ bamboo: 5, coins: 2 });
  let ex = exchangeState(save);
  assert.equal(ex.maxCoins, 0);
  assert.equal(ex.can1, false);
  assert.equal(ex.can10, false);
  assert.equal(ex.canAll, false);
  assert.equal(ex.note, "10 bamboo = 1 coin. Levels pay bamboo; the shop takes coins.");
  assert.deepEqual(exchangeCoins(save, 1), { ok: false, reason: "bamboo" });
  assert.equal(save.bamboo, 5);
  assert.equal(save.coins, 2);

  save.bamboo = 155;
  ex = exchangeState(save);
  assert.equal(ex.maxCoins, 15);
  assert.equal(ex.can1, true);
  assert.equal(ex.can10, true);
  assert.equal(ex.canAll, true);
  assert.equal(exchangeCoins(save, 0).ok, false);
  assert.equal(exchangeCoins(save, 16).ok, false);
  assert.deepEqual(exchangeCoins(save, 1), { ok: true, coins: 1 });
  assert.equal(save.bamboo, 145);
  assert.equal(save.coins, 3);
  const all = exchangeAll(save);
  assert.deepEqual(all, { ok: true, coins: 14 });
  assert.equal(save.bamboo, 5);
  assert.equal(save.coins, 17);
  assert.equal(exchangeAll(save).ok, false); // nothing left to exchange
  assert.equal(save.bamboo, 5);
  assert.equal(save.coins, 17);
});

test("shop purchases: coins only, helpers stack, cosmetics own+equip, equip owned free", () => {
  const save = fixture({ coins: 100, bamboo: 500 });
  const cat = catalogue(save);
  const byId = (group, id) => cat[group].find((x) => x.id === id);

  // shape: 40 coins, owned + equipped; bamboo untouched
  assert.deepEqual(buyItem(save, byId("shapes", "star")), { ok: true, cost: 40 });
  assert.equal(save.coins, 60);
  assert.equal(save.bamboo, 500);
  assert.ok(save.ownedShapes.includes("star"));
  assert.equal(save.shape, "star");

  // panda: 35 coins
  assert.deepEqual(buyItem(save, byId("pandas", "bow")), { ok: true, cost: 35 });
  assert.equal(save.coins, 25);
  assert.ok(save.ownedPandas.includes("bow"));
  assert.equal(save.panda, "bow");

  // pattern costing 35 with 25 coins → refused, nothing changes
  assert.deepEqual(buyItem(save, byId("patterns", "gold")), { ok: false, reason: "coins" });
  assert.equal(save.coins, 25);
  assert.equal(save.pattern, "plain");
  assert.ok(!save.ownedPatterns.includes("gold"));

  // helpers stack and do not disturb equipped cosmetics
  assert.deepEqual(buyItem(save, byId("helpers", "spare")), { ok: true, cost: 8 });
  assert.equal(save.coins, 17);
  assert.equal(save.helpers.spare, 4);
  assert.deepEqual(buyItem(save, byId("helpers", "hint")), { ok: true, cost: 8 });
  assert.equal(save.coins, 9);
  assert.equal(save.helpers.hint, 4);
  assert.equal(save.helpers.whistle, 3);
  assert.equal(save.shape, "star");
  assert.equal(save.panda, "bow");

  // equip owned for free; refuse unowned and helpers
  assert.deepEqual(equipItem(save, { group: "shapes", id: "round" }), { ok: true });
  assert.equal(save.shape, "round");
  assert.equal(save.coins, 9);
  assert.deepEqual(equipItem(save, { group: "patterns", id: "gold" }), { ok: false, reason: "notOwned" });
  assert.deepEqual(equipItem(save, { group: "helpers", id: "spare" }), { ok: false, reason: "notOwned" });
  assert.equal(save.pattern, "plain");

  // zero coins → every priced item fails cleanly
  save.coins = 0;
  const before = JSON.stringify(save);
  assert.deepEqual(buyItem(save, byId("shapes", "petal")), { ok: false, reason: "coins" });
  assert.equal(JSON.stringify(save), before);
  assert.equal(buyItem(null, byId("shapes", "petal")).ok, false);
  assert.equal(buyItem(save, null).ok, false);
  assert.equal(equipItem(null, null).ok, false);
});

test("baseline ownership normalization keeps starter items owned", () => {
  const save = { helpers: {} };
  ensureBaselineOwned(save);
  assert.deepEqual(save.ownedShapes, ["round"]);
  assert.deepEqual(save.ownedPatterns, ["plain"]);
  assert.deepEqual(save.ownedPandas, ["classic"]);

  const existing = { ownedShapes: ["star"], ownedPatterns: ["gold", "plain"], ownedPandas: ["bow"] };
  ensureBaselineOwned(existing);
  assert.deepEqual(existing.ownedShapes, ["star", "round"]);
  assert.deepEqual(existing.ownedPatterns, ["gold", "plain"]);
  assert.deepEqual(existing.ownedPandas, ["bow", "classic"]);
  ensureBaselineOwned(existing);
  assert.equal(existing.ownedShapes.length, 2);
  assert.equal(existing.ownedPandas.length, 2);
  ensureBaselineOwned(null); // no throw
});

test("map model: 20 places × 10 levels with unlock/current/stars/locked states", () => {
  const save = fixture({ unlocked: 5, stars: { 1: 3, 2: 1 }, current: { mode: "journey", level: 3, moves: [] } });
  const model = mapModel(save);
  assert.equal(model.length, 20);
  assert.deepEqual(model.map((p) => p.place), PLACES);
  let total = 0, open = 0, locked = 0, current = 0;
  model.forEach((panel, pi) => {
    assert.equal(panel.index, pi);
    assert.equal(panel.nodes.length, 10);
    panel.nodes.forEach((node, i) => {
      total++;
      assert.equal(node.level, pi * 10 + i + 1);
      assert.equal(node.unlocked, node.level <= 5);
      assert.equal(node.done, node.level <= 5);
      assert.equal(node.locked, node.level > 5);
      if (node.current) { current++; assert.equal(node.level, 3); }
      assert.equal(node.stars, node.level === 1 ? 3 : node.level === 2 ? 1 : 0);
      if (node.locked) locked++; else open++;
    });
  });
  assert.equal(total, 200);
  assert.equal(open, 5);
  assert.equal(locked, 195);
  assert.equal(current, 1);

  // clamping and non-journey current
  assert.equal(mapModel({ unlocked: 0 }).flatMap((p) => p.nodes).filter((n) => n.unlocked).length, 1);
  assert.equal(mapModel({ unlocked: 200 }).flatMap((p) => p.nodes).filter((n) => n.unlocked).length, 200);
  assert.equal(mapModel({ unlocked: 5000 }).flatMap((p) => p.nodes).filter((n) => n.unlocked).length, 200);
  assert.equal(mapModel({}).flatMap((p) => p.nodes).filter((n) => n.current).length, 0);
  const nightly = mapModel({ unlocked: 3, current: { mode: "nightly", level: 2, moves: [] } });
  assert.equal(nightly.flatMap((p) => p.nodes).filter((n) => n.current).length, 0);
  const none = mapModel(null);
  assert.equal(none.length, 20);
  assert.equal(none[0].nodes[0].unlocked, true);
  assert.equal(none[19].nodes[9].level, 200);
});

test("map model: cleared, skipped and frontier levels are told apart", () => {
  const save = fixture({
    unlocked: 5, stars: { 1: 3, 2: 1 }, skipped: { 3: true },
    current: { mode: "journey", level: 5, moves: [] },
  });
  const nodes = mapModel(save).flatMap((p) => p.nodes);
  assert.equal(nodes[0].cleared, true, "level 1 has stars");
  assert.equal(nodes[0].skipped, false);
  assert.equal(nodes[2].cleared, false);
  assert.equal(nodes[2].skipped, true, "level 3 was bought past");
  assert.equal(nodes[3].skipped, false);
  assert.equal(nodes[4].frontier, true, "level 5 is the level that blocks the journey");
  assert.equal(nodes[4].cleared, false);
  assert.equal(nodes[5].locked, true, "level 6 is not open yet");
  assert.equal(nodes.filter((n) => n.frontier).length, 1);
  assert.equal(nodes.filter((n) => n.cleared).length, 2);
  assert.equal(nodes.filter((n) => n.skipped).length, 1);
  assert.equal(nodes.filter((n) => n.unlocked).length, 5);
});

test("manifest, icons and service worker CORE cover the v2 runtime", () => {
  const manifestPath = path.join(ROOT, "manifest.webmanifest");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.name, "Lantern Tumble");
  assert.equal(manifest.short_name, "Lantern Tumble");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 4);
  assert.ok(manifest.icons.some((i) => i.src === "icon.svg" && /svg/.test(i.type)));
  for (const size of ["192x192", "512x512"]) {
    const icon = manifest.icons.find((i) => i.sizes === size);
    assert.ok(icon, "missing " + size + " icon");
    const file = path.join(ROOT, icon.src);
    assert.ok(fs.existsSync(file), "icon file missing: " + icon.src);
    const bytes = fs.readFileSync(file);
    assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], icon.src + " is not a PNG");
  }
  const maskable = manifest.icons.find((i) => (i.purpose || "").includes("maskable"));
  assert.ok(maskable && fs.existsSync(path.join(ROOT, maskable.src)));
  for (const f of ["icon.svg", "favicon-32.png", "apple-touch-icon.png", "panda.png"]) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), "missing asset " + f);
  }

  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.match(html, /<link[^>]+rel="manifest"[^>]+href="\.\/manifest\.webmanifest"/);
  assert.match(html, /href="\.\/icon\.svg"/);
  assert.match(html, /href="\.\/apple-touch-icon\.png"/);

  const swSrc = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const version = swSrc.match(/const VERSION\s*=\s*"([^"]+)"/);
  assert.ok(version, "sw.js must declare VERSION");
  assert.match(version[1], /^lantern-tumble-v2-\d+$/);
  const coreMatch = swSrc.match(/const CORE\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(coreMatch, "sw.js must declare CORE");
  const core = [...coreMatch[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  for (const entry of core) {
    if (entry === "./") continue;
    assert.ok(fs.existsSync(path.join(ROOT, entry)), "CORE entry missing on disk: " + entry);
  }
  // every runtime module under src/ must be precached
  const srcFiles = [];
  (function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith(".js")) srcFiles.push("./" + path.relative(ROOT, full).split(path.sep).join("/"));
    }
  })(path.join(ROOT, "src"));
  assert.ok(srcFiles.length >= 24, "expected v2 src modules, got " + srcFiles.length);
  for (const f of srcFiles) assert.ok(core.includes(f), "service worker CORE missing " + f);
  for (const f of ["./index.html", "./styles.css", "./manifest.webmanifest", "./vendor/phaser/phaser.esm.min.js", "./src/ui/screens.js", "./src/platform/pwa.js"]) {
    assert.ok(core.includes(f), "CORE missing " + f);
  }
  assert.match(swSrc, /SKIP_WAITING/);
  assert.match(swSrc, /skipWaiting\(\)/);
  assert.match(swSrc, /clients\.claim\(\)/);
  assert.match(swSrc, /addEventListener\("fetch"/);
});

test("PWA plumbing: install prompt, iOS hint, SW update detection and reload", async () => {
  function makeEl() { return { hidden: true }; }
  const els = { btnInstall: makeEl(), btnUpdate: makeEl(), iosHint: makeEl() };
  const docListeners = {};
  const doc = {
    readyState: "complete", hidden: false,
    getElementById(id) { return els[id] || null; },
    addEventListener(type, fn) { (docListeners[type] ||= []).push(fn); },
    dispatch(type) { (docListeners[type] || []).forEach((fn) => fn()); },
  };
  const winListeners = {};
  const win = {
    matchMedia() { return { matches: false }; },
    location: { reloads: 0, reload() { this.reloads++; } },
    addEventListener(type, fn) { (winListeners[type] ||= []).push(fn); },
    dispatch(type, e) { (winListeners[type] || []).forEach((fn) => fn(e)); },
  };
  const swListeners = {};
  const regListeners = {};
  let regInstalling = null;
  const reg = {
    waiting: null,
    get installing() { return regInstalling; },
    updates: 0,
    addEventListener(type, fn) { (regListeners[type] ||= []).push(fn); },
    emit(type) { (regListeners[type] || []).forEach((fn) => fn()); },
    update() { this.updates++; return Promise.resolve(); },
  };
  const sw = {
    controller: null,
    listeners: swListeners,
    registeredUrl: null,
    addEventListener(type, fn) { (swListeners[type] ||= []).push(fn); },
    emit(type) { (swListeners[type] || []).forEach((fn) => fn()); },
    register(url) { this.registeredUrl = url; return Promise.resolve(reg); },
  };
  const nav = { standalone: false, serviceWorker: sw };

  const pwa = initPwa({ window: win, document: doc, navigator: nav });
  assert.equal(els.iosHint.hidden, false);
  assert.equal(els.btnInstall.hidden, true);
  assert.equal(els.btnUpdate.hidden, true);
  assert.equal(pwa.installAvailable, false);
  assert.equal(pwa.updateShown, false);
  assert.equal(pwa.isInstalled(), false);
  assert.equal(sw.registeredUrl, "./sw.js");

  // beforeinstallprompt reveals the install button; installApp prompts and clears
  let prompted = 0;
  const event = {
    prevented: false,
    prompt() { prompted++; },
    userChoice: Promise.resolve({ outcome: "accepted" }),
    preventDefault() { this.prevented = true; },
  };
  win.dispatch("beforeinstallprompt", event);
  assert.equal(event.prevented, true);
  assert.equal(els.btnInstall.hidden, false);
  assert.equal(pwa.installAvailable, true);
  assert.equal(pwa.installApp(), true);
  assert.equal(prompted, 1);
  await Promise.resolve();
  assert.equal(pwa.installAvailable, false);
  assert.equal(pwa.installApp(), false);

  // registration promise resolves → reg is stored and update() is checked
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(reg.updates, 1);

  // the first worker claiming the page is not an update
  const worker1 = { posted: [], postMessage(m) { this.posted.push(m); } };
  sw.controller = worker1;
  sw.emit("controllerchange");
  assert.equal(pwa.updateShown, false);
  assert.equal(win.location.reloads, 0);

  // a new worker installing → installed with a controller → update button appears
  const worker2 = { state: "installing", listeners: {}, addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); } };
  regInstalling = worker2;
  reg.emit("updatefound");
  worker2.state = "installed";
  (worker2.listeners.statechange || []).forEach((fn) => fn());
  assert.equal(pwa.updateShown, true);
  assert.equal(els.btnUpdate.hidden, false);

  // updateApp asks the waiting worker to skip waiting; controllerchange reloads
  const waiting = { posted: [], postMessage(m) { this.posted.push(m); } };
  reg.waiting = waiting;
  assert.equal(pwa.updateApp(), true);
  assert.deepEqual(waiting.posted, [{ type: "SKIP_WAITING" }]);
  assert.equal(win.location.reloads, 0);
  sw.emit("controllerchange");
  assert.equal(win.location.reloads, 1);
  sw.emit("controllerchange");
  assert.equal(win.location.reloads, 1); // reload only once

  // show/hide helpers and visibility-driven update check
  pwa.hideUpdate();
  assert.equal(pwa.updateShown, false);
  pwa.showUpdate();
  assert.equal(pwa.updateShown, true);
  const before = reg.updates;
  doc.hidden = false;
  doc.dispatch("visibilitychange");
  assert.equal(reg.updates, before + 1);

  // installed / standalone → iOS hint stays hidden
  const els2 = { btnInstall: makeEl(), btnUpdate: makeEl(), iosHint: makeEl() };
  const doc2 = {
    readyState: "complete", hidden: false,
    getElementById(id) { return els2[id] || null; },
    addEventListener() {},
  };
  const win2 = {
    matchMedia(q) { return { matches: q.includes("standalone") }; },
    location: { reload() {} },
    addEventListener() {},
  };
  const pwa2 = initPwa({ window: win2, document: doc2, navigator: { standalone: true } });
  assert.equal(pwa2.isInstalled(), true);
  assert.equal(els2.iosHint.hidden, true);
  assert.equal(pwa2.controlled, false);
  assert.equal(pwa2.updateApp(), false);
});
