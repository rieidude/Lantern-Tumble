// Solution-first, deterministic level generator. Ported unchanged from index.html
// (HANDOFF.md §6): same seeds, same RNG call order, so v2 generates the same
// boards as the legacy game for every level.
import { DIRS, COLOURS, CAP } from "./config.js";
import { mulberry32, rngInt, rngPick, shuffle, keyCell, neighboursOf } from "./rng.js";
import { cellsOf, inGrid, blockedReason, countMovable, cloneState, movableIds } from "./hex.js";
import { wakeSleepy, applyMove } from "./rules.js";
import { solve, botScore } from "./solver.js";

export function levelParams(level) {
  const easy = level % 5 === 0;
  let p = { cols: 5, rows: 5, fill: 0.42, nColours: 3, maxSize: 2, k: 2, mats: 4, rocks: 0, gates: 0, sleepy: 0, misty: false, twin: false, breather: easy };
  if (level >= 6) { p.cols = 6; p.rows = 7; p.fill = 0.42; p.nColours = 4; p.maxSize = 3; p.k = 3; }
  if (level >= 21) { p.cols = 7; p.rows = 8; p.fill = 0.44; p.nColours = 5; p.k = 3; p.sleepy = level >= 31 ? 2 : 3; p.rocks = 3; }
  if (level >= 31) { p.gates = 1; p.nColours = 6; p.k = 4; p.fill = 0.43; }
  if (level >= 46) { p.cols = 8; p.rows = 9; p.fill = 0.40; p.nColours = 7; p.k = 4; p.misty = true; }
  if (level >= 61) { p.mats = 3; }
  if (level >= 61) { p.cols = 8; p.rows = 11; p.fill = 0.37; p.nColours = 8; p.k = 4; p.twin = true; }
  if (level >= 71) { p.fill = 0.37; p.nColours = 7; p.k = 4; p.twin = true; p.misty = true; }
  if (easy) { p.fill = Math.max(0.3, p.fill - 0.12); p.nColours = Math.max(3, p.nColours - 1); p.k = Math.min(3, p.k); }
  return p;
}

export function emptyCells(cols, rows) {
  const out = [];
  for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) out.push([q, r]);
  return out;
}

/* Legal order in which the troupes can leave the meadow (null if none exists). */
export function greedyOrder(state, rng) {
  const s = cloneState(state);
  const order = [];
  let guard = 0;
  while (guard++ < 600) {
    const cands = s.troupes.filter(x => !x.sleepy && !blockedReason(s, x));
    if (!cands.length) break;
    let t = null;
    const sleeper = s.troupes.find(x => x.sleepy);
    if (sleeper) {
      const waker = cands.find(c => cellsOf(c).some(cc => cellsOf(sleeper).some(sc => neighboursOf(sc).some(n => n[0] === cc[0] && n[1] === cc[1]))));
      if (waker) t = waker;
    }
    if (!t) t = rng ? rngPick(rng, cands) : cands[0];
    order.push(t.id);
    const left = cellsOf(t);
    s.troupes = s.troupes.filter(x => x.id !== t.id);
    s.moved = (s.moved || 0) + 1;
    for (const g of s.gates) if (!g.open && s.moved >= g.need) g.open = true;
    wakeSleepy(s, [], left);
  }
  return s.troupes.length === 0 ? order : null;
}

export function greedyClearable(state) { return greedyOrder(state) !== null; }

export function placeTroupes(rng, cols, rows, targetCells, rocks, gates, maxSize) {
  const occ = new Set();
  for (const r of rocks) occ.add(keyCell(r));
  for (const g of gates) occ.add(keyCell([g.q, g.r]));
  const troupes = [];
  let id = 1, guard = 0, filled = occ.size;
  while (filled < targetCells && guard++ < 1500) {
    const size = 1 + rngInt(rng, maxSize || 2), dir = rngInt(rng, 6);
    let q = rngInt(rng, cols), r = rngInt(rng, rows);
    let ok = true;
    for (let i = 0; i < size; i++) {
      const c = [q - DIRS[dir][0] * i, r - DIRS[dir][1] * i];
      if (!inGrid({ cols, rows }, c) || occ.has(keyCell(c))) ok = false;
    }
    if (!ok) continue;
    for (let i = 0; i < size; i++) occ.add(keyCell([q - DIRS[dir][0] * i, r - DIRS[dir][1] * i]));
    filled += size;
    troupes.push({ id: id++, colour: "red", size, head: [q, r], dir, sleepy: false });
  }
  return troupes;
}

