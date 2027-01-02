# Lantern Tumble — Handoff Document

> **v2 is live at the repo root (branch `recode/v2-graphics`).** Phase 5
> ("Verification & cutover") is complete: the Phaser 4.3 recode that used to
> live in `v2/` was promoted to the repo root, the legacy `index.html`,
> legacy Playwright scripts and `make-icons.html` were removed, and every
> suite was re-run against the root build. See
> [`RECODE_PLAN.md`](RECODE_PLAN.md) for the full recode history.
>
> **What changed:** the board is now rendered by Phaser 4.3.0 (vendored ESM,
> no build step) while the rules engine, solver, economy and save format stay
> byte-for-byte identical to legacy. The generator is no longer identical —
> v2.1 deliberately retuned it (§6) and the frozen fixture now pins the v2.1
> boards. Screens, dialogs and the HUD stay semantic DOM.
>
> **Verification:** `npm test` 44/44 node tests, plus browser suites —
> smoke 15, phase1 69, phase2 50, phase3 64, phase4 106, phase5 43,
> e2e 57, nightly 17, persist 3, mobile 20, sw-update 9 — and playtest
> 200/200 solvable. See §12 for commands.
>
> **v2 adjustments — the journey gate.** The journey is now strictly
> sequential: the player can only open the level they have reached, and a
> level they cannot finish can be **skipped for 50 coins**. The rule, the
> plan and the phase log are in
> [`PROGRESS_GATE_PLAN.md`](PROGRESS_GATE_PLAN.md); §7, §7a and §11
> describe the behaviour.
>
> **v2.1 — a harder game and 200 levels.** The journey is twice as long
> (**20 places, 200 levels**), it has **ten colours** (two new ones), and it
> is **at least 25 % harder**: the careful bot's win rate over the whole
> journey falls from 96 % to **64 %** (−33 % relative), and every band from
> level 11 up is at least 25 % harder. Fewer mats, denser boards, more sleepers
> and a lower difficulty target do it — see
> [`DIFFICULTY_200_PLAN.md`](DIFFICULTY_200_PLAN.md) for the plan and the
> measured band table. The rules engine is untouched; the frozen fixture now
> pins the v2.1 boards (`test/fixtures/boards.json`).
>
> **Read this first.** The game is a static site rooted at this folder:
> `index.html` + `styles.css` + `sw.js` + `manifest.webmanifest` + `src/**`
> + `vendor/phaser/`. No build step, no framework, no runtime network calls.
> Sections §5, §6, §7, §7a and §11 describe rules, generation, save format and
> economy that are unchanged from legacy; §4, §8, §9, §12 and §14–§16 describe
> the v2 architecture and test setup. §13 records legacy bug fixes that are
> now all covered by the automated suites.

---

## 1. What the game is

A calm colour-matching escape puzzle. On a hex meadow sit panda **troupes**
(small line-shaped groups of pandas) facing one of six directions. Each troupe
has a **big arrow** drawn on it showing the way it tumbles. Tap a troupe and it
rolls forward until something blocks it, then rolls off the edge onto a **tea
mat** below. Each mat holds one troupe and collects lanterns of that troupe's
colour, one by one, until it has collected its quota (its **capacity**) and
then parades off, freeing the mat. Win by feeding every lantern out of the
river.

Lanterns drift down the **river** along the top of the screen. Only the front
lantern counts — it is ringed in gold and labelled **NEXT** in the river, and
the HUD names its colour.

Three modes: **Journey** (100 levels across 10 places), **Nightly** (one
deterministic level per calendar day, streak tracking), **Endless** (unlocked
after level 20; difficulty scales with your best level).

Helpers (spare mat, whistle, hint), a shop (bamboo currency, lantern shapes,
mat patterns), settings, tooltips on first encounter of each mechanic, undo,
pause, progress auto-save, Web Audio music/SFX, vibration, install prompt.

---

## 2. Quick start

```bash
python3 -m http.server 8000
# open http://localhost:8000/           (http or https only — service worker
#                                       does NOT work from file://)
```

**Deploy:** upload the whole folder to any static host (GitHub Pages, Netlify,
Vercel, itch.io). All paths are relative, so it works from a subfolder.

**Install:** Android/desktop Chrome — tap the Install button on the title screen
(appears when `beforeinstallprompt` fires). iPhone/iPad — Safari → Share → Add
to Home Screen.

**Deep links:** `?level=N` boots straight into journey level N,
`?mode=nightly` into tonight's nightly, `?mode=endless` into endless at the
best-level start. Unknown query parameters never touch the save.

**Icons:** `icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`,
`apple-touch-icon.png` and `favicon-32.png` are generated and shipped; the
manifest points at real files. The legacy `make-icons.html` / `hero.png` were
removed at cutover — the title mascot is drawn procedurally in v2.

**Panda artwork:** the folder ships a transparent `panda.png`. The five shop
panda designs stay the default; switch on **Settings → Custom panda artwork**
and the game draws `panda.png` everywhere on the board (with the team colour
painted over it). The file is only requested when the toggle is on.

---

## 3. File inventory

| Path | Purpose | Ship it? |
|---|---|---|
| `index.html` | App shell: import map (`phaser` → `vendor/phaser/phaser.esm.min.js`), all DOM screens/dialogs/HUD markup. | Yes — the game |
| `styles.css` | All UI styling (screens, HUD, dialogs, responsive layout, focus-visible). | Yes — the game |
| `src/` | Application ES modules — see §4 for the module map. | Yes — the game |
| `vendor/phaser/phaser.esm.min.js`, `LICENSE.md` | Vendored Phaser 4.3.0 ESM bundle (MIT). | Yes — the game |
| `manifest.webmanifest` | PWA manifest. Note: **not** `manifest.json`. | Yes |
| `sw.js` | Service worker: versioned precache (`lantern-tumble-v2-5`), `Promise.allSettled` install, `SKIP_WAITING`, network-first navigation, cache-first assets. | Yes |
| `icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-32.png` | App icons (already generated; referenced by manifest and HTML). | Yes |
| `panda.png` | Optional custom panda artwork (Settings toggle). Only fetched when enabled. | Yes |
| `README.md` | Short player-facing readme. | Yes |
| `HANDOFF.md` | This document. | Yes (dev) |
| `RECODE_PLAN.md` | v2 recode plan, phase history, audit findings and verification record. | Yes (dev) |
| `PROGRESS_GATE_PLAN.md` | The journey-gate + level-skip adjustment: the rule, the phases, the balance review and the phase log. | Yes (dev) |
| `DIFFICULTY_200_PLAN.md` | The v2.1 rebalance: the difficulty contract, the 200-level data model, the new colours and the measured band table. | Yes (dev) |
| `package.json` | Scripts (`npm test`, `npm run serve`, suite runners) + pinned `phaser@4.3.0` provenance. Not needed to run. | No (dev) |
| `test/` | Node tests (`*.test.mjs`), Playwright suites (`*.cjs`), `playtest.mjs`, `make-fixture.mjs`, `fixtures/boards.json`. | No (dev) |
| `download*.png`, `patch.py` | Source artwork and an old patch script from earlier sessions. No effect on the game. Kept on purpose — do not delete. | No (kept) |

**Removed at the Phase 5 cutover:** the legacy single-file `index.html`,
legacy `sw.js` / `manifest.webmanifest` (both replaced by v2),
`playwright-e2e.js`, `nightly-test.js`, `persist-test.js`,
`sw-update-test.js`, `mobile-playtest.js`, `playtest.js`,
`make-icons.html`, `hero.png`, `icon-512(1).png` and the `v2/` staging
directory. The legacy test scripts were ported 1:1 to `test/` (§12).

---

## 4. Architecture (v2)

Static ES modules loaded directly by the browser — no bundler, no build step.
`index.html` carries an import map so `import Phaser from "phaser"` resolves
to the vendored Phaser 4.3.0 ESM bundle. Every module is loaded from the same
origin and precached by `sw.js`.

**Layers**

- **DOM shell (`index.html`, `styles.css`):** title, map, shop, settings and
  how-to screens, plus the game screen's HUD, helper dock, mode bar, dialogs,
  toast and aria-live regions. Phaser owns only the board canvas inside
  `#stage`.
- **Boot & UI (`src/main.js`, `src/ui/*`):** `main.js` creates the save store
  and session, starts the worker, builds the DOM screens, wires every
  button/checkbox/key, boots `Phaser.Game`, applies deep links (`?level=N`,
  `?mode=nightly|endless`), tooltips and HUD refresh. `ui/model.js` is pure
  shop/map/exchange logic (DOM-free, unit tested), `ui/previews.js` draws
  canvas shop/how/mascot previews from the baked Phaser textures, and
  `ui/screens.js` renders and wires the DOM screens and dialogs.
- **Engine (`src/engine/`) — pure, DOM-free, Node + browser + worker:**
  `config.js`, `rng.js`, `hex.js`, `rules.js`, `solver.js`, `generator.js`,
  `economy.js`; `worker.js` is a native module worker that imports the engine
  modules directly (no `Function.toString` mirror list any more); `client.js`
  wraps worker calls with a main-thread fallback; `index.js` re-exports the
  public API.
- **State (`src/state/save.js`):** `defaultSave`, `sanitizeSave`,
  `createSaveStore(env)` — same two storage keys and newest-wins mirror as
  legacy (§7).
- **Game controller (`src/game/context.js`, `src/game/session.js`):**
  `GameSession` owns the run state (`window.__session`): load/resume replay,
  `tryMove` (busy-gated), tagged undo, restart (with charge), helpers (spare
  mat, whistle, worker hint), hover/focus/confirm, tooltip tracking,
  autosave/persist callback and events. `context.js` shares
  `{ session, save }` with the scene and UI.
