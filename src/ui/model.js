// Pure view-model helpers for the DOM screens (title/map/shop/settings),
// kept free of DOM and Phaser so they can be unit-tested in Node.
import { PLACES, SHAPES, PATTERNS, PANDAS, MAX_LEVEL } from "../engine/index.js";

export const BAMBOO_PER_COIN = 10;

/* Helper shop entries: price in coins and fixed sub-line generators. */
export const HELPER_SHOP = [
  { id: "spare", name: "Spare mat ×1", cost: 8, line: "Opens one more mat" },
  { id: "whistle", name: "Whistle ×1", cost: 10, line: "Wakes every sleepy troupe" },
  { id: "hint", name: "Hint ×1", cost: 8, line: "Shows the next troupe to send" },
];

export function exchangeState(save) {
  const bamboo = Math.max(0, Number(save && save.bamboo) || 0);
  const coins = Math.max(0, Number(save && save.coins) || 0);
  const maxCoins = Math.floor(bamboo / BAMBOO_PER_COIN);
  return {
    rate: BAMBOO_PER_COIN,
    bamboo,
    coins,
    maxCoins,
    can1: bamboo >= BAMBOO_PER_COIN,
    can10: bamboo >= 10 * BAMBOO_PER_COIN,
    canAll: maxCoins >= 1,
    note: "10 bamboo = 1 coin. Levels pay bamboo; the shop takes coins.",
  };
}

export function exchangeCoins(save, n) {
  n = Math.floor(Number(n) || 0);
  if (!save || n < 1 || (save.bamboo || 0) < n * BAMBOO_PER_COIN) {
    return { ok: false, reason: "bamboo" };
  }
  save.bamboo -= n * BAMBOO_PER_COIN;
  save.coins = (save.coins || 0) + n;
  return { ok: true, coins: n };
}

export function exchangeAll(save) {
  const max = Math.floor((save && save.bamboo || 0) / BAMBOO_PER_COIN);
  return exchangeCoins(save, max);
}

function statusOf(owned, active, cost) {
  if (active) return { action: "active", disabled: true, active: true };
  if (owned) return { action: "equip", disabled: false, active: false };
  return { action: "buy", disabled: false, active: false, cost };
}

/* Normalise the starter items the shop always assumes are owned. */
export function ensureBaselineOwned(save) {
  if (!save) return;
  if (!Array.isArray(save.ownedShapes)) save.ownedShapes = ["round"];
  if (!Array.isArray(save.ownedPatterns)) save.ownedPatterns = ["plain"];
  if (!Array.isArray(save.ownedPandas)) save.ownedPandas = ["classic"];
  if (!save.ownedShapes.includes("round")) save.ownedShapes.push("round");
  if (!save.ownedPatterns.includes("plain")) save.ownedPatterns.push("plain");
  if (!save.ownedPandas.includes("classic")) save.ownedPandas.push("classic");
}

/* The complete shop catalogue for a save: four groups of entries.
   Each entry carries its name, coin cost, sub-line, button state and the
   preview descriptor the DOM canvas renderer uses. */