/* Build the river so it can be drained: one block of CAP[size] lanterns per
   troupe, in the order the troupes leave the meadow. Replaying that order has
   to win, otherwise the level is thrown away. */
export function buildRiver(rng, state, k, misty) {
  const order = greedyOrder(state, rng);
  if (!order || !order.length) return { river: [], moves: [], state: cloneState(state) };
  const river = [];
  for (const id of order) {
    const t = state.troupes.find(x => x.id === id);
    const cap = CAP[t.size] || 2;
    for (let i = 0; i < cap; i++) river.push({ c: t.colour, misty: !!(misty && rng() < 0.35) });
  }
  let s = cloneState(state);
  s.rivers = [river.map(l => ({ c: l.c, misty: l.misty }))];
  const moves = [];
  for (const id of order) {
    const r = applyMove(s, id);
    if (r.result === "blocked" || r.result === "noMat" || r.result === "sleepy" || r.result === "invalid") return { river: [], moves: [], state: cloneState(state) };
    s = r.state;
    moves.push(id);
  }
  if (s.status !== "win" || s.rivers.some(l => l.length)) return { river: [], moves: [], state: cloneState(state) };
  return { river, moves, state: s };
}

export function replayMoves(levelState, moves) {
  let s = cloneState(levelState);
  for (const id of moves) {
    const r = applyMove(s, id);
    if (r.result === "blocked" || r.result === "noMat" || r.result === "sleepy" || r.result === "invalid") return null;
    s = r.state;
  }
  return s.status === "win" ? moves.slice() : null;
}

