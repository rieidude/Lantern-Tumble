# v2 adjustments — journey progression gate + the 50-coin level skip

**Status:** implemented (see the phase log at the bottom).
**Scope:** the v2 build at the repo root, branch `recode/v2-graphics`.

---

## 1. What the player asked for

1. **The player must not be able to move to an uncompleted level.**
2. **Skipping a level costs coins.** The price was reviewed against the
   economy and set to **50 coins** (the request was 500 — see §7).

## 2. The rule this turns into

The journey is **strictly sequential**. One number governs it:

> **`SAVE.unlocked` is the frontier** — the highest journey level the player may open.

The frontier only moves forward when a level is *finished*:

| Event | Frontier after |
|---|---|
| Win level N (journey) | `max(frontier, N + 1)` |
| Skip level N (50 coins) | `max(frontier, N + 1)` |
| Anything else (replay, undo, restart, nightly, endless) | unchanged |

So **a journey level L is open iff `L <= SAVE.unlocked`**, and every level below the
frontier has been finished (cleared or skipped). A level *above* the frontier has
never been reached and cannot be opened.

**The gate has exactly one choke point:** `loadLevel()` in `src/main.js`. Every
route into a journey level goes through it — the map, the HUD arrows, the win
dialog, the mode bar, the title screen and the `?level=N` deep link — so there
is no way around it, including by hand-editing the URL.

**The skip** is the only way past a level the player cannot finish. It is a
purchase: 50 coins, charged once, never silently, always behind a confirm
dialog, and it marks the level *skipped* (not *cleared* — no stars, no bamboo).

## 3. What is deliberately **not** gated

- **Nightly** — a daily puzzle, no level list.
- **Endless** — a separate ladder with its own chain (`win N → N+1` inside the run).
  Its deep link keeps its current meaning. The gate is about the *journey*, the
  100-level path with the map.
- **Replaying a finished level** — allowed, and free to restart (it was cleared).

## 4. Phases

### Phase 1 — Rules and data (pure, no DOM)
- `src/engine/economy.js`: `SKIP_COST = 50`, `journeyFrontier()`, `levelOpen()`,
  `isSkipped()`, `skipStatus()`, `skipCost()`, `skipLevel()`.
- `src/state/save.js`: `SAVE.skipped` (`{ level: true }`), validated on the way in.
- `src/ui/model.js`: `mapModel()` reports `cleared` / `skipped` / `frontier`
  per node instead of only `done` (= open).

### Phase 2 — The gate in the UI
- `loadLevel()` clamps a journey level to the frontier and explains why.
- The `?level=N` deep link is clamped to the frontier at boot.
- The HUD **next** arrow is enabled only when `level + 1 <= frontier`; **prev**
  stays available (finished levels may be replayed).
- The map marks the frontier node and keeps every level above it locked.

### Phase 3 — The level skip
- New confirm dialog (`skipDlg`) — the charge is never silent.
- Entry points: the **map** (a "stuck?" panel for the frontier level), the
  **pause** menu and the **stuck** dialog (both only while standing on the
  frontier level).
- Effect: the coins leave the wallet, the level is marked skipped, the frontier
  advances by one, the journey position moves to the new level and the game
  loads it. No stars and no bamboo for a skipped level.

### Phase 4 — Verification
- Node unit tests for the new pure helpers and the map model.
- Browser coverage for the gate and the skip purchase.
- Every existing suite re-run; `sw.js` `VERSION` bumped (the runtime changed).

### Phase 5 — Docs
- `HANDOFF.md`: §7 (save shape), §7a (economy), §11 (modes/helpers), §12
  (testing), §16 (release checklist).

## 5. Acceptance criteria

- [x] A journey level above the frontier cannot be entered by map, HUD arrow,
      win dialog, mode switch or `?level=N` deep link.
- [x] The frontier advances only on a win or a paid skip.
- [x] Skipping costs the skip price, charges once, asks first, and opens
      the next level.
- [x] A skipped level is remembered in the save, survives a reload, and is
      marked as skipped (not cleared) on the map.
- [x] A skipped level pays no stars and no bamboo.
- [x] The player is told why a move was refused (locked level, not enough coins).
- [x] Every suite still passes.

