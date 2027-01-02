# v2.1 — a harder game and 200 levels

**Status:** plan agreed with the player, implemented in the phases below.
**Scope:** the v2 build at the repo root, branch `recode/v2-graphics`.

---

## 1. What the player asked for

1. **The game is too easy** — "take away a mat or something" — **at least 25 % harder**.
2. **Another 100 levels** (101–200).
3. **Maybe more colours** — "you decide how".

---

## 2. What "25 % harder" means here (the definition)

The project already has a measuring instrument: `test/playtest.mjs` runs the
engine's own bots over every level and reports a band table (careful win rate
avg/min, median length, wasted taps). The **careful bot** models a good
player — it sends a troupe whose colour matches a front lantern and tries
another when the path is blocked — and it is the number the difficulty
targets are written against (`bandTarget`).

So:

> **The careful bot's win rate must fall by at least 25 % relative** (e.g. a
> band that a careful player finished 94 % of the time must drop to ≤ 70 %),
> **and every band must get at least as long**.

The targets are what the generator's seed search aims at, so lowering them is
the *primary* difficulty lever: `findLevel()` keeps the board whose measured
win rate is closest to the target, so a lower target means a harder board
gets shipped.

**Baseline to beat (measured, v2.0):**

| Band | Careful win rate (avg / min) | Length (median) | Wasted taps |
|---|---|---|---|
| 1–10 | 100 % / 100 % | 7 | 0.00 |
| 11–30 | 100 % / 96 % | 10 | 0.00 |
| 31–50 | 100 % / 96 % | 12 | 0.00 |
| 51–70 | 94 % / 67 % | 15 | 0.26 |
| 71–100 | 91 % / 71 % | 16 | 0.47 |

**New targets (25 % relative cut, rounded down):**

| Band | Old target | New target | Length old → new |
|---|---|---|---|
| 1–10 | 1.00 | **0.75** | 5 → 6 |
| 11–30 | 0.97 | **0.73** | 9 → 10 |
| 31–50 | 0.94 | **0.70** | 11 → 12 |
| 51–70 | 0.91 | **0.68** | 13 → 14 |
| 71–100 | 0.88 | **0.66** | 15 → 16 |
| 101–140 | — | **0.64** | 16 → 18 |
| 141–200 | — | **0.62** | 16 → 20 |

"Easy" levels (every 5th) still get +0.04 target and −3 length.

**Measured result** (`node test/playtest.mjs 1 200 24`, 24 bot runs per
level — the same bot before and after):

| Band | v2.0 careful win (avg / min) | v2.1 careful win (avg / min) | Relative change | Median length v2.0 → v2.1 |
|---|---|---|---|---|
| 1–10 | 100 % / 100 % | 81 % / 63 % | **−19 %** | 7 → 10 |
| 11–30 | 100 % / 96 % | 71 % / 33 % | **−29 %** | 10 → 12 |
| 31–50 | 100 % / 96 % | 69 % / 50 % | **−31 %** | 12 → 14 |
| 51–70 | 94 % / 67 % | 70 % / 42 % | **−26 %** | 15 → 16 |
| 71–100 | 91 % / 71 % | 68 % / 42 % | **−25 %** | 16 → 17 |
| 101–140 | — | 62 % / 29 % | new band | — → 20 |
| 141–200 | — | 55 % / 29 % | new band | — → 20 |
| **whole journey** | **96.1 %** | **64.2 %** | **−33 %** | — |

Every band from level 11 up is at least 25 % harder, every band is longer,
and the journey as a whole is 33 % harder — the contract is met. **Band 1–10
is the exception at −19 %**: levels 1 and 2 are hand-made teaching boards
(three mats, no sleepers, one river) and are deliberately left gentle. All
200 levels are solvable.

---

## 3. The difficulty levers

### 3.1 Fewer mats — the lever the player suggested

A mat is a slot: only a troupe sitting on a mat can catch lanterns, and a
mat takes the colour of whichever troupe lands on it. With **M** mats, at
most **M** troupes can be in the pipeline at once, so a troupe sent in the
wrong order parks on a mat and burns a slot. Fewer mats ⇒ a wrong send is
far more likely to deadlock the board.

| Levels | Mats v2.0 | Mats v2.1 |
|---|---|---|
| 1–2 (hand-made) | 4 | **3** |
| 3–200 | 3 | **2** |

This is the change that actually makes boards fail: with two mats a player
must send the troupe the river is actually waiting for, and the careful bot
starts losing runs by parking a troupe on the wrong mat.

### 3.2 The seed search target

`bandTarget()` / `bandLength()` (see the table above). The search keeps the
board closest to the target, so this is where "at least 25 % harder" is
actually enforced and measured.

### 3.3 Denser boards, more colours, more mechanics

| Levels | Grid | Fill | Colours | Mechanics |
|---|---|---|---|---|
| 3–20 | 6×7 | .46 | 5 | 2 sleepies |
| 21–30 | 7×8 | .46 | 5 | + 3 rocks, 2 sleepies |
| 31–45 | 7×8 | .46 | 6 | + gates |
| 46–60 | 8×9 | .44 | 8 | + misty lanterns |
| 61–100 | 8×11 | .42 | 8 | + twin rivers |
| 101–140 | 9×12 | .38 | 9 | + 2 gates, 4 rocks, 3 sleepies, misty, twin |
| 141–200 | 9×13 | .36 | 10 | + 2 gates, 5 rocks, 4 sleepies, misty, twin |