- **Renderer (`src/render/`):** `layout.js` (pure hex layout / fit maths),
  `palettes.js` (10 place palettes), `textures.js` (2× procedural texture
  baker: tiles, pandas, lanterns, mats, props, FX sprites, custom panda),
  `motion.js` (`MotionDirector`: hop/land/collect/depart/reveal/gate/reject
  choreography, win cascade, reduced-motion path, audio hooks, counters),
  `GameScene.js` (Phaser scene: 11 layers, scenery, river lanes with NEXT
  ring, mats, troupes, previews, pointer + keyboard input, DPR-aware resize;
  exposes `window.__scene`).
- **Audio (`src/audio/AudioSys.js`):** legacy Web Audio synth port with
  injectable env, two buses (`musicGain`, `sfxGain`) and `vibrate`.
- **PWA (`src/platform/pwa.js`):** install prompt, iOS hint, service worker
  registration, waiting/installed detection, `updateApp()` → `SKIP_WAITING`
  + reload.

**Runtime hooks (used by tests):** `window.__app` (boot state, screens,
phaser game, worker, renderer, level/mode, genMs), `window.__session`
(save/state/startState/solution/moves/history/undoStack/helpers/settings/
canAct and controller methods), `window.__scene` (layout, views, layers,
motion, syncPreview, refreshAppearance, textures), `window.__audio`,
`window.__game`.

**Boundary rules**

- `engine/` never imports Phaser or touches the DOM. It runs in Node tests, the browser main thread and the module worker unchanged.
- A move is always: `applyMove(state, id) → { state, events, result }` (pure). `GameSession` swaps state, then hands `events` to the motion director; input is gated while choreography runs (same contract as legacy, §5/§9).
- Renderer reads a *snapshot* of `state` and never mutates it.
- The generator's RNG call order must never change — `test/parity.test.mjs` guards byte-identical states and solutions for all 100 levels against the frozen legacy fixture `test/fixtures/legacy-levels.json`.

**DOM screens, dialogs and IDs** (wired in `src/main.js` and
`src/ui/screens.js`): screens `titleScreen`, `gameScreen`, `mapScreen`,
`shopScreen`, `settingsScreen`, `howScreen` toggled with an `active` class;
dialogs `winDlg`, `stuckDlg`, `pauseDlg`, `restartDlg`, `resetDlg`,
`tooltip` use a `show` class. Key controls: `btnPlay`, `btnNightly`,
`btnEndless`, `btnMap`, `btnShop`, `btnHow`, `btnSettings`, `btnInstall`,
`btnUpdate`, `mapBack`, `shopBack`, `setBack`, `howBack`, `howGotIt`,
`btnPause`, `btnRestart`, `btnUndo`, `hSpare`, `hWhistle`, `hHint`,
`pauseResume`, `pauseRestart`, `pauseHow`, `pauseQuit`, `winNext`,
`winMap`, `winReplay`, `winQuit`, `stuckUndo`, `stuckSpare`,
`stuckRestart`, `stuckClose`, `restartYes`, `restartNo`, `tooltipOk`,
`btnReset`, `resetYes`, `resetNo`, `btnPrevLevel`, `btnNextLevel`,
`modeJourney`, `modeNightly`, `modeEndless`.
**Skip level:** dialog `skipDlg` (`skipTitle`, `skipMsg`, `skipYes`,
`skipNo`) plus the entry points `pauseSkip`, `stuckSkip` and the map panel
`mapSkipPanel` (`mapSkipLevel`, `mapSkipText`, `mapSkip`).
**Settings checkboxes:** `setMusic`, `setSound`, `setVibe`, `setConfirm`,
`setSymbols`, `setMotion`, `setCustomPanda`.
**HUD / other IDs:** `levelLabel`, `placeLabel`, `hudLeft`, `hudMats`,
`hudMoves`, `hudNext`, `spareCount`, `whistleCount`, `hintCount`,
`bambooTop`, `bambooGame`, `coinTop`, `coinMap`, `coinShop`, `coinGame`,
`shopExchange`, `exchangeNote`, `starsGame`, `streakBadge`, `titleStreak`,
`pauseInfo`, `winTitle`, `winStars`, `winText`, `winHero`, `winEyebrow`,
`tooltipTitle`, `tooltipText`, `ariaLive`, `toast`, `heroCanvas`,
`howCanvas`, `shopPandaNote`, `iosHint`, `loading`, `stage`, `dock`,
`dockHint`.

---

## 5. Rules engine — the heart of the game

### State shape

```js
{
  cols, rows,            // hex grid size
  troupes: [{ id, colour, size, head:[q,r], dir, sleepy }],
  rocks: [[q,r], ...],   // permanent blockers
  gates: [{ q, r, need, open }],   // open when state.moved >= need
  mats: [{ troupeId, colour, size, carried }],  // capacity = CAP[size]
  rivers: [[lantern, ...], ...],    // queues per colour line; lantern = {c, misty}
  moved,                 // how many troupes have left the meadow
  status: "playing" | "win" | "stuck"
}
```

A troupe occupies `size` cells extending **backwards** from its head along its
direction: `cellsOf(t)` = `head - DIRS[dir] * i` for `i in 0..size-1`.
`DIRS` = `[[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]]` (E, NE, NW, W, SW, SE).
`blockedReason(state, t)` returns true when any cell of the forward path
(`pathCells`) is occupied by another troupe, a rock, or a closed gate.

### `applyMove(state, troupeId)` — contract

Returns a **new** object: `{ state: newState, result, events: [...] }`. It does
not mutate its input (it clones first). `result` is one of:

- `"moved"` / `"win"` / `"stuck"` — on success `result` is the **new status**
  (`applyMove` returns `s.status`).
- `"blocked"` — could not move (bump). State unchanged; emits a `bump` event.
- `"noMat"` — movable but no free mat. State unchanged.
- `"sleepy"` — the troupe is asleep; it cannot be sent at all.
- `"invalid"` — no such troupe.

**Do not** assume `result === "ok"`. The status lives on the returned
`state.status`.

**Events** (consumed by the animation queue, in order): `roll`, `bump`,
`land`, `collect` (`carried` is used as the chime pitch), `depart`,
`reveal` (a sleeper woke), `gateOpen`, `win`, `stuck`.

### Win / stuck detection

After a move, if every river queue is empty **and** every troupe has left →
`status = "win"`. If every mat is busy and no mat can accept the front lantern
→ `status = "stuck"`. `movableIds(state)` / `countMovable(state)` implement
the "movable" test (awake, not blocked, a free mat exists).

### Mechanics

- **Mats & capacity** — `CAP = {1:2, 2:4, 3:6}`. A mat collects lanterns of its
  troupe's colour as long as the *front* lantern of a river matches. When
  `carried >= CAP[size]` the troupe departs and the mat is freed.
- **Sleepy troupes** — `sleepy: true`. Rendered as a blanket. **A sleeper wakes
  when a troupe next to it leaves the meadow** (`wakeSleepy(state, events,
  leftCells)`). The whistle wakes every sleeper at once.
- **Gates** — block a cell until `state.moved >= need` (the number of troupes
  that have left the meadow). The gate draws that number.
- **Rocks** — permanent blockers; troupes roll straight, so rocks funnel them.
- **Misty lanterns** — `misty: true` lanterns are drawn grey; only the first
  five of a river show their colour. Purely visual — the engine always knows
  the colour. The reveal threshold `> 4` appears twice; keep them in sync.
- **Trios** — size-3 troupes (cap 6). **Twins** — two same-colour troupes of
  different sizes sharing a colour line (from level 61, two rivers).

---

## 6. Level generation

Generation is **solution-first** and deterministic (seeded `mulberry32`).

1. `levelParams(level)` gives the difficulty curve: grid size, fill, colours,
   rocks, gates, sleepies, misty, twin, par. Levels 1–200 are split into 20
   **places** of 10 (`PLACES`, `floor((level-1)/10)`), each with its own sky
   palette.
2. `placeTroupes` lays out the board; a repair loop re-aims blocked troupes
   until `greedyClearable(base)` passes.
3. `greedyOrder(state, rng)` returns a **legal order** in which the troupes can
   leave the meadow (it prefers waking a sleeper, opens gates, and returns
   `null` if the board cannot be cleared).
4. `buildRiver` builds the river as **one block of `CAP[size]` lanterns per
   troupe, in that order**, then replays the order with the real `applyMove`.
   If the replay does not end in a win, the level is thrown away and another
   seed is tried. This guarantees the river can actually be drained — the old
   implementation emitted random colours into one queue and deadlocked.
5. `findLevel(level)` retries seeds (`0..11`, then relaxed fill/colours) and
   finally falls back to `handLevel1()`. **That fallback should never trigger
   now** — if it does, the generator has regressed.

Current difficulty curve (verified across all 200 levels):

| Level | Grid | Mats | Troupes | Mechanics |
|---|---|---|---|---|
| 1–2 | 5×5 | 3 | 4–6 | hand-made opening |
| 3–20 | 6×7 | 2 | 8–11 | trios, 2 sleepers |
| 21–30 | 7×8 | 2 | 10–13 | rocks, sleepies |
| 31–45 | 7×8 | 2 | 10–13 | + gates |
| 46–60 | 8×9 | 2 | 14–19 | + misty lanterns |
| 61–100 | 8×11 | 2 | 12–24 | + twin rivers |
| 101–140 | 9×12 | 2 | 16–22 | 9 colours, 2 gates, 4 rocks |
| 141–200 | 9×13 | 2 | 18–24 | 10 colours, 2 gates, 5 rocks |

