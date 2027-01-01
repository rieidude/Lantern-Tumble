// Exact solver + player-like bots. Pure: no DOM, no time except the deadline guard.
import { mulberry32, rngPick, shuffle } from "./rng.js";
import { cloneState, movableIds, stateKey } from "./hex.js";
import { applyMove } from "./rules.js";

export function solve(state, limit, deadline) {
  const maxPos = limit || 40000;
  let seen = new Set(), count = 0;
  function dfs(s) {
    if (count > maxPos || Date.now() > deadline) return null;
    if (s.status === "win") return [];
    if (s.status === "stuck") return null;
    const k = stateKey(s);
    if (seen.has(k)) return null;
    seen.add(k);
    count++;
    for (const id of movableIds(s)) {
      const r = applyMove(s, id);
      if (r.result === "blocked" || r.result === "noMat" || r.result === "sleepy") continue;
      const rest = dfs(r.state);
      if (rest) return [id].concat(rest);
    }
    return null;
  }
  return dfs(cloneState(state));
}

/* Plays like a careful person: sends a troupe matching a front lantern and
   tries another one when the path is blocked. mode "any" ignores the colour. */
export function playBot(state, rng, mode) {
  let s = cloneState(state);
  let guard = 0, blocked = 0;
  while (guard++ < 400) {
    if (s.status === "win") return { win: true, blocked };
    if (s.status === "stuck") return { win: false, stuck: true, blocked };
    const m = movableIds(s);
    if (!m.length) return { win: false, stuck: false, blocked };
    const fronts = s.rivers.filter(l => l.length).map(l => l[0].c);
    let pool = m;
    if (mode !== "any") {
      const pref = m.filter(id => fronts.includes(s.troupes.find(t => t.id === id).colour));
      if (pref.length) pool = pref;
    }
    let moved = false;
    for (const id of shuffle(rng, pool)) {
      const r = applyMove(s, id);
      if (r.result === "playing" || r.result === "win") { s = r.state; moved = true; break; }
      blocked++;
    }
    if (!moved) return { win: false, stuck: false, blocked };
  }
  return { win: false, stuck: false, blocked };
}

export function botPlays(state, rng) {
  let s = cloneState(state);
  let guard = 0;
  while (guard++ < 200) {
    if (s.status === "win") return true;
    if (s.status === "stuck") return false;
    const m = movableIds(s);
    if (!m.length) return false;
    const fronts = s.rivers.filter(l => l.length).map(l => l[0].c);
    const pref = m.filter(id => fronts.includes(s.troupes.find(t => t.id === id).colour));
    const id = rngPick(rng, pref.length ? pref : m);
    s = applyMove(s, id).state;
  }
  return s.status === "win";
}

export function botWinRateN(gen, n) {
  let wins = 0;
  for (let i = 0; i < n; i++) {
    const rng = mulberry32((i * 104729 + 7) >>> 0);
    if (playBot(gen.state, rng, "front").win) wins++;
  }
  return wins / n;
}

/* Same, but also reports how many blocked taps a playthrough costs. */
export function botScore(gen, n) {
  let wins = 0, bl = 0;
  for (let i = 0; i < n; i++) {
    const rng = mulberry32((i * 104729 + 7) >>> 0);
    const r = playBot(gen.state, rng, "front");
    if (r.win) wins++;
    bl += r.blocked;
  }
  return { win: wins / n, blocked: bl / n };
}

export function botWinRate(level, gen) { return botWinRateN(gen, 100); }
