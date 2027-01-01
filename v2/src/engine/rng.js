// Seeded random + small cell helpers. Ported unchanged from index.html.
import { DIRS } from "./config.js";

export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function rngInt(rng, n) { return Math.floor(rng() * n); }
export function rngPick(rng, arr) { return arr[rngInt(rng, arr.length)]; }

export function shuffle(rng, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = rngInt(rng, i + 1);
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

export function keyCell(c) { return c[0] + "," + c[1]; }

export function neighboursOf(cell) {
  const out = [];
  for (const d of DIRS) out.push([cell[0] + d[0], cell[1] + d[1]]);
  return out;
}
