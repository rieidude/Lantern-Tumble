// Module worker: level generation and hints off the main thread.
// Mirrors the legacy worker protocol (workerSrc in index.html) but imports the
// same ES modules as the main thread - no Function.toString() mirroring.
import { findLevel } from "./generator.js";
import { solve } from "./solver.js";

self.onmessage = e => {
  const d = e.data;
  try {
    if (d.cmd === "gen") {
      const t = Date.now();
      postMessage({ id: d.id, ok: true, gen: findLevel(d.level, d.sub), ms: Date.now() - t });
    } else if (d.cmd === "hint") {
      const t = Date.now();
      const sol = solve(d.state, 40000, Date.now() + 400);
      postMessage({ id: d.id, ok: true, hint: sol ? sol[0] : null, proven: sol === null && Date.now() - t <= 400, ms: Date.now() - t });
    }
  } catch (err) {
    postMessage({ id: d.id, ok: false, error: String(err) });
  }
};
