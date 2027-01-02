/* Lantern Tumble - difficulty playtest (v2 engine, pure Node).
 *
 * Port of the legacy playtest.js harness: runs the engine's own bots over
 * every level and reports how it plays:
 *   len     - length of the stored solution (moves a good level should take)
 *   greedy  - win rate of a careful player (sends a troupe matching a front
 *             lantern, tries another when the path is blocked)
 *   random  - win rate of a careless player (sends any movable troupe)
 *   taps    - average wasted taps (moves that bumped into something)
 *
 * Also verifies every stored solution replays to a win on the v2 engine.
 *
 * Usage:
 *   node test/playtest.mjs [fromLevel] [toLevel] [runs]
 */
import { findLevel, applyMove, movableIds, cloneState, mulberry32 } from "../src/engine/index.js";

const FROM = Number(process.argv[2] || 1);
const TO = Number(process.argv[3] || 200);
const RUNS = Number(process.argv[4] || 24);

function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function play(state, rng, mode) {
  let s = cloneState(state), guard = 0, blocked = 0;
  while (guard++ < 400) {
    if (s.status === "win") return { win: true, blocked };
    if (s.status === "stuck") return { win: false, blocked };
    const m = movableIds(s);
    if (!m.length) return { win: false, blocked };
    const fronts = s.rivers.filter((l) => l.length).map((l) => l[0].c);
    let pool = m;
    if (mode !== "any") {
      const pref = m.filter((id) => fronts.includes(s.troupes.find((t) => t.id === id).colour));
      if (pref.length) pool = pref;
    }
    let moved = false;
    for (const id of shuffle(rng, pool)) {
      const r = applyMove(s, id);
      if (r.result === "playing" || r.result === "win") { s = r.state; moved = true; break; }
      blocked++;
    }
    if (!moved) return { win: false, blocked };
  }
  return { win: false, blocked };
}

function rate(st, mode, n) {
  let w = 0, bl = 0;
  for (let i = 0; i < n; i++) {
    const rng = mulberry32((i * 104729 + 7) >>> 0);
    const r = play(st, rng, mode);
    if (r.win) w++;
    bl += r.blocked;
  }
  return { win: w / n, blocked: bl / n };
}

function solutionWins(g) {
  let s = cloneState(g.state);
  for (const id of g.solution) {
    const r = applyMove(s, id);
    if (r.result !== "playing" && r.result !== "win") return false;
    s = r.state;
  }
  return s.status === "win" && s.rivers.every((l) => l.length === 0) && s.troupes.length === 0;
}

const rows = [];
for (let lv = FROM; lv <= TO; lv++) {
  const g = findLevel(lv);
  if (!g) { rows.push({ lv, err: "no level" }); continue; }
  const st = g.state;
  const a = rate(st, "front", RUNS), b = rate(st, "any", RUNS);
  rows.push({
    lv,
    len: g.solution.length,
    troupes: st.troupes.length,
    colours: new Set(st.troupes.map((t) => t.colour)).size,
    rivers: st.rivers.length,
    sleepers: st.troupes.filter((t) => t.sleepy).length,
    greedy: a.win, random: b.win, taps: a.blocked,
    solvable: solutionWins(g),
  });
}

const pad = (s, n) => String(s).padStart(n);
const pc = (v) => (v * 100).toFixed(0) + "%";
console.log(["lv", "len", "trp", "col", "riv", "slp", "greedy", "random", "taps"].map((h, i) => pad(h, i ? 6 : 3)).join(" "));
for (const r of rows) {
  console.log([pad(r.lv, 3), pad(r.len, 6), pad(r.troupes, 6), pad(r.colours, 6), pad(r.rivers, 6),
    pad(r.sleepers, 6), pad(pc(r.greedy), 6), pad(pc(r.random), 6), pad(r.taps.toFixed(2), 6)].join(" "));
}

const bands = [[1, 10], [11, 30], [31, 50], [51, 70], [71, 100], [101, 140], [141, 200]];
console.log("\nband        len(med)  greedy(avg/min)  random(avg)  taps(avg)");
for (const [a, b] of bands) {
  const s = rows.filter((r) => r.lv >= a && r.lv <= b);
  if (!s.length) continue;
  const med = s.map((r) => r.len).sort((x, y) => x - y)[Math.floor(s.length / 2)];
  const avg = (k) => s.reduce((x, r) => x + r[k], 0) / s.length;
  console.log([String(a + "-" + b).padEnd(12), String(med).padStart(8),
    (pc(avg("greedy")) + " / " + pc(Math.min(...s.map((r) => r.greedy)))).padStart(17),
    pc(avg("random")).padStart(13), avg("taps").toFixed(2).padStart(10)].join(" "));
}

const bad = rows.filter((r) => r.err || !r.solvable || !(r.len > 0));
const solvable = rows.filter((r) => r.solvable).length;
console.log("\nsolvable " + solvable + "/" + rows.length + " levels (stored solutions replay to a win)");
if (bad.length) {
  console.error("FAIL: " + bad.length + " level(s) missing or unsolvable: " + bad.map((r) => r.lv).join(","));
  process.exit(1);
}
