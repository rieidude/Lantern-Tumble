// Main-thread client for the generation/hint worker, with a main-thread
// fallback if workers are unavailable (same contract as the legacy genLevel /
// askHint helpers).
import { findLevel } from "./generator.js";
import { solve } from "./solver.js";

let worker = null;
let reqId = 0;
const pending = {};

export function startWorker() {
  if (worker || typeof Worker === "undefined") return false;
  try {
    worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    worker.onmessage = e => {
      const p = pending[e.data.id];
      if (p) { delete pending[e.data.id]; p(e.data); }
    };
    worker.onerror = e => {
      console.warn("Lantern Tumble worker failed, using main thread", e && e.message);
      worker = null;
    };
    return true;
  } catch (e) {
    worker = null;
    return false;
  }
}

export function stopWorker() {
  if (worker) worker.terminate();
  worker = null;
  for (const id in pending) delete pending[id];
}

export function workerCall(msg) {
  return new Promise(res => {
    if (!worker) { res({ ok: false }); return; }
    const id = ++reqId;
    pending[id] = res;
    worker.postMessage(Object.assign({ id }, msg));
  });
}

export async function genLevel(level, sub) {
  const r = await workerCall({ cmd: "gen", level, sub });
  if (r && r.ok && r.gen) return r.gen;
  try { return findLevel(level, sub || 0); } catch (e) { return null; }
}

export async function askHint(state) {
  const r = await workerCall({ cmd: "hint", state });
  if (r && r.ok) return r;
  try {
    const sol = solve(state, 40000, Date.now() + 700);
    return { ok: true, hint: sol ? sol[0] : null };
  } catch (e) {
    return { ok: false };
  }
}
