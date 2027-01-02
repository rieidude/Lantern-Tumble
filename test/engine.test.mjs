// Unit tests for the extracted pure engine (no browser needed).
// Ports the built-in self-tests from the legacy index.html (HANDOFF.md §12,
// tests 1-13) to node:test, plus checks for the new save store and economy API.
import test from "node:test";
import assert from "node:assert/strict";
import {
  CAP,
  applyMove, cloneState, computeStatus, blockedReason, addSpareMat, placeOnMat,
  findLevel, replayMoves, genLevel, startWorker,
  BAMBOO_BLOCKS, LUCKY_BAMBOO, bambooBase, luckyLevels, bambooReward, MAX_LEVEL,
  levelDone, restartCharge, starsFor, todayKey,
} from "../src/engine/index.js";
import { SAVE_KEY, SAVE_MIRROR, defaultSave, sanitizeSave, createSaveStore } from "../src/state/save.js";

let levelCache = null;
/* A sample of the journey, not all 200 boards: the frozen fixture test
   (test/fixture.test.mjs) covers every level, and generating them all twice
   would make the suite crawl. */
const SAMPLE = (() => {
  const out = [];
  for (let l = 1; l <= 20; l++) out.push(l);
  for (let l = 30; l <= 200; l += 10) out.push(l);
  return out;
})();
function allLevels() {
  if (!levelCache) {
    levelCache = SAMPLE.map((level) => ({ level, gen: findLevel(level) }));
  }
  return levelCache;
}

function fakeStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    _dump: () => m,
  };
}

test("1. Journey levels generate and their solutions win", () => {
  const t0 = Date.now();
  const levels = allLevels();
  for (const { level, gen } of levels) {
    assert.ok(gen, "level " + level + " generated");
    assert.ok(replayMoves(cloneState(gen.state), gen.solution), "level " + level + " solution wins");
  }
  console.log("    generated + verified " + levels.length + " sampled levels in " + (Date.now() - t0) + " ms");
});

test("2. Generation is deterministic (same level -> identical state)", () => {
  for (const { level, gen } of allLevels()) {
    const again = findLevel(level);
    assert.equal(JSON.stringify(again.state), JSON.stringify(gen.state), "level " + level);
  }
});

test("3. Lantern counts match troupe capacities", () => {
  for (const { gen: g } of allLevels()) {
    const cap = {};
    for (const tr of g.state.troupes) cap[tr.colour] = (cap[tr.colour] || 0) + CAP[tr.size];
    const lan = {};
    for (const line of g.state.rivers) for (const l of line) lan[l.c] = (lan[l.c] || 0) + 1;
    for (const c in cap) assert.equal(cap[c], lan[c], "colour " + c);
  }
});

test("4. Blocked / no-mat taps leave state unchanged", () => {
  // Blocked: a rock directly in front of the troupe.
  const blocked = {
    cols: 3, rows: 1, rocks: [[1, 0]], gates: [],
    troupes: [{ id: 1, colour: "red", size: 1, head: [0, 0], dir: 0, sleepy: false }],
    mats: [{ troupeId: null, colour: null, size: 0, carried: 0 }],
    rivers: [[{ c: "red", misty: false }, { c: "red", misty: false }]],
    moved: 0, status: "playing",
  };
  const snap = JSON.stringify(blocked);
  const rb = applyMove(blocked, 1);
  assert.equal(rb.result, "blocked");
  assert.deepEqual(rb.events.map(e => e.type), ["bump"]);
  assert.equal(JSON.stringify(blocked), snap, "input state untouched");
  assert.equal(JSON.stringify(rb.state), snap, "returned state unchanged");

  // No free mat: a clear path but every mat is busy.
  const full = {
    cols: 2, rows: 1, rocks: [], gates: [],
    troupes: [{ id: 1, colour: "red", size: 1, head: [0, 0], dir: 0, sleepy: false }],
    mats: [{ troupeId: 9, colour: "blue", size: 1, carried: 0 }],
    rivers: [[{ c: "red", misty: false }, { c: "red", misty: false }]],
    moved: 0, status: "playing",
  };
  const fs = JSON.stringify(full);
  const rm = applyMove(full, 1);
  assert.equal(rm.result, "noMat");
  assert.equal(JSON.stringify(full), fs);
  assert.equal(JSON.stringify(rm.state), fs);
});

