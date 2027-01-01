// Parity guard: v2 generates byte-identical boards and solutions to the legacy
// game for all 100 journey levels. The frozen fixture stores SHA-256 hashes of
// the legacy findLevel().state and .solution JSON (captured from the legacy
// index.html before cutover), so this keeps guarding save compatibility after
// the legacy file is gone.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as engine from "../src/engine/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "legacy-levels.json"), "utf8"));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

/* Generation is deterministic but not cached inside the engine, so generate
   the 100 boards once and share them across the tests below. */
let cache = null;
function allLevels() {
  if (cache) return cache;
  cache = [];
  for (let l = 1; l <= 100; l++) cache.push({ level: l, gen: engine.findLevel(l) });
  return cache;
}

test("legacy parity fixture covers all 100 journey levels", () => {
  assert.equal(fixture.count, 100);
  assert.equal(Object.keys(fixture.levels).length, 100);
  for (let l = 1; l <= 100; l++) {
    const row = fixture.levels[String(l)];
    assert.ok(row, "missing fixture level " + l);
    assert.match(row.stateSha256, /^[0-9a-f]{64}$/);
    assert.match(row.solutionSha256, /^[0-9a-f]{64}$/);
    assert.ok(row.solutionLength > 0);
  }
});

test("v2 engine reproduces every legacy board and solution byte-for-byte", () => {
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
  assert.deepEqual(diff, [], "levels differing from the legacy fixture: " + diff.join(","));
  assert.equal(stateSame, 100);
  assert.equal(solSame, 100);
  assert.equal(lenSame, 100);
});

test("every legacy solution replays to a win on the v2 engine", () => {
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

test("lantern totals match troupe mat capacities for all 100 levels", () => {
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