**Mats are the tightest lever.** A mat is a slot: with *M* mats at most *M*
troupes can sit in the pipeline at once, so a troupe sent in the wrong order
parks on a mat and burns one. Two mats means a wrong send deadlocks the
board — that is what makes the journey hard (v2.1: three mats for the two
hand-made opening levels and **two mats for every generated level**; v2.0
used four mats for the first 60 levels and three after).

Every 5th level is an "easy" one (`fill - 0.12`, one fewer colour, and the
river's biggest troupe capped at three).

### Difficulty targeting (playtested)

Difficulty is **not** one global curve any more — it is targeted **per level**
by searching seeds until the level plays about right.

- **`bandTarget(level)`** — the win rate a *careful* player should have:
  0.75 (1–10), 0.73 (11–30), 0.70 (31–50), 0.68 (51–70), 0.66 (71–100),
  0.64 (101–140), 0.62 (141–200); every 5th level gets +0.04 (the "easy"
  levels). These are the **v2.1 numbers** — a 25 % relative cut from v2.0
  (1.00 / 0.97 / 0.94 / 0.91 / 0.88).
- **`bandLength(level)`** — how many moves a good level should take:
  6, 10, 12, 14, 16, 17, 18, 20 by band; every 5th level gets −3.
- **`playBot(state, rng, mode)`** — plays like a person: sends a troupe whose
  colour matches a front lantern, and when that path is blocked tries another
  troupe instead of giving up. `mode:"any"` is the careless stress bot.
  **`botScore(gen, n)`** returns `{win, blocked}` — win rate plus average
  wasted taps over `n` playthroughs.
- **`findLevel(level)`** — two-phase seed search: screen up to 12 seeds with
  5 bot runs each, keep the 3 best, re-measure them with 14 runs and ship
  the winner. Score = `|win−target|·3 + |len−target|/max(4,target) + blocked·0.04`;
  it breaks early once a seed scores below 0.3.
- **Density** was retuned against the measurements (v2.0 fill
  `.45/.46/.48/.48` → `.43/.40/.37/.37`; v2.1 fill
  `.46/.46/.44/.42/.42/.38/.36` for levels 3+/21+/46+/61+/71+/101+/141+) and
  **every generated level uses 2 mats** (`levelParams().mats`).

Measured with `test/playtest.mjs` (the pure-Node port of legacy
`playtest.js`; 24 runs per level, the same bot before and after — re-run
against the v2 engine in Phase 5 with identical numbers):

**The v2.0 tuning record** (before → after that pass):

| Band | Careful win rate (avg / min) | Length (median) | Wasted taps (avg) |
|---|---|---|---|
| 1–10 | 98% / 79% → **100% / 100%** | 8 → **7** | 0.04 → **0.00** |
| 11–30 | 96% / 29% → **100% / 96%** | 11 → **10** | 0.18 → **0.00** |
| 31–50 | 97% / 67% → **100% / 96%** | 13 → **12** | 0.14 → **0.00** |
| 51–70 | 81% / 29% → **94% / 67%** | 19 → **15** | 1.33 → **0.26** |
| 71–100 | 78% / 0% → **91% / 71%** | 22 → **16** | 1.02 → **0.47** |

Before the tuning, six late levels (54, 61, 66, 79, 89, 94) fell below a 50 %
win rate for a careful player and level 94 was **0 % — literally unwinnable**;
level 61 wasted 9.5 taps per attempt. After it no level drops below 67 % and
the worst board wastes 1.7 taps.

**The v2.1 difficulty contract** (DIFFICULTY_200_PLAN.md §2): the careful
bot's win rate over the whole journey must fall by **at least 25 % relative**
against the v2.0 baseline above. Measured over levels 1–200 with 24 bot
runs per level:

| Band | v2.0 careful win (avg / min) | v2.1 careful win (avg / min) | Relative change | Median length |
|---|---|---|---|---|
| 1–10 | 100% / 100% | 81% / 63% | **−19 %** | 7 → 10 |
| 11–30 | 100% / 96% | 71% / 33% | **−29 %** | 10 → 12 |
| 31–50 | 100% / 96% | 69% / 50% | **−31 %** | 12 → 14 |
| 51–70 | 94% / 67% | 70% / 42% | **−26 %** | 15 → 16 |
| 71–100 | 91% / 71% | 68% / 42% | **−25 %** | 16 → 17 |
| 101–140 | — | 62% / 29% | new band | — → 20 |
| 141–200 | — | 55% / 29% | new band | — → 20 |
| **whole journey** | **96.1 %** | **64.2 %** | **−33 %** | — |

Every band from 11 up is at least 25 % harder and the journey as a whole is
33 % harder, so the contract is met. **Band 1–10 is the exception: it fell
19 %, not 25 %** — levels 1 and 2 are hand-made teaching boards (three mats,
no sleepers, one river) and are deliberately left gentle. All 200 levels are
solvable; the playtest exits 1 on any unsolved level.

- **Deterministic seeding** via `mulberry32`; journey seeds derive from
  `level * 1000003 + sub * 7919 + 12345`; nightly uses `dailyNumber()`;
  endless derives from the endless index and `SAVE.endlessBest`.
- **`loadLevel(level, mode)`** is `async`. It awaits `genLevel` (worker
  first, main thread fallback), stores `G.startState` (the pristine level, used
  for exact hints), replays `SAVE.current.moves` if the player is resuming,
  then shows the game screen, starts the render loop, refreshes badges and
  calls `checkTooltips()`.

---

## 7. State & persistence

```js
SAVE = {
  version: 1,
  unlocked: 1,          // highest unlocked journey level
  stars: { [level]: 0-3 },
  bamboo: 120,          // earned from levels
  coins: 0,              // spent in the shop (10 bamboo = 1 coin)
  helpers: { spare: 3, whistle: 3, hint: 3 },
  savedAt: 0,            // timestamp, so the newest save wins
  ownedShapes: ["round"], shape: "round",
  ownedPatterns: ["plain"], pattern: "plain",
  ownedPandas: ["classic"], panda: "classic",
  settings: { music, sound, vibrate, confirm, largeSym, reduced, customPanda },
  streak: 0, lastNightly: "YYYY-M-D",
  seenTips: { [kind]: true },
  current: { mode, level, moves: [...] },   // the journey position (auto-save)
  skipped: { [level]: true },   // journey levels bought past for 50 coins
  endlessBest: 0
}
```

- **Two stores, newest wins.** The save lives under `localStorage` key
  `"lanternTumble.save.v1"` and is mirrored to `sessionStorage` key
  `"lanternTumble.save.v1.mirror"`. `loadSave()` reads both and keeps
  whichever has the higher `savedAt`, so a stale `localStorage` value can
  never undo a purchase the mirror already recorded — and if `localStorage`
  is blocked (private mode, quota) the mirror still restores the balance
  across a reload. `saveSave()` writes both and swallows storage errors.
- **Every field is validated on the way in** (`sanitizeSave`): coins and
  bamboo are clamped to non-negative integers, `ownedShapes` /
  `ownedPatterns` / `ownedPandas` must be arrays of strings, and the
  selected shape/pattern/panda must be one the player actually owns.
  A save with `coins:"80"` or `coins:null` is repaired, never passed
  through into the shop.
- **The self-tests must never destroy the real save.** Self-tests 8–10
  stash both stores, poke a scratch payload, and put the real save back.
- `persistProgress()` writes `SAVE.current` after every committed move - but
  **only in journey mode** (§11): the nightly and the endless must not steal
  the player's journey position.
- Runtime state `G`: `level`, `mode`, `state`, `startState`, `solution`,
  `params`, `undoStack`, `history`, `moves`, `helpersUsed`, `spareUsed`,
  `pendingConfirm`, `animBusy`, `animSpeed`, `hovered`, `focusId`, `focusIdx`,
  `pregen`, `tooltipShown`, `animRoll`, `animBump`, `rollData`.
- **Star rating:** 3 stars if `G.helpersUsed === 0`, 2 if ≤ 2, else 1.
  `helpersUsed` is reset in `loadLevel`.
- **Win reward (bamboo):** see §7a — the curve, the lucky levels and the
  half reward for a level you already cleared.

---

## 7a. The bamboo economy

Bamboo is the level reward; the shop is paid in coins; the shop's Exchange
panel converts at 10 bamboo = 1 coin. So the reward curve decides how fast
the catalogue (~460 coins) can be bought.

**The curve** — `BAMBOO_BLOCKS`, one entry per block of five levels:

| 1–5 | 25 | | 6–10 | 21 |
| 11–15 | 18 | | 16–20 | 15 |
| 21–25 | 13 | | 26–30 | 11 |
| 31–35 | 9 | | 36–40 | 8 |
| 41–45 | 7 | | 46–50 | 6 |
| 51–55 | 5 | | 56–60 | 4 |
| 61–65 | 3 | | 66–200 | 3 |

The first five levels pay the same, and every block of five after that pays
less than the one before it, until the reward bottoms out at 3 bamboo (a
strictly falling integer curve cannot go below that and still be worth
playing). The floor is reached at level 61 and holds for the remaining 140
levels — 28 more blocks of five at 3 bamboo each.

**Lucky levels** — past level 10 a level may pay **10 bamboo extra**. The
luck is rolled from a deterministic hash of the level number
(`luckyRoll`), so a level keeps its luck every time it is played and
restarting cannot re-roll it. `luckyLevels()` walks levels 11–200 and
never marks two levels less than **five apart**, so a lucky level can never
appear more than once in any five levels. At the current odds (0.15)
nineteen of the 190 levels are lucky.

**Half reward** — clearing a level you already cleared pays **half**
(`Math.floor`). `levelDone(mode, level)` answers "was this cleared
before?" from `SAVE.stars` (journey), `SAVE.lastNightly` (the nightly
level is cleared once a day) or `SAVE.endlessBest` (endless).

