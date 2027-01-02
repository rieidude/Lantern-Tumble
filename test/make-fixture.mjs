// Regenerates the frozen board fixture (test/fixtures/boards.json).
//
// Run it ONLY when the generator is deliberately changed - the fixture is the
// tripwire that catches any accidental change to the generator's RNG order.
// Regenerating it is a versioned decision, not a routine step:
//
//   node test/make-fixture.mjs
//
// History: the fixture used to hold the legacy game's boards (captured from
// the old index.html), which made it a true legacy-parity guard. The v2.1
// difficulty rebalance changed the boards on purpose, so the guarantee ended
// there and the fixture now pins the v2.1 boards instead
// (DIFFICULTY_200_PLAN.md §5).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { findLevel, MAX_LEVEL } from "../src/engine/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

const levels = {};
for (let l = 1; l <= MAX_LEVEL; l++) {
  const gen = findLevel(l);
  if (!gen) {
    console.error("no level generated for " + l);
    process.exit(1);
  }
  levels[String(l)] = {
    stateSha256: sha(JSON.stringify(gen.state)),
    solutionSha256: sha(JSON.stringify(gen.solution)),
    solutionLength: gen.solution.length,
  };
  if (l % 25 === 0) console.log("  " + l + "/" + MAX_LEVEL);
}

const out = {
  source: "v2.1 findLevel() + solution, SHA-256 of JSON (DIFFICULTY_200_PLAN.md §5)",
  count: MAX_LEVEL,
  levels,
};
const file = path.join(__dirname, "fixtures", "boards.json");
fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
console.log("wrote " + MAX_LEVEL + " levels to " + path.relative(process.cwd(), file));