test("5. applyMove is pure and changes state on a legal move", () => {
  const g = findLevel(1);
  const s = cloneState(g.state);
  const snap = JSON.stringify(s);
  const r1 = applyMove(s, g.solution[0]);
  assert.equal(JSON.stringify(s), snap, "input not mutated");
  assert.ok(r1.result === "playing" || r1.result === "win");
  assert.notEqual(JSON.stringify(r1.state), snap);
  assert.ok(JSON.stringify(s) !== JSON.stringify(r1.state));
});

test("6. Stuck only when mats are full and nothing matches", () => {
  const base = { cols: 2, rows: 2, rocks: [], gates: [], troupes: [] };
  const fullMats = [{ troupeId: 1, colour: "red", size: 1, carried: 0 }];
  const freeMats = [{ troupeId: null, colour: null, size: 0, carried: 0 }];
  const blueRiver = [[{ c: "blue", misty: false }]];
  const redRiver = [[{ c: "red", misty: false }]];
  assert.equal(computeStatus({ ...base, mats: fullMats, rivers: blueRiver }), "stuck");
  assert.equal(computeStatus({ ...base, mats: fullMats, rivers: redRiver }), "playing");
  assert.equal(computeStatus({ ...base, mats: freeMats, rivers: blueRiver }), "playing");
});

test("7. Removal only opens paths", () => {
  const g = findLevel(1);
  let mono = true;
  let s = cloneState(g.state);
  for (const id of g.solution) {
    const beforeOk = new Set(s.troupes.filter(t => !t.sleepy && !blockedReason(s, t)).map(t => t.id));
    const r = applyMove(s, id);
    if (r.result === "blocked" || r.result === "noMat" || r.result === "sleepy" || r.result === "invalid") { mono = false; break; }
    for (const mid of beforeOk) {
      if (mid !== id && r.state.troupes.some(t => t.id === mid && !t.sleepy && blockedReason(r.state, t))) { mono = false; break; }
    }
    s = r.state;
  }
  assert.ok(mono);
});

test("8. Corrupt save recovers, newest store wins, blocked storage uses memory", () => {
  const env = { localStorage: fakeStorage(), sessionStorage: fakeStorage() };
  const store = createSaveStore(env);

  env.localStorage.setItem(SAVE_KEY, "{corrupt");
  const recovered = store.load();
  assert.equal(typeof recovered.coins, "number");
  assert.ok(recovered.coins >= 0);
  assert.ok(Array.isArray(recovered.ownedShapes));

  // Mirror is newer than localStorage -> mirror wins.
  const older = defaultSave(); older.coins = 5; older.savedAt = 1000;
  const newer = defaultSave(); newer.coins = 42; newer.savedAt = 2000;
  env.localStorage.setItem(SAVE_KEY, JSON.stringify(older));
  env.sessionStorage.setItem(SAVE_MIRROR, JSON.stringify(newer));
  assert.equal(createSaveStore(env).load().coins, 42);

  // Storage getters throw (private mode): the in-memory copy still restores.
  const blockedEnv = {};
  Object.defineProperty(blockedEnv, "localStorage", { get() { throw new Error("blocked"); } });
  Object.defineProperty(blockedEnv, "sessionStorage", { get() { throw new Error("blocked"); } });
  const blockedStore = createSaveStore(blockedEnv);
  const p = defaultSave(); p.coins = 91;
  blockedStore.save(p);
  assert.equal(blockedStore.load().coins, 91);
});

test("9. Coins and purchases survive a save/load round trip", () => {
  const env = { localStorage: fakeStorage(), sessionStorage: fakeStorage() };
  const store = createSaveStore(env);
  const probe = defaultSave();
  probe.coins = 77;
  probe.ownedShapes = ["round", "petal"];
  probe.shape = "petal";
  probe.bamboo = 130;
  store.save(probe);
  // A fresh store = a new page load: memory copy gone, stores keep the data.
  const back = createSaveStore(env).load();
  assert.equal(back.coins, 77);
  assert.equal(back.bamboo, 130);
  assert.ok(back.ownedShapes.includes("petal"));
  assert.equal(back.shape, "petal");
});

test("10. A malformed save is repaired on load", () => {
  assert.equal(sanitizeSave({ version: 1, coins: "80", bamboo: -5, ownedShapes: "nope" }).coins, 80);
  const fixed = sanitizeSave({ version: 1, coins: "80", bamboo: -5, ownedShapes: "nope" });
  assert.equal(fixed.coins, 80);
  assert.equal(fixed.bamboo, 0);
  assert.ok(Array.isArray(fixed.ownedShapes));
  assert.equal(fixed.shape, "round");
  // An item that is not owned cannot stay selected.
  const sneaky = sanitizeSave({ ownedShapes: ["round"], shape: "star" });
  assert.equal(sneaky.shape, "round");
  const env = { localStorage: fakeStorage(), sessionStorage: fakeStorage() };
  env.localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 1, coins: "80", bamboo: -5, ownedShapes: "nope" }));
  const loaded = createSaveStore(env).load();
  assert.equal(loaded.coins, 80);
  assert.equal(loaded.bamboo, 0);
});