**Restarting** — restarting a level you have **not** cleared yet costs
**25 coins**; restarting one you already cleared is **free** (but pays half
again). The charge is never silent: `requestRestart()` opens the
`restartDlg` confirm dialog first, and a player who cannot afford it is
told so and nothing is charged. The cost only applies once a move has been
made — before that there is nothing to restart. Every restart entry point
(`btnRestart`, `pauseRestart`, `stuckRestart`, `winReplay`) goes
through `requestRestart()`.

**Skipping a level — 50 coins** (`SKIP_COST` in `src/engine/economy.js`).
A level that blocks the journey can be bought past: the player pays 50
coins, the level is remembered in `SAVE.skipped`, the frontier moves on by
one and the next level opens immediately. The charge is never silent — the
`skipDlg` confirm dialog asks first, and a player who cannot afford it is
told so and nothing is charged. A skipped level is **not** a cleared level:
no stars, no bamboo, and it can still be played later (and then pays the
full reward). The skip is on offer from three places: the journey map
("stuck?" panel), the pause menu and the stuck dialog — the last two only
while the player is standing on the level that blocks the journey.

**Why 50 coins** (the price was reviewed against the economy — see
`PROGRESS_GATE_PLAN.md` §7). A full 200-level playthrough earns 1320 bamboo =
**132 coins**, and 144 coins is the most a player can ever hold (132 earned
plus 12 from the starting bamboo). At 500 the skip was *unreachable* — 3.8
playthroughs, 3.5× the lifetime ceiling. At 50 it is affordable from around
level 30, costs twice the 25-coin restart, and stays a real sacrifice: at
most two skips are ever affordable in a lifetime. A unit test guards the
band.

**The numbers:** a full 200-level playthrough is worth 1130 bamboo of base
reward plus 190 bamboo of luck = **1320 bamboo ≈ 132 coins**, against
~265 coins under the old flat 25-per-level curve. Buying the whole
catalogue (~460 coins) is now a four-playthrough goal instead of a
two-playthrough one.

---

## 8. Rendering (v2 Phaser scene; legacy canvas notes below)

> **v2 note:** the canvas-2D renderer described in this section was replaced at
> cutover by the Phaser 4.3 scene in `src/render/GameScene.js`, the
> `MotionDirector` in `src/render/motion.js` and the 2× texture baker in
> `src/render/textures.js`. The geometry, layout bands, hex maths, direction
> cues (bold arrow, dashed path preview with blocker ✖, NEXT ring), mat row,
> progress dots and reduced-motion behaviour were all ported. Textures are
> baked once at boot (not per frame), FX are tweened game objects, and the
> scene keeps its 11 layers (static scenery at the back, props/mats/troupes/
> previews in the middle, FX and ambient light at the front). Phaser 4
> camera-wide external filters must not be used under headless SwiftShader
> (they blank the scene) — use drawn overlays and per-object effects. The rest
> of this section describes the legacy renderer whose maths and art the v2
> baker preserves; consult `src/render/*` for current code.

Canvas `#game`, DPR-aware resize in `resizeCanvas()`. All geometry goes
through `hexToPixel` / `pixelToHex`.

**The scenery is baked.** The sky, the water, the meadow and the hillside
never change while a level is being played, so they are drawn once into an
offscreen canvas (`bakeBackground()`) and blitted every frame. Only the
lanterns, the fireflies, the obstacles, the troupes, the mats and the
effects are painted per frame. The bake is keyed on the canvas size, the
level, the grid and `R`, so a resize or a new level re-bakes it and nothing
else does. A bake costs ~1 ms; the frame rate is a steady 60 fps even on a
busy late level. **If you add scenery, put it in the bake** - drawing it
per frame would cost far more than the whole rest of the frame.

**Lighting.** The scene is lit from the river: the lanterns throw a warm
radial glow on the water, a warm gradient falls down over the meadow, the
crest of the hill catches a rim of light and the corners fall away into a
vignette. The lanterns themselves glow from the inside (a radial gradient
from a hot centre), have a wooden cap and foot, a tassel and paper ribs.
Each hex has its own shade, a soft centre highlight and a few blades of
grass; the grass tufts, bamboo and flowers are placed with a deterministic
hash (`hash01`) so they stay put between frames instead of shimmering.
**Fireflies** drift over the meadow - the only moving part of the scenery,
and they use a pre-rendered sprite so they stay cheap.

**Hex geometry** — pointy-top, odd-r offset. `R` is the circumradius;
`hexW = sqrt(3)·R` (column pitch), `hexH = 2·R`, row pitch `1.5·R`.
`hexToPixel(q,r) = [originX + (q + (r&1 ? .5 : 0))·hexW, originY + r·1.5·R]`.
`pixelToHex` does the inverse through proper cube rounding, so hit-testing
matches the drawing exactly. The six hex directions are exact pixel angles:
`DIR_ANGLE[dir] = -dir · 60°`.

**Layout** (`resizeCanvas` → `layout`): the canvas is split into three bands —
the **river** (top, 34–78 px), the **meadow** (middle) and the **tea mats**
(bottom, 40–94 px). `R` is chosen so the grid fits the meadow band in both axes
(`R = min(availH/spanH, availW/spanW)`, clamped to 6–64) and the meadow can
never reach the mat row. Everything drawn in the meadow is scaled from `R`:
panda scale `R/21`, rocks and gates `R/22`, arrows and dots scale with `R`
too.

The canvas is absolutely positioned inside `#stageWrap`, and a
`ResizeObserver` on that wrapper re-runs `resizeCanvas()`. Without both, the
canvas keeps a stale pixel size after an orientation change and overflows the
screen.

**Screen layouts:** the game screen is a flex column on phones. At ≥900 px it
becomes a grid (`gameTop` full width, side panel left, board right); at
≤560 px tall and ≥620 px wide (landscape phone) it becomes a two-column grid
(board left, side panel right) so the board keeps its height.

**Draw order in `render()`:** the scenery is **blitted** from the baked
background (sky → water → meadow → hillside → vignette), then
`drawRiverLights` (the lanterns floating in the water) → `drawFireflies` →
`drawObstacles` (rocks, gates) → `drawTroupes` → `drawPreview` →
`drawMats` → `drawProgress` → confirm arrow → `drawAnim`.

**Direction cues (the important ones):**
- `drawDirArrow` draws a **bold arrow in the troupe's colour with a dark
  outline**, starting just past the head panda and pointing along the exact
  travel direction.
- `drawPreview` runs while a troupe is hovered or keyboard-focused: a dashed
  gold line along the path it would take, a gold ring on the cell it would
  stop on, a **red ✖ on the blocker** if it is blocked, and a gold ring on the
  mat it would land on.
- The river marks the front lantern with a gold dashed ring and the label
  **NEXT**; the HUD chip "Next lantern" names its colour.

**Mats** are laid out from `layout.matSlot` / `layout.matRowX` so the row is
centred and always fits the canvas width, including the 5th spare mat. Each mat
shows `size * 2` capacity dots (filled = lanterns caught) and the troupe's
panda; an empty mat reads "free".

**Progress**: a row of 12 gold dots under the mats shows the fraction of the
level's lanterns already fed (`G.startState` gives the total).

Drawing is procedural (no sprite assets except the title/win hero image):
`drawPanda` (plus `drawPandaAccessory` for the shop panda designs),
`drawLantern` (round / petal / diamond / crescent / fish / star, plus the
colour symbol, drawn large when `largeSym` is on), `drawMat` (the weave comes
from `SAVE.pattern`).

The render loop is continuous rAF (for the panda bobbing) and stops when the
game screen is not active or the tab is hidden.

---

## 9. Input & interaction (semantics preserved in v2)

> **v2 note:** interaction now goes through `GameScene` (Phaser pointer events
> on the board, real DOM pointer/keyboard handlers for buttons and dialogs) and
> `GameSession.tryMove()`. All of the legacy semantics below still hold and
> are covered by the ported suites: one tap is enough on touch (pressed troupe
> remembered across drift), busy gate during choreography, confirm mode,
> keyboard arrows/Tab/Enter/U/H/P/Esc/R, blocked taps show a bump + toast with
> no undo entry. `GameSession` methods are the equivalent of the legacy
> `requestMove`/`commitMove`/`checkEnd` flow; `MotionDirector` owns the
> animation timeline (`session.animBusy` is the busy gate).

- **Pointer:** `pointerdown` records the troupe under the cursor
  (`G.hovered`) **and remembers the press** in a module-level `press`
  (`{pid, tid, touch}`). `pointerup` then calls `requestMove(id)`.
  `pointermove` (no button) updates the hover so the preview follows.
- **One tap is enough on a phone.** On touch the troupe that was *pressed*
  is the one that moves, even if the finger drifts a few pixels before it
  lifts (a real thumb always drifts a little). On a mouse the release must
  still land on the same troupe, so a drag cannot fire a move by accident.
  The board sets `touch-action:none` and swallows `contextmenu`, so the
  browser cannot steal the gesture for scrolling, zooming or a long-press
  menu. `pointercancel` clears the press.
