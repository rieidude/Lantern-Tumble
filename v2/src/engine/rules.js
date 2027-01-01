// THE RULES ENGINE. Pure: no DOM, no time, no randomness.
// applyMove(state, troupeId) -> { state, result, events } and never mutates its input.
import { neighboursOf } from "./rng.js";
import { cellsOf, cloneState, blockedReason, matsCap } from "./hex.js";

export function resolveRiver(state, events) {
  let progressed = true, guard = 0;
  while (progressed && guard++ < 10000) {
    progressed = false;
    for (const line of state.rivers) {
      while (line.length) {
        const front = line[0];
        let best = -1, bestEmpty = 1e9;
        state.mats.forEach((m, mi) => {
          if (m.troupeId == null || m.colour == null) return;
          if (m.colour !== front.c || m.carried >= matsCap(state, mi)) return;
          const e = matsCap(state, mi) - m.carried;
          if (e < bestEmpty) { bestEmpty = e; best = mi; }
        });
        if (best < 0) break;
        line.shift();
        state.mats[best].carried++;
        events.push({ type: "collect", mat: best, colour: front.c, carried: state.mats[best].carried, cap: matsCap(state, best) });
        progressed = true;
        if (state.mats[best].carried >= matsCap(state, best)) {
          events.push({ type: "depart", mat: best, troupeId: state.mats[best].troupeId, colour: state.mats[best].colour });
          state.mats[best] = { troupeId: null, colour: null, size: 0, carried: 0 };
        }
      }
    }
  }
}

export function computeStatus(state) {
  if (state.troupes.length === 0 && state.mats.every(m => m.troupeId == null) && state.rivers.every(l => l.length === 0)) return "win";
  if (state.mats.length && state.mats.every(m => m.troupeId != null) && state.rivers.some(l => l.length)) {
    const fronts = state.rivers.filter(l => l.length).map(l => l[0].c);
    if (!state.mats.some(m => fronts.includes(m.colour))) return "stuck";
  }
  return "playing";
}

/* A sleeper wakes when a troupe next to it leaves the meadow. */
export function wakeSleepy(state, events, leftCells) {
  if (!leftCells || !leftCells.length) return;
  for (const t of state.troupes) {
    if (!t.sleepy) continue;
    let wake = false;
    for (const c of cellsOf(t)) for (const n of neighboursOf(c)) if (leftCells.some(l => l[0] === n[0] && l[1] === n[1])) wake = true;
    if (wake) { t.sleepy = false; events.push({ type: "reveal", troupeId: t.id }); }
  }
}

export function placeOnMat(state, t, events) {
  const mi = state.mats.findIndex(m => m.troupeId == null);
  if (mi < 0) return -1;
  state.mats[mi] = { troupeId: t.id, colour: t.colour, size: t.size, carried: 0 };
  events.push({ type: "land", troupeId: t.id, mat: mi });
  return mi;
}

export function afterLeaving(state, events, leftCells) {
  for (const g of state.gates) if (!g.open && state.moved >= g.need) { g.open = true; events.push({ type: "gateOpen", q: g.q, r: g.r }); }
  wakeSleepy(state, events, leftCells);
  resolveRiver(state, events);
  state.status = computeStatus(state);
  if (state.status === "win") events.push({ type: "win" });
  if (state.status === "stuck") events.push({ type: "stuck" });
}

/* result is one of: "moved" (never returned; success returns the new status
   "playing"/"win"/"stuck"), "blocked", "noMat", "sleepy", "invalid". */
export function applyMove(state, troupeId) {
  const events = [];
  const s = cloneState(state);
  const t = s.troupes.find(x => x.id === troupeId);
  if (!t) return { state: s, events, result: "invalid" };
  if (t.sleepy) { events.push({ type: "sleepy", troupeId }); return { state: s, events, result: "sleepy" }; }
  if (blockedReason(s, t)) { events.push({ type: "bump", troupeId, dir: t.dir }); return { state: s, events, result: "blocked" }; }
  if (!s.mats.some(m => m.troupeId == null)) { events.push({ type: "noMat", troupeId }); return { state: s, events, result: "noMat" }; }
  events.push({ type: "roll", troupeId, dir: t.dir });
  const left = cellsOf(t);
  s.troupes = s.troupes.filter(x => x.id !== troupeId);
  s.moved = (s.moved || 0) + 1;
  placeOnMat(s, t, events);
  afterLeaving(s, events, left);
  return { state: s, events, result: s.status };
}

export function applyWhistle(state, troupeId) {
  const events = [];
  const s = cloneState(state);
  const t = s.troupes.find(x => x.id === troupeId);
  if (!t || t.sleepy) return { state: s, events, result: "invalid" };
  if (!s.mats.some(m => m.troupeId == null)) { events.push({ type: "noMat", troupeId }); return { state: s, events, result: "noMat" }; }
  events.push({ type: "whistle", troupeId });
  s.troupes = s.troupes.filter(x => x.id !== troupeId);
  s.moved = (s.moved || 0) + 1;
  placeOnMat(s, t, events);
  afterLeaving(s, events);
  return { state: s, events, result: s.status };
}

/* Adds an empty mat and re-evaluates status: a spare mat must be able to
   un-stick a board that was flagged "stuck" (see HANDOFF.md §13b). */
export function addSpareMat(state) {
  state.mats.push({ troupeId: null, colour: null, size: 0, carried: 0 });
  state.status = computeStatus(state);
  return state;
}