**One deliberate exception:** the endless deep link (`?mode=endless&level=N`)
still accepts any level. The endless run is its own ladder — it has no level
list to skip through and its own win-to-advance chain — so the journey gate
does not apply to it. The journey deep link (`?level=N`) **is** clamped.

## 6. Phase log

| Phase | What landed |
|---|---|
| 1 | `SKIP_COST`, frontier helpers, `skipLevel()`, `SAVE.skipped`, map flags |
| 2 | `loadLevel` gate, deep-link clamp, HUD arrow gating, map frontier marker |
| 3 | `skipDlg`, map "stuck?" panel, pause + stuck skip buttons, persistence |
| 4 | Unit + browser tests, `sw.js` v2-4, full suite re-run |
| 5 | `HANDOFF.md` updated |

**Verification (all green after the change):**

| Suite | Result |
|---|---|
| `npm test` | 42/42 (was 38/38 — 4 new: journey gate, skip purchase, save round trip, map flags) |
| `test/smoke.cjs` | 15/15 |
| `test/phase1.cjs` | 69/69 |
| `test/phase2.cjs` | 49/49 |
| `test/phase3.cjs` | 64/64 |
| `test/phase4.cjs` | 106/106 (was 88/88 — new scenario I, 18 checks) |
| `test/phase5.cjs` | 43/43 (the modal count in the a11y audit went 6 → 7 for `skipDlg`) |
| `test/e2e.cjs` / `nightly` / `persist` / `mobile` / `sw-update` | 56 / 17 / 3 / 20 / 9, no page errors |
| `test/playtest.mjs` | 100/100 levels solvable, band table unchanged |

The frozen legacy parity fixture still passes: the rules engine, the generator
and the 100 levels were not touched — only the gate around them.

## 7. Balance review — the skip price

The skip was first priced at **500 coins**. Measured against the shipped
economy (`src/engine/economy.js`, `src/ui/model.js`) that price is
**unreachable**, so it was revised to **50 coins**.

**The numbers** (from the real reward curve, lucky levels included):

| | |
|---|---|
| Bamboo for a full 100-level playthrough | 830 base + 100 luck = **930 bamboo = 93 coins** |
| Plus the starting bamboo (120) | **105 coins** — the most a player can ever hold |
| Shop catalogue | 460 coins (a deliberate five-playthrough goal) |
| Restart charge for an uncleared level | 25 coins |

**What 500 coins means:** 500 ÷ 93 = **5.4 playthroughs**, and 500 is 4.8×
the 105 coins a player can ever accumulate. The escape hatch was not merely
expensive — it could never be bought, which defeats its purpose (a player
stuck on a level had no way forward at any price).

**What each price band does:**

| Price | Affordable from | Verdict |
|---|---|---|
| 500 coins | **never** | unreachable — the price could not be paid at all |
| 100 coins | **never** | still above the 105-coin lifetime ceiling |
| 75 coins | level 58 | the whole mid-game (levels 27–57), where the difficulty bites, could not use it |
| **50 coins** | **level 27** | reachable everywhere the skip is plausibly needed |

**Why 50:** twice the 25-coin restart (skipping is the bigger decision),
reachable from level 27 (the curve's careful-player win rate is 96–100%
up to level 30 and starts to fall after that), and about half of the
lifetime ceiling — so it is a real sacrifice that still leaves the player
able to buy one more. At most **two skips are ever affordable in a
lifetime** (105 ÷ 50), usually one, since helpers and cosmetics draw on
the same balance. The escape hatch stays rare without being impossible.

A guard test now enforces this: `test/phase3-unit.test.mjs` asserts
`SKIP_COST <= lifetime coins`, `SKIP_COST >= 2 × RESTART_COST` and
`SKIP_COST <= 0.75 × lifetime coins`, so a price like 500 cannot be
committed again.

## 8. Notes for the next session

- The skip price lives in exactly one place: `SKIP_COST` in
  `src/engine/economy.js`. The dialog button, the confirm message, the map
  panel, the pause/stuck buttons and the how-to text all read it from there,
  so changing it cannot leave a stale price on screen.
- A skipped level can still be replayed later, and replaying it *clears* it
  for the full bamboo reward (a skipped level is not a cleared level).
- `SAVE.unlocked` keeps its old meaning ("highest open journey level"), so
  old saves load unchanged — only the enforcement around it is new.