- **Restart:** `loadLevel(level, mode, fresh)` takes a third argument.
  With `fresh` the saved move list for that level is **dropped** instead of
  replayed — otherwise Restart reloads the level and then re-plays the moves
  you had already made, so it looks like nothing happened. Every restart
  entry point (`btnRestart`, `pauseRestart`, `stuckRestart`, `winReplay`)
  passes `fresh = true`; only `btnPlay` (continue) resumes.
- **Keyboard:** arrows / `Tab` cycle `G.focusId` through the awake troupes;
  `Enter` sends the focused troupe; `u` / `Ctrl+Z` undo; `h` hint;
  `p` / `Esc` pause.
- **Confirm mode** (`SAVE.settings.confirm`): the first tap draws a dashed
  preview arrow; the second tap commits (`G.pendingConfirm`).
- **`commitMove` guards:** win/stuck states, **`G.animBusy`** (input is
  ignored while an animation plays), sleepy troupes, no free mat, blocked
  troupes (bump only, no undo entry). Successful moves push an undo snapshot
  *before* applying, append to `G.history` and persist progress.
- **Animation:** `animate(events, after)` sets `G.animBusy = true` and plays
  the events in order through `playEvent`. Each event uses one `setInterval`
  that **must be cleared** — `playEvent` has a `step(ms, fn)` helper that does
  this. Durations halve when there are >6 events (`animSpeed = 2`) and drop to
  60 ms when `reduced` motion is on.
- **Roll animation:** `commitMove` records the troupe's start and end pixels in
  `G.rollData`; the `roll` event turns it into `G.animRoll`, and `drawAnim`
  draws the panda arcing from the meadow to the mat (the mat's panda is hidden
  while it is in flight). The `bump` event sets `G.animBump`, which shakes the
  troupe in place.
- **`checkEnd`** runs after the animation: win → `onWin()`; stuck →
  `showStuck()`; otherwise tooltip check.

---

## 10. Audio

`AudioSys` is a pure Web Audio synth — no audio files. `init()`/`resume()`
must be called from a user gesture (every `on()` handler and the canvas
handlers do this). `tone(freq, dur, type, vol)`, `chime(index)` (pentatonic
ladder), `pluck`, `pad`, `whoosh`, `boop`, `cheer`, `win`, and a background
music loop gated by `SAVE.settings.music`; SFX gated by
`SAVE.settings.sound`.

**Two buses, one switch each.** `applySettings()` sets `musicGain.gain`
and `sfxGain.gain` from the settings, and the settings checkboxes call it
through `bindSet`, so flipping a switch mutes the note that is *already
playing* — not just the next one. `tone()` also returns early when
`SAVE.settings.sound` is off, which matters because `playEvent` calls
`AudioSys.tone()` directly for the land / reveal / gateOpen / sleepy
events — those bypass `chime()` and would otherwise keep making noise
after the player switched sound effects off.

---

## 11. Modes, helpers, shop, settings

- **Journey:** `loadLevel(level, "journey")`. Winning sets
  `SAVE.unlocked = max(unlocked, level + 1)`. The map shows 20 panels of 10
  nodes; locked nodes are disabled.
- **The journey gate.** `SAVE.unlocked` is the **frontier** — the highest
  journey level the player may open — and it only moves forward when a level
  is cleared or skipped. A journey level L is therefore open iff
  `L <= SAVE.unlocked`, and every level below the frontier has been
  finished. The gate has a single choke point: `loadLevel()` in
  `src/main.js`, so the map, the HUD arrows, the win dialog, the mode bar
  and the `?level=N` deep link all obey it (a deep link to a locked level is
  clamped to the frontier and says so). The HUD **next** arrow is enabled
  only when `level + 1 <= frontier`; **prev** stays available, because a
  finished level may be replayed. The map marks the frontier node "next up",
  cleared nodes with their stars and bought-past nodes as *skipped*.
  **Nightly** and **Endless** are not gated: they are separate ladders with
  no level list to skip through.
- **Nightly:** `loadLevel(dailyNumber(), "nightly")` — one level drawn from the
  whole 200-level journey by the calendar hash. Winning once per calendar
  day updates `SAVE.streak`.
- **Endless:** unlocked at level 21; the start level is
  `min(200, 21 + ((SAVE.endlessBest || 0) % 180))` — the endless ladder cycles
  the journey's levels 21–200.
- **Only the journey owns the saved position.** `SAVE.current` is where the
  player is in the journey; `persistProgress()` writes it **only** in journey
  mode, so the nightly and the endless can never steal it.
  `journeyContinueLevel()` is the answer to "where does the player go
  next": the journey level they were last on, or the next unlocked one. The
  title screen's **Play** and the nightly win's **Continue journey** button
  both use it, so finishing a nightly drops you straight back onto the main
  path instead of into a dead end. In nightly mode the win button is
  labelled **Continue journey** and the dialog says which level you are
  continuing at.
- **Helpers** (HUD buttons `hUndo`/`hSpare`/`hWhistle`/`hHint`; each use
  increments `G.helpersUsed`, which costs a star):
  - *Spare mat* — adds a 5th empty mat (once per level) and re-flows the mat
    row. `addSpareMat(state)` also recomputes `state.status`, so opening a
    mat on a board that was flagged `"stuck"` makes it playable again.
  - *Whistle* — **wakes every sleepy troupe** (pushes an undo entry first).
  - *Hint* — highlights the next troupe to send for 2.5 s. It first tries
    `solutionHint()` (exact: replays `G.solution` and compares the state), then
    the worker solver, then falls back to "any movable troupe". A hint costs one
    helper and one star; it is refunded only when no hint is possible.
- **Restart** — restarting a level you have **not** cleared yet costs **25
  coins**; restarting one you already cleared is free (but pays half the
  bamboo again). The charge is never silent: the `restartDlg` confirm
  dialog asks first, and a player who cannot afford it is told so and is
  not charged. See §7a.
- **Shop** (`showShop`): helpers ×1 for coins (spare 8, whistle 10, hint
  8), plus `SHAPES`, `PATTERNS` and `PANDAS` cosmetics.
  - **Two currencies.** Levels pay **bamboo**; the shop takes **coins**. The
    shop's Exchange panel converts at **10 bamboo = 1 coin** (buttons for
    1, 10 and "All"; "All" keeps the remainder under 10 bamboo). Prices are
    set so the whole catalogue costs ~460 coins while one 200-level
    playthrough earns only ~132 — you cannot buy everything on the way
    through, so the shop is a long-term goal.
  - **Every row carries a drawn preview** (`canvas.shopIcon`, 76×58 CSS px at
    device resolution): the helpers get bespoke icons (a mat with a gold **+**,
    a whistle with sound arcs, a panda with a gold pointing arrow), lantern
    shapes are drawn by the real `drawLantern`, mat weaves by the real
    `drawMat` — so the preview is the artwork you actually get.
  - A row shows a name, a sub-line ("In use now" / "Owned" / "Not owned yet")
    and a button: **In use ✓** (disabled), **Equip** (already owned, free —
    owned items can be re-selected), or the price in coins (a CSS-drawn
    `.coin` disc, not an emoji, so it renders the same everywhere).
  - Buying owns **and** equips the item, and **spends coins, not bamboo**.
    The shop remembers the screen it was opened from (`shopBackTo`) and Back
    returns there.
- **Panda designs** (`PANDAS`, drawn by `drawPandaAccessory`): five pandas —
  classic, bamboo hat, bow, star badge and lantern charm. They are sold in the
  shop's **Pandas** panel, previewed with the real panda drawing, and
  `SAVE.panda` picks the one in play (board, mats, hint icon and fallback
  hero all use it). A custom `panda.png` (§2) can replace the procedural
  drawing entirely — **Settings → Custom panda artwork** turns it on, and the
  file is only requested when it is enabled, so a missing file never logs an
  error. With custom art the team colour is painted on top of the image, so
  the colour match still reads.

  **Decision:** the folder now contains a `panda.png` (the user's own
  artwork, renamed from `download (copy).png`). It is transparent and reads
  well on the board, but making it the default would make the five shop
  designs unreachable — so the five shop designs stay the default and the
  custom artwork is one toggle away in Settings.
- **Settings** (`showSettings`): toggles bound with `bindSet(id, key, after)`;
  `largeSym` and `reduced` re-render immediately. Reset game → confirm
  dialog → clears `SAVE_KEY` and reloads.
- **Tooltips** (`checkTooltips`): **driven by what is actually on the board**,
  not by level number — the first unseen mechanic present in the level is shown
  (`trio`, `rocks`, `sleepy`, `gates`, `misty`, `twin`).

---

## 12. Testing

Everything runs from the repo root. Node suites use the built-in `node:test`
runner; browser suites use Playwright (installed outside the project here:
`NODE_PATH=/tmp/pwrun/node_modules`). The browser scripts honour `GAME_URL`
(default `http://localhost:8123/`).

### Unit + fixture tests — `npm test`

```bash
npm test      # node --test test/engine.test.mjs test/layout.test.mjs \
              #   test/phase3-unit.test.mjs test/phase4-unit.test.mjs \
              #   test/fixture.test.mjs
```

**44/44 pass (~30 s):**

- `test/engine.test.mjs` — 15 tests: legacy self-tests 1–13 ported to the pure
  engine (a **sample** of the journey — levels 1–20 plus every tenth to 200 —
  generates and wins, determinism, lantern/capacity totals, blocked taps
  no-op, undo snapshot, stuck logic, removal-only-opens-paths, corrupt save
  recovery, coin/purchase round trip, malformed save repair, spare mat
  unstick, bamboo curve, half reward + lucky), plus save/economy fallback
  cases. The frozen fixture covers **every** level, so the sample here only
  keeps the suite fast.
