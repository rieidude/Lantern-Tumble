// Bamboo / coin economy, star rating and level-clear helpers (HANDOFF.md §7a).
// Pure functions: the save object is passed in explicitly instead of read from
// a global, so the rules are unit-testable outside the browser.
import { MAX_LEVEL } from "./config.js";
/* One entry per block of five levels. The curve falls to the 3-bamboo
   floor at level 61 and stays there - levels 101-200 are the long tail. */
export const BAMBOO_BLOCKS = [
  25, 21, 18, 15, 13, 11, 9, 8, 7, 6, 5, 4, 3, 3, 3, 3, 3, 3, 3, 3,
  3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3,
];
export const LUCKY_BAMBOO = 10, LUCKY_ODDS = 0.15, RESTART_COST = 25;

/* Skipping a journey level is a purchase: 50 coins open the level after it
   (PROGRESS_GATE_PLAN.md §2 and §8).
   50 is the balance: a full 200-level playthrough earns 132 coins (144
   including the starting bamboo), so a skip is reachable from around level 30
   onwards, costs twice a restart (25) and stays a real sacrifice - at most two
   skips are ever affordable. A price of 100+ would be unreachable: no player
   can ever hold more than 144 coins. */
export const SKIP_COST = 50;

export function bambooBase(level) {
  const b = Math.floor((level - 1) / 5);
  return BAMBOO_BLOCKS[b >= 0 && b < BAMBOO_BLOCKS.length ? b : BAMBOO_BLOCKS.length - 1] || 3;
}

/* A cheap deterministic hash, so a level keeps the same luck every time it
   is played - restarting must not re-roll the bonus. */
export function luckyRoll(n) {
  let x = Math.imul(n, 2654435761) >>> 0;
  x ^= x >>> 15;
  x = Math.imul(x, 2246822507);
  x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

let LUCKY_SET = null;
export function luckyLevels() {
  if (LUCKY_SET) return LUCKY_SET;
  LUCKY_SET = new Set();
  let last = -99;
  for (let l = 11; l <= MAX_LEVEL; l++) if (l - last >= 5 && luckyRoll(l) < LUCKY_ODDS) { LUCKY_SET.add(l); last = l; }
  return LUCKY_SET;
}

export function isLucky(level) { return luckyLevels().has(level); }

export function bambooReward(level, repeat) {
  let total = bambooBase(level);
  if (!repeat && isLucky(level)) total += LUCKY_BAMBOO;
  if (repeat) total = Math.floor(total / 2);
  return total;
}

/* Has this level been cleared before? Journey keeps stars, the nightly
   level is cleared once a day, endless counts up to its best level. */
export function todayKey(d = new Date()) {
  return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();
}

export function levelDone(save, mode, level, now = new Date()) {
  if (mode === "journey") return ((save && save.stars && save.stars[level]) || 0) > 0;
  if (mode === "nightly") return save.lastNightly === todayKey(now);
  return level > 0 && level <= (save.endlessBest || 0);
}

/* Restarting costs coins only for a level not cleared yet, and only after a
   move has been made. run = { mode, level, moves }. */
export function restartCharge(save, run, now = new Date()) {
  if (levelDone(save, run.mode, run.level, now)) return 0;
  return run.moves > 0 ? RESTART_COST : 0;
}

export function starsFor(helpersUsed) {
  return helpersUsed === 0 ? 3 : (helpersUsed <= 2 ? 2 : 1);
}

/* Tonight's nightly level number, derived from the local calendar date. */
export function dailyNumber(d = new Date()) {
  return ((d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate() * 7) % MAX_LEVEL) + 1;
}

/* Where the journey continues: the level the player was last on, or the
   next one they have unlocked. The journey is the only mode that owns
   SAVE.current, so nightly/endless runs can never steal this position. */
export function journeyContinueLevel(save) {
  const cur = save && save.current;
  const lv = cur && cur.mode === "journey" && cur.level
    ? cur.level
    : Math.max(1, (save && save.unlocked) || 1);
  return Math.max(1, Math.min(MAX_LEVEL, lv));
}

/* The endless run restarts near the player's best endless level, cycling
   through the 180 levels from 21 to 200. */
export function endlessStart(save) {
  return Math.min(MAX_LEVEL, 21 + (((save && save.endlessBest) || 0) % 180));
}

/* ======================= the journey gate =======================

   SAVE.unlocked is the frontier: the highest journey level the player may
   open. It only moves forward when a level is cleared (main.js -> showWin) or
   skipped (skipLevel below), so a level above the frontier can never be
   reached - not from the map, not from the HUD arrows and not from a deep
   link. Everything below the frontier has been finished (cleared or skipped). */

export function journeyFrontier(save) {
  const n = Number(save && save.unlocked);
  if (!isFinite(n)) return 1;
  return Math.max(1, Math.min(MAX_LEVEL, Math.floor(n)));
}

/* Is this journey level open to the player? */
export function levelOpen(save, level) {
  const l = Math.floor(Number(level) || 0);
  return l >= 1 && l <= journeyFrontier(save);
}

/* Has this level been skipped (bought past) rather than played? */
export function isSkipped(save, level) {
  return !!(save && save.skipped && save.skipped[level]);
}

/* Why a level can or cannot be skipped right now. The frontier is the only
   level worth skipping - it is the one blocking the journey. */
export function skipStatus(save, level, now = new Date()) {
  const l = Math.floor(Number(level) || 0);
  if (l < 1 || l > MAX_LEVEL) return { ok: false, reason: "invalid" };
  if (l !== journeyFrontier(save)) return { ok: false, reason: "notFrontier" };
  if (isSkipped(save, l)) return { ok: false, reason: "skipped" };
  if (levelDone(save, "journey", l, now)) return { ok: false, reason: "cleared" };
  if (((save && save.coins) || 0) < SKIP_COST) return { ok: false, reason: "coins" };
  return { ok: true, reason: "ok", cost: SKIP_COST };
}

/* What a skip would cost right now, or 0 when it is not possible. */
export function skipCost(save, level, now = new Date()) {
  const st = skipStatus(save, level, now);
  return st.ok ? st.cost : 0;
}

/* Buy the skip: charge the coins, mark the level skipped and open the level
   after it. A skipped level is NOT a cleared level - no stars, no bamboo, and
   it can still be replayed later for the full reward. */
export function skipLevel(save, level, now = new Date()) {
  const st = skipStatus(save, level, now);
  if (!st.ok) return { ok: false, reason: st.reason, cost: SKIP_COST };
  save.coins = (save.coins || 0) - SKIP_COST;
  if (!save.skipped || typeof save.skipped !== "object") save.skipped = {};
  save.skipped[level] = true;
  const next = Math.min(MAX_LEVEL, level + 1);
  save.unlocked = Math.max(journeyFrontier(save), next);
  save.current = { mode: "journey", level: next, moves: [] };
  return { ok: true, cost: SKIP_COST, level, next };
}