export function generateLevel(level, subseed, opts) {
  opts = opts || {};
  const p = levelParams(level);
  if (opts.fill != null) p.fill = opts.fill;
  if (opts.k != null) p.k = opts.k;
  if (opts.nColours != null) p.nColours = opts.nColours;
  const rng = mulberry32((level * 1000003 + (subseed || 0) * 7919 + 12345) >>> 0);
  if (level === 1) return handLevel1();
  if (level === 2) return handLevel2();
  const rocks = [], gates = [];
  const cells = emptyCells(p.cols, p.rows);
  if (p.rocks) for (let i = 0; i < p.rocks; i++) { const c = cells.splice(rngInt(rng, cells.length), 1)[0]; rocks.push(c); }
  if (p.gates) { const c = cells.splice(rngInt(rng, cells.length), 1)[0]; gates.push({ q: c[0], r: c[1], need: 2 + rngInt(rng, 3), open: false }); }
  const target = Math.max(5, Math.floor(p.cols * p.rows * p.fill));
  let troupes = placeTroupes(rng, p.cols, p.rows, target, rocks, gates, p.maxSize);
  if (troupes.length < 4) return null;
  const base = {
    cols: p.cols, rows: p.rows, rocks, gates, troupes,
    mats: Array.from({ length: p.mats || 4 }, () => ({ troupeId: null, colour: null, size: 0, carried: 0 })),
    rivers: [[]], moved: 0, status: "playing",
  };
  wakeSleepy(base, []);
  // Dense boards can deadlock: re-aim blocked troupes until the greedy check passes.
  const movableCount = countMovable;
  for (let fix = 0; !greedyClearable(base) && fix < 200; fix++) {
    const blocked = base.troupes.filter(t => !t.sleepy && blockedReason(base, t));
    if (!blocked.length) break;
    const t = rngPick(rng, blocked);
    const curScore = movableCount(base);
    const cands = [];
    const consider = (head, dir) => {
      const cells = [];
      for (let i = 0; i < t.size; i++) {
        const c = [head[0] - DIRS[dir][0] * i, head[1] - DIRS[dir][1] * i];
        if (!inGrid(base, c)) return;
        cells.push(c);
      }
      const occ = new Set();
      for (const o of base.troupes) if (o.id !== t.id) for (const c of cellsOf(o)) occ.add(keyCell(c));
      for (const r of base.rocks) occ.add(keyCell(r));
      for (const g of base.gates) if (!g.open) occ.add(keyCell([g.q, g.r]));
      if (cells.some(c => occ.has(keyCell(c)))) return;
      const oh = t.head, od = t.dir;
      t.head = head; t.dir = dir;
      const sc = movableCount(base);
      t.head = oh; t.dir = od;
      cands.push({ head: head.slice(), dir, sc });
    };
    for (let d = 0; d < 6; d++) consider(t.head, d);
    for (let k = 0; k < 24; k++) consider([rngInt(rng, base.cols), rngInt(rng, base.rows)], rngInt(rng, 6));
    if (!cands.length) break;
    cands.sort((a, b) => b.sc - a.sc);
    const pick = cands[0].sc > curScore ? cands[0] : rngPick(rng, cands); // perturb if nothing improves
    t.head = pick.head; t.dir = pick.dir;
  }
  if (!greedyClearable(base)) return null;
  if (p.sleepy && troupes.length > 4) {
    const cand = troupes.filter(t => t.size === 1 || t.size === 2);
    const pick = shuffle(rng, cand).slice(0, p.sleepy);
    for (const t of pick) t.sleepy = true;
    if (!greedyClearable(base)) {
      for (const t of pick) t.sleepy = false;
      const one = shuffle(rng, cand).slice(0, 1);
      for (const t of one) t.sleepy = true;
      if (!greedyClearable(base)) for (const t of one) t.sleepy = false;
    }
  }
  const colIds = COLOURS.slice(0, p.nColours).map(c => c.id);
  for (const t of troupes) t.colour = colIds[rngInt(rng, colIds.length)];
  const counts = {};
  for (const t of troupes) counts[t.colour] = (counts[t.colour] || 0) + 1;
  for (const cid of colIds) if (!counts[cid]) { const t = rngPick(rng, troupes); t.colour = cid; }
  if (!greedyClearable(base)) return null;
  const state = {
    cols: p.cols, rows: p.rows, rocks, gates, troupes,
    mats: Array.from({ length: p.mats || 4 }, () => ({ troupeId: null, colour: null, size: 0, carried: 0 })),
    rivers: [[]], moved: 0, status: "playing",
  };
  wakeSleepy(state, []);
  const built = buildRiver(rng, state, p.k, p.misty);
  if (!built.river.length || !built.state || built.state.status !== "win") return null;
  let rivers;
  if (p.twin) {
    const lines = [[], []];
    built.river.forEach((l, i) => lines[i % 2].push(l));
    rivers = lines;
  } else rivers = [built.river];
  const levelState = {
    cols: p.cols, rows: p.rows, rocks,
    gates: state.gates.map(g => ({ q: g.q, r: g.r, need: g.need, open: false })),
    troupes: state.troupes.map(t => ({ id: t.id, colour: t.colour, size: t.size, head: t.head.slice(), dir: t.dir, sleepy: !!t.sleepy })),
    mats: Array.from({ length: p.mats || 4 }, () => ({ troupeId: null, colour: null, size: 0, carried: 0 })),
    rivers, moved: 0, status: "playing",
  };
  let sol = replayMoves(levelState, built.moves);
  if (!sol && p.twin) sol = solve(levelState, 20000, Date.now() + 300);
  if (!sol) return null;
  return { state: levelState, solution: sol, params: p };
}

export function handLevel1() {
  const state = {
    cols: 5, rows: 5, rocks: [], gates: [],
    troupes: [
      { id: 1, colour: "red", size: 1, head: [2, 1], dir: 1, sleepy: false },
      { id: 2, colour: "teal", size: 2, head: [3, 3], dir: 3, sleepy: false },
      { id: 3, colour: "yellow", size: 1, head: [1, 3], dir: 2, sleepy: false },
      { id: 4, colour: "red", size: 1, head: [4, 0], dir: 0, sleepy: false },
    ],
    mats: Array.from({ length: 4 }, () => ({ troupeId: null, colour: null, size: 0, carried: 0 })),
    rivers: [[
      { c: "red", misty: false }, { c: "red", misty: false },
      { c: "teal", misty: false }, { c: "teal", misty: false }, { c: "teal", misty: false }, { c: "teal", misty: false },
      { c: "yellow", misty: false }, { c: "yellow", misty: false },
      { c: "red", misty: false }, { c: "red", misty: false },
    ]],
    moved: 0, status: "playing",
  };
  const sol = verifyLevel(state);
  return { state, solution: sol || [4, 1, 3, 2], params: levelParams(1) };
}