- `test/layout.test.mjs` — 8 tests: layout fit across stack/rail compositions
  (incl. the 5-mat row), responsive sizing, mat slot grids, hex conversion,
  legacy `DIRS` angle quirks.
- `test/phase3-unit.test.mjs` — 8 tests: audio synth buses/mute, economy
  helpers (`dailyNumber`, `journeyContinueLevel`, `endlessStart`,
  `levelDone`, `starsFor`, `restartCharge`), the journey gate
  (`journeyFrontier`, `levelOpen`), the level skip (`skipStatus`,
  `skipCost`, `skipLevel`, `SKIP_COST`) and the `SAVE.skipped` round
  trip, 5-mat layout fit.
- `test/phase4-unit.test.mjs` — 8 tests: 20-item shop catalogue/exchange/buy/
  equip/map model (cleared / skipped / frontier nodes), manifest + SW `CORE`
  coverage (asserts every `src/**/*.js` is precached and `VERSION` matches
  `lantern-tumble-v2-\d+`), PWA plumbing with a fake env.
- `test/fixture.test.mjs` — 5 tests against `test/fixtures/boards.json`
  (200 levels): the fixture covers 1–200; `findLevel` produces byte-identical
  state and solution (`stateSha256`, `solutionSha256`, `solutionLength`);
  every stored solution replays to a win; river lantern totals equal mat
  capacities; and the **difficulty contract** holds (band targets
  0.73/0.70/0.66/0.62, two mats from level 3, ten colours from 141).
  **Legacy parity is over**: the v2.1 rebalance deliberately changed the
  generator, so the frozen snapshot is now the *v2.1* boards instead of the
  legacy ones. The legacy fixture stays in the git history; regenerate the
  current one with `node test/make-fixture.mjs` after any generator change.

### Browser suites

The static server must be running at the repo root:

```bash
python3 -m http.server 8123 &
```

Then, with Playwright available (`NODE_PATH=/tmp/pwrun/node_modules` here):

```bash
node test/smoke.cjs       # 15/15  boot, Phaser 4.3 WebGL, worker, level 1, layers, HUD, resize
node test/phase1.cjs      # 69/69  renderer, input, previews, dialogs, DPR2, phone, cosmetics, complex levels
node test/phase2.cjs      # 50/50  motion/FX director, reveals/gates, win cascade, reduced motion, resize
node test/phase3.cjs      # 64/64  helpers, hint, tooltips, modes, restart, autosave, audio
node test/phase4.cjs      # 106/106 title, map, shop, settings, dialogs, custom panda, PWA/offline, phone, journey gate + level skip
node test/phase5.cjs      # 43/43  perf budget + a11y audit (see below)
node test/e2e.cjs         # 57/57  full port of legacy playwright-e2e.js (see below)
node test/nightly.cjs     # 17/17  plays tonight's nightly to a win by tapping (see below)
node test/persist.cjs     # 3/3    reload persistence, blocked-localStorage mirror, clear reset
node test/mobile.cjs      # 20/20  iPhone 13 + 360×640 touch suite (see below)
node test/sw-update.cjs   # 9/9    update button flow on a temp copy (port 8132)
```

`test/sw-update.cjs` copies only the shipped runtime files (`index.html`,
`styles.css`, `manifest.webmanifest`, `sw.js`, icons, `panda.png`, `src/`,
`vendor/`) into a temp dir served on port 8132 — the project files and the
real SW registration are never touched — then installs the worker, deploys a
new build (`VERSION` → `lantern-tumble-v2-next`), checks the **Update ready**
button appears, taps it and verifies the reload lands on the new build/cache,
with no page errors.

### Phase 5 audit — `test/phase5.cjs`

**43/43 pass.** Two audits in one Playwright suite:

- **Performance:** initial transfer measured from every runtime file served —
  **513.0 KB gzip** (raw 1839.1 KB, 34 files; Phaser 401.1 KB gzip level 9)
  against a ≤ 600 KB budget; Phaser 4.3 WebGL + worker active; 11 scene
  layers; title boot 404 ms headless; level 1 `genMs=3` / wall 1511 ms;
  level 61 8×11 board all views match state; rebuild 5.2 ms; preview sync
  0.04 ms/frame; synthetic pointer input→animation-start latency samples
  1.50/2.30/8.50 ms, p95 8.50 ms (< 50 ms target); rAF ~10 fps informational
  under headless SwiftShader (not a hardware 60 fps claim); DPR3 phone capped
  at 2× canvas 780×1688.
- **Accessibility:** `lang`/title/viewport (zoom allowed)/theme, unique IDs,
  6 labelled screens, single `h1` on title, 6 modals `role=dialog` +
  `aria-modal` + labelledby, 7 labelled checkboxes, live regions
  (toast/ariaLive/HUD), `:focus-visible` rule + `<noscript>`, no `<img>`;
  Tab → `btnPlay` shows the focus-visible ring and Enter starts the game;
  P pauses with focus on `pauseResume`, Escape closes; map 100 labelled
  nodes; shop 20 hidden preview canvases + labelled Buy/Equip/In-use buttons
  + exchange labels; how-canvas `role=img` + label + headings; settings 7
  labelled; final sweep all buttons named, all canvases hidden or role=img,
  modals valid, IDs unique; contrast worst 6.32:1 across 12 pairs (≥ 4.5);
  mobile title buttons ≥ 44 px, shop buttons ≥ 44×44 named with no overflow,
  back ≥ 44, checkboxes 22×22 inside ≥ 44 rows, HUD/helper/mode/prev-next
  controls ≥ 24, canvas 390×844, zero errors.

A11y/touch fixes made for this audit: `.btn.small` and small buttons in
screens/modals raised to 44 px min-height, shop row buttons min-width 44 px,
shop preview canvases `aria-hidden`, shop/exchange buttons given explicit
`aria-label`s, reset dialog focuses `resetNo`, `#howCanvas` and the stage
canvas got `role="img"`.

### Legacy e2e port — `test/e2e.cjs`

Headless Chromium port of legacy `playwright-e2e.js` (56 PASS, zero page
errors): title → Play via real pointer taps, solve level 1 / win / undo /
win→quit, WebGL 11-layer scene + views populated, replay of a cleared level
is free + half bamboo + half-reward text, map/shop (20 painted previews, 5
pandas, buys, settings, how diagram, back), hint + spare (5 mats, layout fit,
pause), audio synth node gating (on > 0, off === 0, music/SFX gains 0),
restart dialog 25 coins / charge / reset / refusal toast, shop exchange
1/10/All + coin buy + refusal + catalogue (460) > journey coins (93),
spare-mat unstick via state surgery + scene level re-emit + engine
`movableIds` real tap, nightly simulated win preserves journey + Continue
journey, reload purchase/coin/bamboo/exchange persistence, damaged save
repair.

### Nightly playthrough — `test/nightly.cjs`

**17/17 PASS.** Opens tonight's nightly level with the real **Nightly
Lantern** button and taps every troupe of the solution with the mouse,
waiting for each move (`waitIdle`) and dismissing any tooltip modal before
each tap. Checks pointerup count matches, win checks (title `/nightly/i`,
`winNext` `/continue/i` and naming the journey level, 3 stars, bamboo reward,
`lastNightly` today, streak 1, journey preserved), and Continue journey
returns to the journey level and hides the win dialog.

### Persistence — `test/persist.cjs`

**3/3 PASS.** Unknown `?test=1` query does not wipe a save; with
`localStorage` blocked the `sessionStorage` mirror restores a purchase;
clearing both stores resets the balance.

### Mobile — `test/mobile.cjs`

**20/20 PASS** on an emulated iPhone 13 (390×664, DPR 3, touch) and a 360×640
DPR 2 small phone: shop 20 rows / 0 blank / no overflow / buttons ≥ 44×44;
buy + equip star panda by real tap; `panda.png` fetch + Custom panda toggle
tap + `hasCustomPandaImage`; checkbox 22×22; board custom texture keys +
team scarf sampled on the baked texture canvas (256 scarf px); touchscreen
tap; CDP raw instant tap + drift tap; hint focus; landscape 844×390 fit;
pause → quit → shop; small phone previews / 44 px / board fit. Screenshots
land in `/tmp/v2-phase5-mobile*.png`.

### Difficulty playtest — `test/playtest.mjs`

Pure-Node port of legacy `playtest.js` (no browser; imports the v2 engine):
`findLevel`, `applyMove`, `movableIds`, `cloneState`, `mulberry32` and the
same bot algorithm, band targets, output table and bands. It also validates
that all 200 stored solutions replay to a win and exits 1 on any unsolved
level.

```bash
node test/playtest.mjs [fromLevel] [toLevel] [runs]   # default 1 200 24
```

Full run: **solvable 200/200**; the band table matches §6 — every band from
level 11 up is at least 25 % harder than v2.0 and the journey as a whole is
33 % harder.

### Physical iPhone test — 2027-01-01

Verified on a physical iPhone (iOS 18.7, 430×932 pt, DPR 3, Apple GPU, 4
cores) over trusted HTTPS (Tailscale certificate) using a temporary
instrumented copy of commit `12bab7e`: game code identical, only a telemetry
script tag in `index.html` and a unique SW cache name + harness entry in
`sw.js`; the repo was untouched. Tailscale serve was removed after the test;
raw telemetry stayed on the test machine (`/tmp/phone-test/reports.jsonl`, not
shipped).