export function catalogue(save) {
  ensureBaselineOwned(save);
  const helpers = save.helpers || {};
  const helperItems = HELPER_SHOP.map((h) => ({
    group: "helpers", id: h.id, name: h.name, cost: h.cost,
    preview: { kind: "helper", id: h.id },
    sub: h.line + " · you have " + (helpers[h.id] != null ? helpers[h.id] : 0),
    status: statusOf(false, false, h.cost),
  }));

  const pandaItems = PANDAS.map((p) => {
    const owned = save.ownedPandas.includes(p.id);
    const active = save.panda === p.id;
    return {
      group: "pandas", id: p.id, name: p.name, cost: p.cost,
      preview: { kind: "panda", id: p.id },
      sub: active ? "In use now" : (owned ? "Owned" : "Not owned yet"),
      status: statusOf(owned, active, p.cost),
    };
  });

  const shapeItems = SHAPES.map((s) => {
    const owned = save.ownedShapes.includes(s.id);
    const active = save.shape === s.id;
    return {
      group: "shapes", id: s.id, name: s.name, cost: s.cost,
      preview: { kind: "shape", id: s.id },
      sub: active ? "In use now" : (owned ? "Owned" : "Not owned yet"),
      status: statusOf(owned, active, s.cost),
    };
  });

  const patternItems = PATTERNS.map((p) => {
    const owned = save.ownedPatterns.includes(p.id);
    const active = save.pattern === p.id;
    return {
      group: "patterns", id: p.id, name: p.name, cost: p.cost,
      preview: { kind: "pattern", id: p.id },
      sub: active ? "In use now" : (owned ? "Owned" : "Not owned yet"),
      status: statusOf(owned, active, p.cost),
    };
  });

  return { helpers: helperItems, pandas: pandaItems, shapes: shapeItems, patterns: patternItems };
}

/* Buy an item: spends coins (never bamboo), owns it and equips it for
   cosmetics. Helpers simply increment their inventory count. */
export function buyItem(save, item) {
  if (!save || !item) return { ok: false, reason: "invalid" };
  const cost = Number(item.cost) || 0;
  if ((save.coins || 0) < cost) return { ok: false, reason: "coins" };
  save.coins = (save.coins || 0) - cost;
  if (item.group === "helpers") {
    if (!save.helpers) save.helpers = { spare: 0, whistle: 0, hint: 0 };
    save.helpers[item.id] = (save.helpers[item.id] || 0) + 1;
  } else if (item.group === "pandas") {
    if (!save.ownedPandas.includes(item.id)) save.ownedPandas.push(item.id);
    save.panda = item.id;
  } else if (item.group === "shapes") {
    if (!save.ownedShapes.includes(item.id)) save.ownedShapes.push(item.id);
    save.shape = item.id;
  } else if (item.group === "patterns") {
    if (!save.ownedPatterns.includes(item.id)) save.ownedPatterns.push(item.id);
    save.pattern = item.id;
  } else {
    save.coins += cost;
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, cost };
}

/* Equip an already-owned cosmetic for free. */
export function equipItem(save, item) {
  if (!save || !item) return { ok: false, reason: "invalid" };
  if (item.group === "pandas" && save.ownedPandas.includes(item.id)) { save.panda = item.id; return { ok: true }; }
  if (item.group === "shapes" && save.ownedShapes.includes(item.id)) { save.shape = item.id; return { ok: true }; }
  if (item.group === "patterns" && save.ownedPatterns.includes(item.id)) { save.pattern = item.id; return { ok: true }; }
  return { ok: false, reason: "notOwned" };
}

/* Journey map: ten places of ten levels, with unlock/current/stars state.
   "done" means open to play (level <= the frontier); "cleared" means the
   player actually finished it, "skipped" means they bought past it and
   "frontier" marks the one level that blocks the journey right now
   (PROGRESS_GATE_PLAN.md §2). */
export function mapModel(save) {
  const unlocked = Math.max(1, Math.min(MAX_LEVEL, Number(save && save.unlocked) || 1));
  const cur = save && save.current && save.current.mode === "journey" ? save.current.level : null;
  const stars = (save && save.stars) || {};
  const skipped = (save && save.skipped) || {};
  return PLACES.map((place, pi) => ({
    place,
    index: pi,
    nodes: Array.from({ length: 10 }, (_, i) => {
      const level = pi * 10 + i + 1;
      const open = level <= unlocked;
      const cleared = Number(stars[level]) > 0;
      const wasSkipped = !!skipped[level];
      return {
        level,
        unlocked: open,
        open,
        done: open,
        cleared,
        skipped: wasSkipped,
        frontier: open && level === unlocked && !cleared && !wasSkipped,
        locked: !open,
        current: cur === level,
        stars: Number(stars[level]) || 0,
      };
    }),
  }));
}