export function handLevel2() {
  const state = {
    cols: 5, rows: 5, rocks: [], gates: [],
    troupes: [
      { id: 1, colour: "red", size: 2, head: [1, 1], dir: 1, sleepy: false },
      { id: 2, colour: "teal", size: 1, head: [4, 1], dir: 3, sleepy: false },
      { id: 3, colour: "yellow", size: 2, head: [2, 3], dir: 0, sleepy: false },
      { id: 4, colour: "green", size: 1, head: [0, 4], dir: 1, sleepy: false },
      { id: 5, colour: "red", size: 1, head: [3, 0], dir: 2, sleepy: false },
      { id: 6, colour: "teal", size: 1, head: [4, 4], dir: 5, sleepy: false },
    ],
    mats: Array.from({ length: 4 }, () => ({ troupeId: null, colour: null, size: 0, carried: 0 })),
    rivers: [[
      { c: "red", misty: false }, { c: "red", misty: false }, { c: "red", misty: false }, { c: "red", misty: false },
      { c: "teal", misty: false }, { c: "teal", misty: false },
      { c: "yellow", misty: false }, { c: "yellow", misty: false }, { c: "yellow", misty: false }, { c: "yellow", misty: false },
      { c: "green", misty: false }, { c: "green", misty: false },
      { c: "teal", misty: false }, { c: "teal", misty: false },
      { c: "red", misty: false }, { c: "red", misty: false },
    ]],
    moved: 0, status: "playing",
  };
  const sol = verifyLevel(state);
  return { state, solution: sol || [5, 1, 2, 3, 4, 6], params: levelParams(2) };
}

export function verifyLevel(levelState) {
  let s = cloneState(levelState);
  const sol = [];
  let guard = 0;
  while (s.status !== "win" && guard++ < 200) {
    const movable = movableIds(s);
    if (!movable.length) return null;
    const fronts = s.rivers.filter(l => l.length).map(l => l[0].c);
    const pref = movable.filter(id => { const t = s.troupes.find(x => x.id === id); return fronts.includes(t.colour); });
    const next = (pref.length ? pref : movable)[0];
    const res = applyMove(s, next);
    if (res.result === "blocked" || res.result === "noMat" || res.result === "sleepy" || res.result === "invalid") return null;
    sol.push(next);
    s = res.state;
  }
  return s.status === "win" ? sol : null;
}

/* Difficulty targets used when picking a seed.
   win - how often a careful player should finish the level
   len - how many moves a good level should take */
export function bandTarget(level) {
  let t = level <= 10 ? 1 : level <= 30 ? 0.97 : level <= 50 ? 0.94 : level <= 70 ? 0.91 : 0.88;
  if (level % 5 === 0) t = Math.min(1, t + 0.04);
  return t;
}

export function bandLength(level) {
  let l = level <= 5 ? 5 : level <= 20 ? 9 : level <= 35 ? 11 : level <= 50 ? 13 : level <= 70 ? 15 : 16;
  if (level % 5 === 0) l = Math.max(4, l - 3);
  return l;
}

export function findLevel(level) {
  if (level === 1) return handLevel1();
  if (level === 2) return handLevel2();
  const tw = bandTarget(level), tl = bandLength(level);
  const score = (win, len, blocked) => Math.abs(win - tw) * 3 + Math.abs(len - tl) / Math.max(4, tl) + blocked * 0.04;
  const cands = [];
  for (let sub = 0; sub < 12; sub++) {
    const g = generateLevel(level, sub);
    if (!g) continue;
    const m = botScore(g, 5), len = g.solution.length;
    cands.push({ g, len, sc: score(m.win, len, m.blocked) });
    cands.sort((a, b) => a.sc - b.sc);
    if (cands.length >= 2 && cands[0].sc < 0.3) break;
  }
  if (cands.length) {
    /* Re-measure the finalists properly and keep the one that plays best. */
    let best = cands[0].g, bestSc = 1e9;
    for (const c of cands.slice(0, 3)) {
      const m = botScore(c.g, 14);
      const sc = score(m.win, c.len, m.blocked);
      if (sc < bestSc) { bestSc = sc; best = c.g; }
    }
    return best;
  }
  const p = levelParams(level);
  for (let sub = 100; sub < 140; sub++) { const g = generateLevel(level, sub, { fill: Math.max(0.3, p.fill - 0.15), k: 2 }); if (g) return g; }
  for (let sub = 200; sub < 220; sub++) { const g = generateLevel(level, sub, { fill: Math.max(0.28, p.fill - 0.3), k: 2, nColours: Math.max(3, p.nColours - 1) }); if (g) return g; }
  return handLevel1();
}
