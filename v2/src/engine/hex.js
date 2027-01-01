// Pointy-top hex maths + board queries. Pure: no DOM, time or randomness.
import { DIRS, CAP } from "./config.js";
import { keyCell } from "./rng.js";

/* A troupe occupies size cells extending backwards from its head along dir. */
export function cellsOf(t) {
  const out = [];
  for (let i = 0; i < t.size; i++) {
    out.push([t.head[0] - DIRS[t.dir][0] * i, t.head[1] - DIRS[t.dir][1] * i]);
  }
  return out;
}

export function inGrid(state, c) {
  return c[0] >= 0 && c[0] < state.cols && c[1] >= 0 && c[1] < state.rows;
}

export function pathCells(state, t) {
  const out = [];
  let c = [t.head[0] + DIRS[t.dir][0], t.head[1] + DIRS[t.dir][1]];
  while (inGrid(state, c)) {
    out.push(c);
    c = [c[0] + DIRS[t.dir][0], c[1] + DIRS[t.dir][1]];
  }
  return out;
}

export function occSet(state, excludeId) {
  const occ = new Set();
  for (const o of state.troupes) if (o.id !== excludeId) for (const c of cellsOf(o)) occ.add(keyCell(c));
  for (const r of state.rocks) occ.add(keyCell(r));
  for (const g of state.gates) if (!g.open) occ.add(keyCell([g.q, g.r]));
  return occ;
}

export function blockedWith(state, t, occ) {
  for (const c of pathCells(state, t)) if (occ.has(keyCell(c))) return true;
  return false;
}

export function blockedReason(state, t) { return blockedWith(state, t, occSet(state, t.id)); }

export function countMovable(state) {
  let n = 0;
  const occ = occSet(state, null);
  for (const t of state.troupes) {
    if (t.sleepy) continue;
    let bad = false;
    for (const c of pathCells(state, t)) {
      if (occ.has(keyCell(c)) || cellsOf(t).some(x => x[0] === c[0] && x[1] === c[1])) { bad = true; break; }
    }
    if (!bad) n++;
  }
  return n;
}

export function adjacentEmpty(state, t) {
  const occ = new Set();
  for (const o of state.troupes) if (o.id !== t.id) for (const c of cellsOf(o)) occ.add(keyCell(c));
  for (const r of state.rocks) occ.add(keyCell(r));
  for (const g of state.gates) if (!g.open) occ.add(keyCell([g.q, g.r]));
  for (const c of cellsOf(t)) for (const d of DIRS) {
    const n = [c[0] + d[0], c[1] + d[1]];
    if (inGrid(state, n) && !occ.has(keyCell(n))) return true;
  }
  return false;
}

export function cloneState(s) { return JSON.parse(JSON.stringify(s)); }

export function stateKey(s) {
  return JSON.stringify([
    s.troupes.map(t => [t.id, t.colour, t.size, t.head, t.dir, t.sleepy]),
    s.mats.map(m => [m.troupeId, m.carried]),
    s.rivers,
    s.gates.map(g => g.open),
    s.moved,
  ]);
}

export function matsCap(state, mi) { return CAP[state.mats[mi].size] || 2; }

export function movableIds(state) {
  return state.troupes
    .filter(t => !t.sleepy && !blockedReason(state, t) && state.mats.some(m => m.troupeId == null))
    .map(t => t.id);
}
