// Frozen board fixture: the generator must keep producing exactly these
// boards and solutions. The fixture is the tripwire for the generator's RNG
// order - any accidental change (a new rng call, a re-ordered loop) breaks
// it.
//
// History: until v2.0 this file held the LEGACY game's boards, captured from
// the old index.html, which made it a true legacy-parity guard. The v2.1
// difficulty rebalance changed the boards on purpose
// (DIFFICULTY_200_PLAN.md §5), so the legacy guarantee ended there. The old
// fixture lives on in the git history; the fixture now pins the v2.1 boards.
//
// Regenerate deliberately with:  node test/make-fixture.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as engine from "../src/engine/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "boards.json"), "utf8"));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const MAX = engine.MAX_LEVEL;

/* Generation is deterministic but not cached inside the engine, so generate
   the boards once and share them across the tests below. */
let cache = null;
function allLevels() {
  if (cache) return cache;
  cache = [];
  for (let l = 1; l <= MAX; l++) cache.push({ level: l, gen: engine.findLevel(l) });
  return cache;
}

test("the frozen board fixture covers every journey level", () => {
  assert.equal(fixture.count, MAX);
  assert.equal(Object.keys(fixture.levels).length, MAX);
  for (let l = 1; l <= MAX; l++) {
    const row = fixture.levels[String(l)];
    assert.ok(row, "missing fixture level " + l);
    assert.match(row.stateSha256, /^[0-9a-f]{64}$/);
    assert.match(row.solutionSha256, /^[0-9a-f]{64}$/);
    assert.ok(row.solutionLength > 0);
  }
});

test("the engine reproduces every frozen board and solution byte-for-byte", () => {
  let stateSame = 0, solSame = 0, lenSame = 0;
  const diff = [];
  for (const { level: l, gen: g } of allLevels()) {
    const fx = fixture.levels[String(l)];
    const stateOk = sha(JSON.stringify(g.state)) === fx.stateSha256;
    const solOk = sha(JSON.stringify(g.solution)) === fx.solutionSha256;
    if (stateOk) stateSame++;
    if (solOk) solSame++;
    if (g.solution.length === fx.solutionLength) lenSame++;
    if (!stateOk || !solOk || g.solution.length !== fx.solutionLength) diff.push(l);
  }
  assert.deepEqual(diff, [], "levels differing from the frozen fixture: " + diff.join(","));
  assert.equal(stateSame, MAX);
  assert.equal(solSame, MAX);
  assert.equal(lenSame, MAX);
});

test("every frozen solution replays to a win on the engine", () => {
  const bad = [];
  for (const { level: l, gen: g } of allLevels()) {
    let st = engine.cloneState(g.state);
    for (const id of g.solution) {
      const r = engine.applyMove(st, id);
      if (r.result !== "playing" && r.result !== "win") { bad.push(l + ":move"); break; }
      st = r.state;
    }
    if (st.status !== "win" || st.troupes.length !== 0 ||
        st.rivers.some((line) => line.length) || st.mats.some((m) => m.troupeId != null)) {
      bad.push(l + ":state");
    }
  }
  assert.deepEqual(bad, []);
});

test("lantern totals match troupe mat capacities for every level", () => {
  const bad = [];
  for (const { level: l, gen } of allLevels()) {
    const state = gen.state;
    const cap = {};
    for (const t of state.troupes) cap[t.colour] = (cap[t.colour] || 0) + engine.CAP[t.size];
    const lan = {};
    for (const line of state.rivers) for (const x of line) lan[x.c] = (lan[x.c] || 0) + 1;
    const keys = Object.keys(cap);
    if (keys.length !== Object.keys(lan).length || keys.some((c) => cap[c] !== lan[c])) bad.push(l);
  }
  assert.deepEqual(bad, []);
});

test("the journey is harder than v2.0: fewer mats and a lower careful-bot target", () => {
  /* The difficulty contract, in one place (DIFFICULTY_200_PLAN.md §2/§3). */
  /* Levels that are not multiples of five, so the "easy level" bonus
     (+0.04 target, one fewer colour) does not skew the numbers. */
  assert.equal(engine.bandTarget(29), 0.73);
  assert.equal(engine.bandTarget(49), 0.70);
  assert.equal(engine.bandTarget(99), 0.66);
  assert.equal(engine.bandTarget(199), 0.62);
  assert.equal(engine.levelParams(2).mats, 3, "the hand-made opening keeps three mats");
  assert.equal(engine.levelParams(20).mats, 2, "every generated level runs on two mats");
  assert.equal(engine.levelParams(70).mats, 2);
  assert.equal(engine.levelParams(149).mats, 2);
  assert.equal(engine.levelParams(149).nColours, 10);
});