- **Install:** launched from the Home Screen icon in standalone
  (`navigator.standalone = true`, `display-mode = standalone`, viewport
  430×873 vs 430×751 in Safari), manifest served as
  `application/manifest+json`, Chromium `Page.getInstallabilityErrors` =
  `[]`, SW active with all 37 test cache entries (36 shipped + harness).
  Canvas capped at 2× (860×1746).
- **Offline:** Airplane-Mode launch served from the SW cache
  (`offlineBoot=true`, 09:51:56Z); level 70 loaded with `worker=true`,
  `sceneReady=true`, WebGL, and 7 moves were made offline (status
  `playing`); queued offline reports flushed after reconnect
  (09:53:01–02Z).
- **Frame rate (level 70, 8×11 board):** idle 5 s **60.1 fps** (301 frames,
  p50/p95 17 ms, max 17 ms, 0 frames > 20 ms); playing moves 8 s **60.1 fps**
  (481 frames, p50/p95 17 ms, p99 20 ms, max 31 ms, 0 frames > 33 ms); Phaser
  `loop.actualFps` 60.9–61.0; level generation 33–38 ms. The offline run also
  measured 60.1 fps idle/moves (p99 22 ms, max 30 ms, 0 frames > 33 ms), and
  Chrome iOS in browser mode measured 60.1 fps too.

---

## 13. Bugs found and fixed in this pass (legacy — historical)

> These entries record fixes made to the legacy build before the v2 cutover.
> They are retained for context; the same behaviours are guarded by the v2
> suites in §12 (`engine`, `phase1`–`phase5`, `e2e`, `nightly`, `persist`,
> `mobile`). The legacy single-file `index.html` no longer exists.

These were all live bugs, not cosmetic:

1. **Broken hex geometry.** Rows were spaced at `0.75 · hexH` while the hexes
   were drawn `0.866 · hexW` wide — the board overlapped vertically and had
   wide gaps horizontally. Now a correct pointy-top grid with exact cube
   rounding for hit-testing.
2. **The meadow overlapped the river and the mats**, and the mats were laid out
   with a fixed 5-slot pitch, so the 5th (spare) mat fell off the screen. The
   layout now reserves a river band and a mat band and sizes the grid to fit.
3. **Animation timers were never cleared.** Every event's `setInterval` kept
   firing, so the event chain re-ran forever — `checkEnd`/`onWin` ran hundreds
   of times per move (the win dialog re-opened itself after being closed, the
   win sound looped). `playEvent` now uses a `step()` helper that clears its
   timer.
4. **Input was not gated during animations**, so fast taps stacked moves and
   corrupted the undo stack. `requestMove`/`commitMove` now bail out while
   `G.animBusy`.
5. **The level generator almost never produced a level.** `buildRiver` pushed
   random colours into a single FIFO river, so the front lantern usually
   matched no mat and the level deadlocked — `findLevel` silently fell back to
   `handLevel1()`, so ~85 % of the 100 journey levels were the same 5×5 board
   and **no late mechanic ever appeared**. The river is now built as one
   capacity block per troupe in a legal departure order and verified by replay.
6. **The Web Worker never started** (`startWorker()` was never called) and its
   source was missing `matsCap`, `occSet`, `blockedWith`, `movableIds`,
   `countMovable`, `emptyCells`, so generation always ran on the main thread
   and froze the UI. Both fixed; level generation now takes ~25–250 ms
   off-thread.
7. **The whistle did not match its name** — it silently moved an arbitrary
   troupe to a mat. It now wakes every sleepy troupe, as the tooltip says.
8. **Hints were free** (refunded on success) and did not affect the star
   rating, which made the shop pointless. A hint now costs a helper and a star.
9. **Tooltips fired on level numbers that did not match the mechanics** (rocks
   appear at level 21, but the rock tip fired at level 11; the trio tip had no
   `TIPS` entry at all). Tips are now detected from the board contents.
10. **The `?test=1` self-test page froze the browser** for over a minute
    because the tests ran synchronously over all 100 levels. With the
    generator fixed the whole suite now finishes in ~9 s.
11. **The star lantern was invisible.** The `star` branch of `drawLantern`
    built its path but never filled or stroked it, so the 80-bamboo star
    lantern drew nothing at all in the river.
12. **Four of the six lantern shapes were the same picture.** `petal`,
    `diamond` and `fish` fell through to the default ellipse, so the shop
    sold three shapes that did not exist. All six now have their own
    silhouette — blossom, faceted rhombus, fish — drawn by the same
    `drawLantern` the game uses.
13. **The gold weave was never drawn.** `drawMat` implemented
    plain/check/stripe/dot/ring but not `gold`, so the 70-bamboo mat looked
    identical to the free one. `gold` now draws gold chevrons with a gold
    trim, `plain` got a visible weave texture, and `check` became an actual
    checkerboard.
14. **The shop had no artwork and no way back.** Rows were a name and a
    button, and an owned item could not be re-selected — the button was
    disabled, so a shape could be bought but never changed. Every row now
    has a drawn preview, owned items can be equipped for free, and the
    button reads **In use ✓ / Equip / price**.
15. **Coming back from the shop left the game frozen.** `showScreen` stopped
    the render loop but never restarted it, so a level opened from the shop
    returned with a dead board. `showScreen` now restarts the loop, and Back
    returns to the screen the shop was opened from (`shopBackTo`).
16. **The icon maker was half-broken.** It downloaded through a detached
    `<a>` element (which Safari and Firefox ignore), fell over silently when
    the artwork file was missing — the buttons then only alerted "Artwork not
    loaded yet" — and never showed what it was about to produce. It now finds
    `hero.png` on its own, accepts a dropped or picked file, previews every
    icon it can produce and downloads through a Blob URL with the link
    attached to the page.
17. **The icon maker could not reach the game's pandas.** It now loads
    `index.html` in a hidden frame and asks the game to draw them
    (`pandaVariants()` / `pandaPortrait()`), so the exported artwork is the
    real panda instead of a copy that can drift.
18. **Probing for `panda.png` logged a 404.** A missing optional file is a
    console error, which the e2e treats as a failure, so the file is only
    requested when the player turns on **Settings → Custom panda artwork**.
19. **The settings checkboxes were 13 px targets.** A bare `<input type="checkbox">`
    renders about 13 px square — a coin on a phone screen. They are now
    24 px with `accent-color`, and the whole settings row is a tap target
    because the input sits inside its `<label>`.
20. **The shop buttons were 38 px tall,** under the 44 px touch guideline,
    so buying an item on a phone was fiddly. They are now 44 px.

## 13a. Bugs found and fixed in the coin / input pass

These four were live bugs reported from play:

21. **Sound kept playing with every sound option unchecked.** `chime`,
    `whoosh`, `boop`, `cheer` and `win` each checked `SAVE.settings.sound`,
    but `playEvent` calls `AudioSys.tone()` **directly** for the land,
    reveal, gateOpen, sleepy and stuck events — so every move still made
    a thud. `tone()` now returns early when sound effects are off, and
    `applySettings()` mutes the music and SFX buses the moment a switch is
    flipped (including the note that is already playing).
22. **Restart did nothing.** `loadLevel` replayed `SAVE.current.moves` for
    the level being loaded, so Restart restored the exact position you
    were already in — the board came back unchanged. `loadLevel` now takes
    a `fresh` flag; the restart entry points drop the saved moves instead
    of replaying them.
23. **Mobile needed a long press.** `pointerup` only fired the move if
    `G.hovered` still matched, and a mobile tap can lose that to a
    `pointercancel` or to the finger drifting off the hex. The press is now
    remembered, and on touch the troupe that was pressed is the one that
    moves. The board also takes `touch-action:none` and swallows the
    long-press context menu.
24. **The shop had only one currency.** Bamboo is now the level reward
    and coins are what the shop takes, converted at 10 bamboo = 1 coin in
    the shop's Exchange panel. Shop prices were re-set so the whole
    catalogue costs far more than one playthrough earns.

---

## 13b. Bugs found and fixed in the spare-mat pass

25. **The spare mat could not be used when space ran out.** `useSpareMat()`
    pushed the new mat onto `G.state.mats` but left `G.state.status` alone.
    A board where every mat is busy is flagged `"stuck"`, and
    `commitMove()` starts with
    `if(!G.state||G.state.status==="win"||G.state.status==="stuck"||G.animBusy)return;`
    - so the stale status rejected **every** move: the mat appeared, and
    nothing could be sent to it. The mat now goes through
    `addSpareMat(state)`, which pushes the empty mat **and** recomputes the
    status with `computeStatus(state)`, so the board flips back to
    `"playing"`. Watch out for this pattern elsewhere: any state change that
    can make a stuck board playable has to re-evaluate `status`, because the
    status is a gate, not just a label.

---

## 13c. Bugs found and fixed in the update-button pass

26. **The "Update ready - tap to refresh" button did nothing.** Three
    separate faults, all on the same path:
    - The button posted `{type:"SKIP_WAITING"}` to the active worker, but
      `sw.js` had **no `message` listener** — the message was dropped.
    - Even a handled message would not have helped: nothing ever reloaded
      the page, and the reload is what actually swaps the old code out. The
      page now reloads on `controllerchange` (and as a fallback on a timer).
    - The button often never appeared at all. The old detection waited for
      the worker to report `"installed"`, a state that can slip past before
      the page gets to look at it, and the browser re-used the **cached**
      `sw.js` instead of fetching the new one, so the update was never
      found.

    The button now works like this: `showUpdate()` is called when a
    *different* worker takes over (`controllerchange`) or when one is
    waiting to take over (`"installed"` / `reg.waiting`); the tap sends
    `SKIP_WAITING` (handled by `sw.js` now) and then refreshes the page;
    and `registration.update()` — which bypasses the HTTP cache — is called
    on load and whenever the app comes back to the foreground, so a changed
    `sw.js` is always noticed.