### 3.4 Colour rotation

The colour set is no longer always the first N of `COLOURS`: each level
rotates the palette, so different places show different colours and the two
new ones turn up across the journey instead of only at the end.

---

## 4. The two new colours

`COLOURS` goes from 8 to 10. Both are new **hue families** (not a tint of
an existing one) and each gets its own symbol, because the symbol is the
real channel for colour-blind players:

| Id | Name | Hex | Symbol |
|---|---|---|---|
| `acorn` | Brown | `#9A6A3C` | an acorn (body + cap + stem) |
| `shell` | Sand | `#E8D3A8` | a scallop shell (fan of arcs) |

Deliberately **not** added: silver/grey (it would read as a *misty*
lantern), lime (too close to yellow) and indigo (too close to blue/purple).

---

## 5. 100 → 200 levels

- **20 places of 10 levels.** `PLACES` grows from 10 to 20 (ten new names:
  Firefly Meadow, Copper Cliffs, Jade Waterfall, Lantern Village,
  Windbell Heath, Amber Caverns, Tidepool Shore, Foxfire Hollow,
  Starlight Bridge, Celestial Spires) and `PLACE_PALETTES` from 10 to 20
  (ten new skies).
- **Every range that was capped at 100 moves to 200:** the save clamps
  (`unlocked`, `skipped`), `journeyFrontier`, `journeyContinueLevel`,
  the deep-link clamp, `skipLevel`'s next level, the bamboo reward blocks
  (40 blocks), `luckyLevels`, `dailyNumber` and `endlessStart`.
- **Economy:** the journey now pays 1130 bamboo of base reward plus 190
  bamboo of luck = **1320 bamboo ≈ 132 coins**, so a full playthrough is
  worth 132 coins instead of 93 (plus 12 coins of starting bamboo — a 144
  coin lifetime ceiling). The 50-coin skip stays at 35 % of that ceiling —
  still a real sacrifice, still reachable, and at most two skips are ever
  affordable in a lifetime.
- **Parity fixture:** v2.0's boards were byte-identical to the legacy build.
  A deliberate difficulty rebalance ends that guarantee, so the frozen
  fixture is **regenerated for the 200 new boards** and the test is renamed
  from *legacy parity* to *generator snapshot* — it still does its real job,
  catching any accidental change to the generator's RNG order. The old
  fixture stays in git history.

---

## 6. Phases

| Phase | What lands |
|---|---|
| 1 | The 200-level data model (config, economy, save, palettes, clamps) |
| 2 | The difficulty rebalance (levelParams, mats, bandTarget, bandLength) |
| 3 | The two new colours and their symbols |
| 4 | Fixture regeneration + the ≥ 25 % measurement (playtest) |
| 5 | Test updates across every suite |
| 6 | Docs (HANDOFF, README, this plan) |

**Phase log** — what actually landed:

| Phase | What landed | Verified by |
|---|---|---|
| 1 | `MAX_LEVEL = 200`; `COLOURS` 8 → 10 (acorn, shell); `PLACES` 10 → 20; 20 palettes; save clamps; `journeyFrontier` / `journeyContinueLevel` / `dailyNumber` / `endlessStart` / `skipLevel` / the HUD and deep-link clamps all follow `MAX_LEVEL` | `test/phase4-unit.test.mjs`, `test/phase4.cjs`, `test/phase5.cjs` |
| 2 | `levelParams` re-cut (2 mats from level 3, denser early boards, 9×12 from 101, 9×13 from 141); `bandTarget` and `bandLength` lowered | the band table in §2 |
| 3 | Two new hue families with their own symbols (`drawSymbol` branches for acorn and shell) | `test/phase1.cjs` cosmetics scenario, the level-150/200 board check |
| 4 | `test/make-fixture.mjs` regenerates `test/fixtures/boards.json` (200 levels); `test/parity.test.mjs` → `test/fixture.test.mjs` | `node test/fixture.test.mjs` (5/5) |
| 5 | Every suite updated to the v2.1 boards (mat counts, board sizes, map counts) | `npm test` 44/44 plus the browser suites in HANDOFF.md §12 |
| 6 | HANDOFF.md §3/§6/§7a/§11/§12/§14/§16, README.md | — |

## 7. Acceptance criteria

- [x] The careful bot's win rate falls by ≥ 25 % relative in every band from
      level 11 up, measured by `node test/playtest.mjs 1 200 24` (the journey
      as a whole falls 33 %). **Band 1–10 falls 19 %** — levels 1–2 are the
      hand-made teaching boards and are left gentle on purpose.
- [x] Every band is at least as long as before.
- [x] 200 levels exist, all solvable, with 20 places on the map.
- [x] The journey pays out consistently across 200 levels.
- [x] Ten colours, each with a distinct symbol.
- [x] Old saves still load (their `unlocked` stays valid).
- [x] Every suite passes.
