// Save data: defaults, validation and the two-store persistence strategy
// (HANDOFF.md §7). createSaveStore(env) keeps its own in-memory copy so storage
// failures still survive a reload and tests can inject fake storage.
import { MAX_LEVEL } from "../engine/config.js";

export const SAVE_KEY = "lanternTumble.save.v1";
export const SAVE_MIRROR = "lanternTumble.save.v1.mirror";

export function defaultSave() {
  return {
    version: 1, unlocked: 1, stars: {}, bamboo: 120, coins: 0,
    helpers: { spare: 3, whistle: 3, hint: 3 },
    ownedShapes: ["round"], ownedPatterns: ["plain"], ownedPandas: ["classic"],
    shape: "round", pattern: "plain", panda: "classic",
    settings: { music: true, sound: true, vibrate: true, confirm: false, largeSym: false, reduced: false, customPanda: false },
    streak: 0, lastNightly: "", seenTips: {},
    current: { mode: "journey", level: 1, moves: [] },
    skipped: {}, endlessBest: 0, savedAt: 0,
  };
}

export function num(v, def, min, max) {
  const n = Number(v);
  if (!isFinite(n)) return def;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

/* A save can be old, hand-edited or damaged, so every field is validated and
   clamped on the way in (HANDOFF.md §7, §13 test 10). */
export function sanitizeSave(s) {
  const d = defaultSave();
  if (!s || typeof s !== "object") return d;
  d.unlocked = num(s.unlocked, d.unlocked, 1, MAX_LEVEL);
  d.bamboo = num(s.bamboo, d.bamboo, 0, 1e9);
  d.coins = num(s.coins, d.coins, 0, 1e9);
  d.stars = {};
  if (s.stars && typeof s.stars === "object") for (const k in s.stars) d.stars[k] = num(s.stars[k], 0, 0, 3);
  d.helpers = {
    spare: num(s.helpers && s.helpers.spare, d.helpers.spare, 0, 999),
    whistle: num(s.helpers && s.helpers.whistle, d.helpers.whistle, 0, 999),
    hint: num(s.helpers && s.helpers.hint, d.helpers.hint, 0, 999),
  };
  const arr = (v, def) => Array.isArray(v) ? v.filter(x => typeof x === "string") : def;
  d.ownedShapes = arr(s.ownedShapes, d.ownedShapes);
  d.ownedPatterns = arr(s.ownedPatterns, d.ownedPatterns);
  d.ownedPandas = arr(s.ownedPandas, d.ownedPandas);
  /* An item you have selected must be one you actually own. */
  const pick = (v, owned, def) => owned.includes(v) ? v : def;
  d.shape = pick(s.shape, d.ownedShapes, "round");
  d.pattern = pick(s.pattern, d.ownedPatterns, "plain");
  d.panda = pick(s.panda, d.ownedPandas, "classic");
  const set = (s.settings && typeof s.settings === "object") ? s.settings : {};
  for (const k in d.settings) d.settings[k] = typeof set[k] === "boolean" ? set[k] : d.settings[k];
  d.streak = num(s.streak, d.streak, 0, 1e6);
  d.lastNightly = typeof s.lastNightly === "string" ? s.lastNightly : "";
  d.seenTips = {};
  if (s.seenTips && typeof s.seenTips === "object") for (const k in s.seenTips) if (s.seenTips[k]) d.seenTips[k] = true;
  const cur = s.current && typeof s.current === "object" ? s.current : {};
  d.current = {
    mode: (cur.mode === "nightly" || cur.mode === "endless") ? cur.mode : "journey",
    level: num(cur.level, 1, 1, 1000),
    moves: Array.isArray(cur.moves) ? cur.moves.filter(x => typeof x === "number") : [],
  };
  /* Levels the player bought past with coins (PROGRESS_GATE_PLAN.md §2). */
  d.skipped = {};
  if (s.skipped && typeof s.skipped === "object") {
    for (const k in s.skipped) {
      const lvl = Number(k);
      if (s.skipped[k] && isFinite(lvl) && lvl >= 1 && lvl <= MAX_LEVEL) d.skipped[Math.floor(lvl)] = true;
    }
  }
  d.endlessBest = num(s.endlessBest, d.endlessBest, 0, 1e6);
  d.savedAt = num(s.savedAt, d.savedAt, 0, 1e15);
  return d;
}

function storageOf(env, name) {
  try { return env && env[name] ? env[name] : null; } catch (e) { return null; }
}
function readRaw(storage, key) {
  try { return storage ? storage.getItem(key) : null; } catch (e) { return null; }
}
function writeRaw(storage, key, value) {
  try { if (storage) { storage.setItem(key, value); return true; } } catch (e) {}
  return false;
}

/* Read both stores and keep whichever is newer, so a stale localStorage value
   can never undo a purchase the session mirror already recorded - and if
   localStorage is blocked the in-memory copy still restores the balance. */
export function createSaveStore(env = globalThis) {
  let memSave = null;

  function load() {
    let best = null;
    const consider = raw => {
      if (!raw) return;
      try {
        const s = JSON.parse(raw);
        if (!s || typeof s !== "object") return;
        const d = sanitizeSave(s);
        if (!best || d.savedAt > best.savedAt) best = d;
      } catch (e) {}
    };
    consider(readRaw(storageOf(env, "localStorage"), SAVE_KEY));
    consider(readRaw(storageOf(env, "sessionStorage"), SAVE_MIRROR));
    consider(memSave);
    return best || defaultSave();
  }

  function save(saveObj) {
    saveObj.savedAt = Date.now();
    const json = JSON.stringify(saveObj);
    memSave = json;
    writeRaw(storageOf(env, "localStorage"), SAVE_KEY, json);
    /* Always keep the mirror in step, so the balance survives a reload even
       if localStorage is unavailable when the purchase happens. */
    writeRaw(storageOf(env, "sessionStorage"), SAVE_MIRROR, json);
    return saveObj;
  }

  function clear() {
    memSave = null;
    try { const s = storageOf(env, "localStorage"); if (s) s.removeItem(SAVE_KEY); } catch (e) {}
    try { const s = storageOf(env, "sessionStorage"); if (s) s.removeItem(SAVE_MIRROR); } catch (e) {}
  }

  return { load, save, clear };
}