test("11. A spare mat unsticks a board with no free mat", () => {
  const st = {
    cols: 2, rows: 2, rocks: [], gates: [], troupes: [],
    mats: [{ troupeId: 1, colour: "red", size: 1, carried: 0 }],
    rivers: [[{ c: "blue", misty: false }]],
  };
  st.status = computeStatus(st);
  const before = st.status;
  addSpareMat(st);
  const ev = [];
  const mi = placeOnMat(st, { id: 2, colour: "red", size: 1 }, ev);
  assert.equal(before, "stuck");
  assert.equal(st.status, "playing");
  assert.equal(st.mats.length, 2);
  assert.equal(mi, 1);
  assert.equal(st.mats[1].troupeId, 2);
});

test("12. The bamboo reward falls every five levels; lucky levels stay 5 apart", () => {
  assert.equal(bambooBase(1), bambooBase(5));
  let curveOk = true;
  for (let b = 1; b < BAMBOO_BLOCKS.length; b++) {
    if (BAMBOO_BLOCKS[b] > BAMBOO_BLOCKS[b - 1]) curveOk = false;
    if (BAMBOO_BLOCKS[b - 1] > 3 && BAMBOO_BLOCKS[b] >= BAMBOO_BLOCKS[b - 1]) curveOk = false;
  }
  assert.ok(curveOk, "curve is monotonic and bottoms out at 3");
  const luck = [...luckyLevels()];
  for (let i = 1; i < luck.length; i++) assert.ok(luck[i] - luck[i - 1] >= 5, "lucky spacing");
  /* Lucky levels are rolled from level 11 to MAX_LEVEL at LUCKY_ODDS, never
     two within five of each other. */
  assert.ok(luck.length > 0 && luck.length <= Math.ceil((MAX_LEVEL - 10) * 0.25),
    "lucky count is sane (" + luck.length + " of " + (MAX_LEVEL - 10) + " levels)");
  assert.ok(luck.every(l => l > 10));
});

test("13. A cleared level pays half and a lucky level pays extra", () => {
  const luck = [...luckyLevels()];
  const plain = bambooReward(20, false), repeat = bambooReward(20, true);
  assert.equal(repeat, Math.floor(plain / 2));
  assert.ok(plain >= bambooBase(20));
  const luckyOne = luck[0];
  assert.ok(bambooReward(luckyOne, false) >= bambooBase(luckyOne) + LUCKY_BAMBOO);
  assert.equal(bambooReward(luckyOne, true), Math.floor(bambooBase(luckyOne) / 2));
});

test("14. Stars, levelDone and restart charge", () => {
  assert.equal(starsFor(0), 3);
  assert.equal(starsFor(1), 2);
  assert.equal(starsFor(2), 2);
  assert.equal(starsFor(3), 1);

  const now = new Date(2026, 11, 31);
  const save = defaultSave();
  save.stars = { 5: 2 };
  save.lastNightly = todayKey(now);
  save.endlessBest = 30;

  assert.equal(levelDone(save, "journey", 5, now), true);
  assert.equal(levelDone(save, "journey", 6, now), false);
  assert.equal(levelDone(save, "nightly", 1, now), true);
  assert.equal(levelDone(save, "nightly", 1, new Date(2027, 0, 1)), false);
  assert.equal(levelDone(save, "endless", 30, now), true);
  assert.equal(levelDone(save, "endless", 31, now), false);

  assert.equal(restartCharge(save, { mode: "journey", level: 5, moves: 3 }, now), 0);
  assert.equal(restartCharge(save, { mode: "journey", level: 6, moves: 3 }, now), 25);
  assert.equal(restartCharge(save, { mode: "journey", level: 6, moves: 0 }, now), 0);
  assert.equal(restartCharge(save, { mode: "nightly", level: 1, moves: 2 }, now), 0);
  assert.equal(restartCharge(save, { mode: "nightly", level: 1, moves: 2 }, new Date(2027, 0, 1)), 25);
});

test("15. genLevel falls back to main-thread generation without a Worker", async () => {
  assert.equal(startWorker(), false);
  const g = await genLevel(1, 0);
  assert.ok(g && g.state.cols === 5 && g.solution.length > 0);
});