---

## 13d. Bugs found and fixed in the nightly pass

27. **Finishing the Nightly Lantern trapped the player off the main path.**
    Two faults on the same path:
    - `persistProgress()` wrote `SAVE.current = {mode: G.mode, ...}` for
      *every* mode, so the first move in the nightly overwrote the journey
      position with `{mode: "nightly", level: 31}`. The title screen's
      **Play** button then re-entered the nightly instead of the journey,
      and the journey level the player was on was lost.
    - The win dialog's **Next level** button did `showScreen("titleScreen")`
      in nightly mode - a dead end that, combined with the first fault,
      dumped the player back into the nightly.

    Now `persistProgress()` only records journey progress, the win button
    in nightly mode continues the journey at `journeyContinueLevel()` (and
    says so - **Continue journey**, plus "Your journey continues at level
    N." in the dialog), and the title screen's **Play** always resumes the
    journey. The endless mode keeps its own in-run chain (**Next level**
    goes to the next endless level) and no longer steals the journey
    position either.

    The whole nightly path is now covered end to end: `test/nightly.cjs`
    plays tonight's nightly level to a win **by tapping** the troupes on
    the board and checks the dialog, the reward and the way back onto the
    journey (§12).

---

## 14. Known quirks and tech debt

1. **Engine modules are imported directly by the module worker** (`src/engine/worker.js` imports `./generator.js` and `./solver.js`). There is no `fns` mirror list any more — new engine code used by the worker simply needs to be imported/exported like any ES module.
2. **The misty-reveal threshold is `> 4`** and now lives in one place (`src/engine/generator.js`); the renderer no longer duplicates it.
3. **Phaser 4 camera-wide external filters** (`cameras.main.filters.external.*`) blank the scene under headless Chromium + SwiftShader. Avoid them; use drawn overlays and per-object effects (object-level internal glow works).
4. **`endlessBest` semantics:** `winNext` in endless goes to `G.level + 1` regardless of best; the boot formula is a restart heuristic, not a true "continue". The endless run is not resumable at all — only the journey writes `SAVE.current` (§11), so leaving an endless run and coming back drops you on the journey.
5. **Service worker versioning:** bump `VERSION` in `sw.js` whenever any shipped runtime file changes, or returning players get the stale cache. Current: `lantern-tumble-v2-5`. `test/phase4-unit.test.mjs` enforces the `lantern-tumble-v2-\d+` pattern and that every `src/**/*.js` is in `CORE`; `test/sw-update.cjs` exercises the update button.
6. **No CI.** Verification is manual: `npm test` plus the browser suites and playtest in §12. Playwright is installed outside the repo here (`NODE_PATH=/tmp/pwrun/node_modules`); browser suites accept `GAME_URL` (default `http://localhost:8123/`).
7. **The generator is playtest-tuned, but the targets are hand-picked.** `bandTarget` / `bandLength` (§6) are chosen by feel — re-run `node test/playtest.mjs 1 100 24` after changing them and compare the band table. The careful bot models a *good* player; the careless bot (still winning ~59 % of late levels) is a stress metric, not a target. **Any change to generator RNG call order breaks the frozen board fixture** (`test/fixture.test.mjs`) — raise it as a deliberate, save-compatible decision and regenerate it with `node test/make-fixture.mjs`.
8. **Headless performance numbers are synthetic.** Under SwiftShader the browser renders ~10 fps; `test/phase5.cjs` therefore measures JS proxies (bundle gzip, genMs, rebuild, preview sync, synthetic pointer→animation-start latency, DPR cap) rather than claiming real 60 fps. The physical-device 60 fps check is done (iPhone: 60.1 fps avg on level 70, p95 17 ms, 0 frames > 33 ms during moves — §12/§16); re-run it on new hardware when available.
9. **Real-device install/offline check done (2027-01-01).** A physical iPhone over trusted HTTPS installed the standalone PWA, booted from the service-worker cache in Airplane Mode, loaded/played level 70 offline (7 moves, worker active) and flushed queued reports on reconnect (§12/§16). Repeat the §16 checklist for new devices/hosts; the automated suites cover the logic headlessly.

---

## 15. Extension cookbook (v2)

### Add a new troupe mechanic

1. Add the flag to the troupe objects in `placeTroupes` and in `levelParams` (`src/engine/generator.js`) when it starts appearing.
2. Handle it in `blockedReason` / `movableIds` / `applyMove` (`src/engine/hex.js`, `src/engine/rules.js`) if it affects movability.
3. Give it motion in `src/render/motion.js` and visuals in `GameScene` / `src/render/textures.js` (bake new textures once at boot).
4. Add a `TIPS` entry in `src/engine/config.js` (or `src/main.js`, where `checkTooltips` lives) and a detection rule.
5. Add an engine test in `test/engine.test.mjs`; if it changes generator RNG order, the parity fixture must be regenerated as a deliberate, versioned decision.
6. If the new code is used by hint/generation, make sure `src/engine/worker.js` imports/exports it (there is no `fns` array any more).

### Add a colour

Add to `COLOURS` (`src/engine/config.js`: `{ id, hex, sym, name }`), raise the colour count in `levelParams`, and make sure the river can hold enough of it. Symbols matter for colour-blind players — use distinct shapes, not just hues. Lantern symbols are baked in `src/render/textures.js`; symbols and palette entries flow to the DOM previews too.

### Add a lantern shape / mat pattern

`SHAPES` / `PATTERNS` entries (`src/engine/config.js`: `{ id, name, cost }`); draw the shape in `src/render/textures.js` / `src/ui/previews.js`, and add the mat pattern art in the texture baker. Both are picked up automatically by the shop model (`src/ui/model.js`). `test/phase4-unit.test.mjs` pins the 20-item catalogue, and `test/e2e.cjs` checks the shop totals — update those assertions if you add items. `SAVE.shape` / `SAVE.pattern` hold the active selection.

### Add a place

Add a name to `PLACES` and a palette to `PLACE_PALETTES` (`src/render/palettes.js`). Places are 10 levels each — update `paletteIndexForLevel` if the count changes; the map groups automatically.

### Tune difficulty

1. Change the **target**: `bandTarget` (how often a careful player should win) and `bandLength` (how many moves a level should take) in `src/engine/generator.js`.
2. Change the **board**: `levelParams` — grid, fill, colours, mats, mechanics. `mats` is read in three places (`base`, `state` and `levelState` in `generateLevel`); all three must agree.
3. Re-measure with `node test/playtest.mjs 1 100 24` and compare the band summary in §6.
4. If a level is still spiky, raise the seed count in `findLevel` rather than hand-editing a single level.
5. Any RNG-affecting change invalidates `test/fixtures/legacy-levels.json` parity — treat it as a deliberate save-compatibility decision and regenerate the fixture from a legacy build.

### Make the river more varied

The river is currently one capacity block per troupe in departure order. To shuffle blocks, shuffle and then **re-verify by replaying the order** — the level must still end in a win or it is discarded.

### Add or change a screen/dialog

Add markup to `index.html` with stable IDs, wire it in `src/main.js` / `src/ui/screens.js`, style it in `styles.css`, and keep it reachable by keyboard (focus on open, Escape closes, 44 px touch targets, `aria-label`s on icon-only controls). `test/phase5.cjs` sweeps for unnamed buttons and invalid dialogs.

---

## 16. Release checklist

- [x] `npm test` — 44/44 node tests pass (~30 s), incl. the 200-level frozen board fixture.
- [x] `node test/smoke.cjs` — 15/15.
- [x] `node test/phase1.cjs` — 69/69.
- [x] `node test/phase2.cjs` — 50/50.
- [x] `node test/phase3.cjs` — 64/64.
- [x] `node test/phase4.cjs` — 106/106.
- [x] `node test/phase5.cjs` — 43/43 perf + a11y audit (initial transfer 513.0 KB gzip ≤ 600 KB; worst contrast 6.32:1; touch targets ≥ 44 px).
- [x] `node test/e2e.cjs` — 57/57, no page errors.
- [x] `node test/nightly.cjs` — 17/17, no page errors (nightly won by tapping).
- [x] `node test/persist.cjs` — 3/3, no page errors.
- [x] `node test/mobile.cjs` — 20/20 on iPhone 13 and 360×640 profiles, no page errors.
- [x] `node test/sw-update.cjs` — 9/9 on a temp runtime copy.
- [x] `node test/playtest.mjs` — 200/200 solvable; band table in §6 matches.
- [x] `v2/` promoted to repo root; legacy files removed; `sw.js` `VERSION` = `lantern-tumble-v2-5`; every `src/**/*.js` in `CORE`.
- [x] README, HANDOFF, RECODE_PLAN updated for v2.
- [x] `download*.png`, `patch.py` — **kept on purpose**, do not delete.
- [x] Real-device check (2027-01-01) — physical iPhone (iOS 18.7, 430×932 pt, DPR 3, Apple GPU, 4 cores) over trusted HTTPS (Tailscale cert; temporary instrumented copy of commit `12bab7e`): installed PWA launched standalone (`navigator.standalone=true`), offline Airplane-Mode launch from the SW cache with level 70 loaded/played offline (7 moves, `worker=true`, WebGL), queued reports flushed on reconnect; **60.1 fps avg** on level 70 both idle and during moves (p95 17 ms, 0 frames > 33 ms in moves), Phaser `actualFps` 60.9–61.0 (details in §12).

---

*End of handoff. If something in this document disagrees with the code, the
code wins — and fix this document.*