// Bamboo / coin economy, star rating and level-clear helpers (HANDOFF.md §7a).
// Pure functions: the save object is passed in explicitly instead of read from
// a global, so the rules are unit-testable outside the browser.
export const BAMBOO_BLOCKS = [25, 21, 18, 15, 13, 11, 9, 8, 7, 6, 5, 4, 3, 3, 3, 3, 3, 3, 3, 3];
export const LUCKY_BAMBOO = 10, LUCKY_ODDS = 0.15, RESTART_COST = 25;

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
  for (let l = 11; l <= 100; l++) if (l - last >= 5 && luckyRoll(l) < LUCKY_ODDS) { LUCKY_SET.add(l); last = l; }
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
  if (mode === "journey") return (save.stars[level] || 0) > 0;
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
  return ((d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate() * 7) % 100) + 1;
}

/* Where the journey continues: the level the player was last on, or the
   next one they have unlocked. The journey is the only mode that owns
   SAVE.current, so nightly/endless runs can never steal this position. */
export function journeyContinueLevel(save) {
  const cur = save && save.current;
  const lv = cur && cur.mode === "journey" && cur.level
    ? cur.level
    : Math.max(1, (save && save.unlocked) || 1);
  return Math.max(1, Math.min(100, lv));
}

/* The endless run restarts near the player's best endless level, cycling
   through the 80 levels from 21 to 100. */
export function endlessStart(save) {
  return Math.min(100, 21 + (((save && save.endlessBest) || 0) % 80));
}
