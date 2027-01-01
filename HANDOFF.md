# Lantern Tumble — Handoff Document

> **v2 graphics recode (branch `recode/v2-graphics`):** the legacy game below
> is untouched and still the live build. The recode plan and Phaser 4 scaffold
> live in [`RECODE_PLAN.md`](RECODE_PLAN.md) and [`v2/`](v2/README.md).
>
> **Status:** Reworked and verified. The board renders on a correct pointy-top
> hex grid, the travel direction is drawn as a bold arrow on every troupe,
> hovering a troupe previews exactly where it will land, and the game screen
> has a live HUD plus a rewritten, accurate "How to play".
>
> The **late-game difficulty is now playtested and targeted per level**
> (§6 "Difficulty targeting"), and **every shop item has real artwork** — all
> six lantern shapes and all six mat weaves are actually drawn, and the shop
> shows a preview of each item (§11).
>
> Three latent bugs that broke the game were also found and fixed while
> testing — see §13 "Bugs found and fixed in this pass".
>
> **Read this first.** The game is a single ~98 KB `index.html` (1257 lines).
> No build step, no framework, no network calls. Everything below is grounded
> in the current files.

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
# self-tests: http://localhost:8000/?test=1
```

**Deploy:** upload the whole folder to any static host (GitHub Pages, Netlify,
Vercel, itch.io). All paths are relative, so it works from a subfolder.

**Install:** Android/desktop Chrome — tap the Install button on the title screen
(appears when `beforeinstallprompt` fires). iPhone/iPad — Safari → Share → Add
to Home Screen.

**Icons:** `make-icons.html` generates `icon-192.png`, `icon-512.png`,
`icon-maskable-512.png`, `apple-touch-icon.png` and `favicon-32.png` from
`hero.png` (or from any image you drop on it). Those PNGs **are now generated
and shipped** — the manifest points at real files. Re-run the maker whenever
`hero.png` changes.

**Panda artwork:** the same page exports the panda designs as a transparent
`panda.png`. Save it next to `index.html` and switch on **Settings → Custom
panda artwork** and the game draws that panda everywhere.

---

## 3. File inventory

| File | Purpose | Ship it? |
|---|---|---|
| `index.html` | **Everything:** CSS, markup, rules engine, generator, renderer, input, audio, screens, boot, self-tests. | Yes — the game |
| `hero.png` | Mascot artwork shown on title and win screens. If missing, a drawn panda is used automatically. | Yes |
| `icon.svg` | Vector fallback icon. | Yes |
| `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | Generated app icons (from `hero.png` by `make-icons.html`). Referenced by the manifest. | Yes |
| `apple-touch-icon.png`, `favicon-32.png` | Generated iOS home icon and browser tab icon. | Yes |
| `make-icons.html` | Icon + panda artwork maker: live previews, reliable downloads, and a panda-design exporter that reads the game's own drawings. Open it over http. | Optional |
| `manifest.webmanifest` | PWA manifest. Note: **not** `manifest.json`. | Yes |
| `sw.js` | Service worker: versioned cache (`lantern-tumble-v13`), `Promise.allSettled` on cache add so missing optional files don't break install. | Yes |
| `README.md` | Short player-facing readme. | Yes |
| `HANDOFF.md` | This document. | Yes (dev) |
| `playwright-e2e.js` | Playwright end-to-end script (see §12). Needs `playwright` installed. | No (dev) |
| `nightly-test.js` | Playwright script that plays tonight's nightly level to a win **by tapping** the troupes, and checks the win dialog, the reward and the way back onto the journey (see §12). | No (dev) |
| `persist-test.js` | Playwright persistence script: reloads the page and checks that coins, bamboo and purchases survive, that the `?test=1` page does not wipe the save, and that the mirror works when `localStorage` is blocked. | No (dev) |
| `sw-update-test.js` | Playwright script for the **"Update ready - tap to refresh"** button: serves a throw-away copy of the game on its own port and checks the whole update flow (see §12). | No (dev) |
| `playtest.js` | Playwright difficulty playtest harness (see §12). Measures all 100 levels with the engine's own bots. | No (dev) |
| `mobile-playtest.js` | Playwright phone playtest (see §12): emulated iPhone + 360×640 phone, touch input, shop and custom panda checks. | No (dev) |
| `download*.png`, `patch.py` | Source artwork and an old patch script from earlier sessions. No effect on the game. Kept on purpose — do not delete. | No (kept) |

---

## 4. Architecture

One `<script>` block at the end of `index.html`, in this layer order. Keep new
code in the right layer; the layering is the main design decision.

1. **CONFIG** (top of script): constants — `DIRS`, `COLOURS`, `CAP`
   (`{1:2, 2:4, 3:6}`), `PLACES` (10 names), `TIPS`, `SHAPES`, `PATTERNS`.
2. **SEEDED RANDOM**: `mulberry32`, `rngInt`, `rngPick`, `shuffle`,
   `keyCell`, `neighboursOf`.
3. **HEX MATHS**: `cellsOf`, `inGrid`, `pathCells`, `occSet`,
   `blockedWith`, `blockedReason`, `countMovable`, `adjacentEmpty`,
   `cloneState`, `stateKey`.
4. **RULES ENGINE (pure)**: no DOM, no time, no randomness. `applyMove`,
   `resolveRiver`, `computeStatus`, `wakeSleepy`, `placeOnMat`,
   `afterLeaving`, `movableIds`, `matsCap`.
5. **GENERATOR**: `levelParams`, `emptyCells`, `greedyOrder`,
   `greedyClearable`, `placeTroupes`, `buildRiver`, `replayMoves`,
   `generateLevel`, `findLevel`, `verifyLevel`, `handLevel1`, `handLevel2`.
6. **SOLVER & BOT**: `solve`, `playBot`, `botPlays`, `botWinRateN`,
   `botScore`, `bandTarget`, `bandLength`.
7. **WORKER**: `workerSrc` is built from `Function.prototype.toString()` of the
   engine + generator functions, so **edits to those functions are mirrored
   automatically** — but you must add any **new** function to the `fns` array
   in `workerSrc`, or the worker will throw a `ReferenceError` and silently
   fall back to the main thread. `startWorker()` is called from `boot()`.
8. **STORAGE**: `defaultSave`, `loadSave`, `saveSave`, `persistProgress`,
   `SAVE`.
9. **RENDERER**: canvas 2D. `resizeCanvas`, `layout`, `hexToPixel` /
   `pixelToHex`, `hexPath`, `drawPanda`, `drawLantern`, `drawMat`,
   `drawGate`, `drawRock`, `drawBlanket`, `drawDirArrow`, `drawPlaceBG`,
   `drawRiverBase`, `drawRiverLights`, `drawMeadow`, `drawHill`,
   `drawVignette`, `drawFireflies`, `drawObstacles`, `drawTroupes`,
   `drawPreview`, `drawMats`, `drawProgress`, `drawConfirm`, `drawAnim`,
   `updateHud`, `drawHow`, `bakeBackground`, `render`,
   `loop`/`startLoop`/`stopLoop`.
10. **ANIMATION QUEUE**: `animate(events, after)` / `playEvent`.
11. **GAME FLOW**: `requestMove`, `commitMove`, `checkEnd`, `onWin`,
    `doUndo`, `pushUndo`, `useSpareMat`, `useWhistle`, `useHint`,
    `solutionHint`, `loadLevel`, `pregenNext`, `checkTooltips`.
12. **SCREENS**: `showScreen`, `renderHelpers`, `showWin`/`hideWin`,
    `showStuck`/`hideStuck`, `showTooltip`/`hideTooltip`,
    `showPause`/`hidePause`, `showShop`, `showSettings`, `drawMap`,
    `drawFallbackHero`, `toast`, `announce`, `vibrate`, `refreshBadges`.
13. **INPUT**: canvas pointer handlers, keyboard handler.
14. **AUDIO**: `AudioSys` — Web Audio synth, `init`/`resume` on first gesture.
15. **BOOT**: `boot()` on `DOMContentLoaded` — hero probe, `startWorker()`,
    then wires every button via `on(id, fn)`.
16. **SELF-TESTS**: `runTests()` — runs only when `?test=1`.

Screens are `<section class="screen">` elements toggled with an `active` class;
dialogs use a `show` class. Screens: `titleScreen`, `gameScreen`,
`mapScreen`, `shopScreen`, `settingsScreen`, `howScreen`. Dialogs:
`winDlg`, `stuckDlg`, `pauseDlg`, `tooltip`, `resetDlg`.

**IDs bound by `boot()` (via `on(id, fn)`):** `btnPlay`, `btnNightly`,
`btnMap`, `btnShop`, `btnHow`, `btnSettings`, `btnInstall`, `btnUpdate`,
`mapBack`, `shopBack`, `setBack`, `howBack`, `howGotIt`, `btnPause`,
`btnRestart`, `hUndo`, `hSpare`, `hWhistle`, `hHint`, `pauseResume`,
`pauseRestart`, `pauseHow`, `pauseQuit`, `winNext`, `winMap`, `winReplay`,
`winQuit`, `stuckUndo`, `stuckSpare`, `stuckRestart`, `stuckClose`,
`btnReset`, `resetYes`, `resetNo`. `btnEndless` is bound separately (it has
extra enable logic).
**Settings checkboxes** (`bindSet`): `setMusic`, `setSound`, `setVibe`,
`setConfirm`, `setSymbols`, `setMotion`.
**HUD / other ids:** `levelTitle`, `levelHintText`, `hudLeft`, `hudNext`,
`hudMats`, `moveCount`, `undoCount`, `spareCount`, `whistleCount`,
`hintCount`, `bambooTop`, `bambooGame`, `coinTop`, `coinMap`, `coinShop`,
`coinGame`, `shopExchange`, `exchangeNote`,
`starsGame`, `streakBadge`, `pauseInfo`, `winTitle`, `winStars`, `winText`,
`winHero`, `tooltipBody`, `ariaLive`, `toast`, `heroImg`, `heroFallback`,
`placeList`, `shopHelpers`, `shopShapes`, `shopPatterns`, `howCanvas`,
`stageWrap`, `game`.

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
   rocks, gates, sleepies, misty, twin, par. Levels 1–100 are split into 10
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

Current difficulty curve (verified across all 100 levels):

| Level | Grid | Troupes | Mechanics |
|---|---|---|---|
| 1–5 | 5×5 | 4–6 | — |
| 6–20 | 6×7 | 8–11 | trios |
| 21–30 | 7×8 | 10–13 | rocks, sleepies |
| 31–45 | 7×8 | 10–13 | + gates |
| 46–60 | 8×9 | 14–19 | + misty lanterns |
| 61–100 | 8×11 | 12–24 | + twin rivers |

Every 5th level is an "easy" one (`fill - 0.12`, one fewer colour).

### Difficulty targeting (playtested)

Difficulty is **not** one global curve any more — it is targeted **per level**
by searching seeds until the level plays about right.

- **`bandTarget(level)`** — the win rate a *careful* player should have:
  1.00 (1–10), 0.97 (11–30), 0.94 (31–50), 0.91 (51–70), 0.88 (71–100);
  every 5th level gets +0.04 (the "easy" levels).
- **`bandLength(level)`** — how many moves a good level should take:
  5, 9, 11, 13, 15, 16 by band; every 5th level gets −3.
- **`playBot(state, rng, mode)`** — plays like a person: sends a troupe whose
  colour matches a front lantern, and when that path is blocked tries another
  troupe instead of giving up. `mode:"any"` is the careless stress bot.
  **`botScore(gen, n)`** returns `{win, blocked}` — win rate plus average
  wasted taps over `n` playthroughs.
- **`findLevel(level)`** — two-phase seed search: screen up to 12 seeds with
  5 bot runs each, keep the 3 best, re-measure them with 14 runs and ship
  the winner. Score = `|win−target|·3 + |len−target|/max(4,target) + blocked·0.04`;
  it breaks early once a seed scores below 0.3.
- **Density** was retuned against the measurements (fill `.45/.46/.48/.48` →
  `.43/.40/.37/.37` for levels 31+/46+/61+/71+) and **level 61+ uses 3 mats
  instead of 4** (`levelParams().mats`).

Measured with `playtest.js` (24 runs per level, the same bot before and after):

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
| 61–65 | 3 | | 66–70 | 3 |
| 71–75 | 3 | | 76–80 | 3 |
| 81–85 | 3 | | 86–90 | 3 |
| 91–95 | 3 | | 96–100 | 3 |

The first five levels pay the same, and every block of five after that pays
less than the one before it, until the reward bottoms out at 3 bamboo (a
strictly falling integer curve cannot go below that and still be worth
playing).

**Lucky levels** — past level 10 a level may pay **10 bamboo extra**. The
luck is rolled from a deterministic hash of the level number
(`luckyRoll`), so a level keeps its luck every time it is played and
restarting cannot re-roll it. `luckyLevels()` walks levels 11–100 and
never marks two levels less than **five apart**, so a lucky level can never
appear more than once in any five levels. At the current odds (0.15) ten of
the ninety levels are lucky.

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

**The numbers:** a full 100-level playthrough is worth ~830 bamboo of base
reward plus ~100 bamboo of luck ≈ **930 bamboo ≈ 93 coins**, against
~265 coins under the old flat 25-per-level curve. Buying the whole
catalogue is now a five-playthrough goal instead of a two-playthrough one.

---

## 8. Rendering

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

## 9. Input & interaction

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
  `SAVE.unlocked = max(unlocked, level + 1)`. The map shows 10 panels of 10
  nodes; locked nodes are disabled.
- **Nightly:** `loadLevel(dailyNumber(), "nightly")`. Winning once per calendar
  day updates `SAVE.streak`.
- **Endless:** unlocked at level 21; the start level is
  `min(100, 21 + ((SAVE.endlessBest || 0) % 80))`.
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
    set so the whole catalogue costs ~460 coins while one 100-level
    playthrough earns only ~265 — you cannot buy everything on the way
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

### Built-in self-tests — `http://localhost:8000/?test=1`

`runTests()` renders into a `#testResults` div. Currently **13/13 pass in
~9 s**:

1. Levels 1–100 generate and their solutions win.
2. Deterministic generation (same level → identical state).
3. Lantern counts match capacities (river total == sum of `CAP[size]`).
4. Blocked / no-mat taps leave the state unchanged.
5. Undo restores the exact previous state.
6. Stuck only when the mats are full and nothing matches.
7. Removal only opens paths (a move never blocks another troupe).
8. A corrupt save recovers to defaults.
9. Coins and purchases survive a save/load round trip.
10. A malformed save is repaired on load (a string or null balance, a
    negative number, a non-array owned list).
11. A spare mat unsticks a board with no free mat: the status flips from
    `"stuck"` to `"playing"` and the new mat accepts a troupe
    (`addSpareMat` + `placeOnMat`).
12. The bamboo reward falls every five levels, the first five levels pay
    the same, and lucky levels are never closer than five levels apart.
13. A level you already cleared pays half, and a lucky level pays 10 extra.

If you add a mechanic, add a test here. If you change the `applyMove` contract,
update test 7 **and** every caller (`commitMove`, `buildRiver`, `loadLevel`
replay, `askHint`).

### End-to-end browser test — `playwright-e2e.js`

Headless Chromium script (54 checks): plays level 1 to a win by tapping
troupes, checks undo, the win dialog, map/shop/settings/how-to, the shop
previews and buying, the hint and spare-mat helpers, the pause dialog, and
asserts **zero page errors**. It also covers the four fixes in §13a: no
audio nodes when every sound option is off, Restart clearing the board and
the saved moves, the bamboo→coin exchange, and the shop being paid in
coins, plus the spare-mat regression from §13b — it fills every mat, waits
for the stuck dialog, clicks **Spare mat** and then taps a troupe to prove
the new mat really takes it, three scenery checks that the meadow, the sky
and the lanterns are really painted (a blank board must not pass), and the
bamboo economy from §7a — replaying a
cleared level is free and pays half, restarting an uncleared level asks
first and costs 25 coins, and a player who cannot pay is refused without
being charged — and the nightly regression from §13d: the nightly must not
overwrite the journey position, its win dialog must offer to continue the
journey, and continuing must land back on the journey. Run it with
`npm i playwright && npx playwright install chromium`, then:

```bash
python3 -m http.server 8123 &
node playwright-e2e.js
```

**Re-run it after any change to `boot()`, markup IDs, input handling or the
generator.** Note when driving the page from JS: `applyMove` returns
`{state, result, events}`, `loadLevel` is async (await it), and input is
ignored while `G.animBusy` is true — wait for it to clear between moves.

### Nightly playthrough test — `nightly-test.js`

```bash
python3 -m http.server 8123 &
node nightly-test.js
```

The nightly win used to be proved by calling `onWin()` from the console,
which skipped the whole game: nobody had ever played a nightly level from
the first tap to the win dialog. This script (17 checks) opens tonight's
nightly level with the real **Nightly Lantern** button and taps every
troupe of the solution with the mouse, waiting for each move to land
before the next tap. It then checks that the board really is won (no
troupes left, no lanterns left, empty mats), that the win dialog appears
and offers **Continue journey**, that the bamboo reward, the streak and
"cleared today" were recorded, that the nightly did **not** overwrite the
journey position, and that the dialog's button drops the player back
onto the journey.

Two things make the taps land, and both are easy to get wrong:

- **Input is ignored while `G.animBusy` is true**, so the script waits for
  the queue to drain *before* it computes the tap position.
- **A tip modal covers the whole board**, and the one for the level is
  raised by `checkTooltips()` *after* the animation of the previous move
  has finished. The script therefore dismisses the tip (the same
  **Got it** button a player would press) after every idle wait and
  before every tap - otherwise the click is swallowed by the overlay and
  the move never happens.

Re-run it after any change to the input handling, the generator, the
rules engine or the nightly flow.

### Persistence test — `persist-test.js`

```bash
python3 -m http.server 8123 &
node persist-test.js
```

Checks that the shop state survives a page reload: a purchase, the coin
balance, the bamboo balance and a bamboo→coin exchange all come back
after `page.reload()`. It also asserts that running the `?test=1` self-test
page does **not** wipe a real save, that a damaged save is repaired rather
than passed into the shop, that the `sessionStorage` mirror restores the
purchase when `localStorage` is blocked, and that clearing the save resets
the balance. Last run: **3/3 PASS, no page errors**.

### Service worker update test — `sw-update-test.js`

```bash
node sw-update-test.js
```

Checks the home page's **"Update ready - tap to refresh"** button. It copies
the game into a temporary directory, serves that copy on port 8131 (the
project files and the real service worker registration are never touched),
installs the worker, deploys a new build, and then checks that the button
appears, that tapping it **refreshes the page**, that the new build is live
afterwards and that the new worker has replaced the old one. Last run:
**7/7 PASS, no page errors**.

### Difficulty playtest — `playtest.js`

The other Playwright script measures how the levels actually play. It drives
the engine's own bots over the levels and prints, per level: the solution
length, troupe/colour/river/sleeper counts, the win rate of a **careful**
bot, the win rate of a **careless** bot, and the average number of wasted
(bumped) taps — then a per-band summary.

```bash
python3 -m http.server 8123 &
node playtest.js [fromLevel] [toLevel] [runs]    # default: 1 100 24
```

The before/after numbers in §6 come from this script, run against the old and
the new build with the **same** bot. Playwright itself is installed outside
the project folder (`NODE_PATH=/tmp/pwrun/node_modules`) so the game folder
stays free of `node_modules`.

### Mobile playtest — `mobile-playtest.js`

The desktop run cannot see touch problems, so the phone playtest drives the
game on an emulated **iPhone 13** (390×664, DPR 3, touch) and again on a
**360×640** small phone:

```bash
python3 -m http.server 8123 &
node mobile-playtest.js
```

It checks that the shop scrolls without sideways overflow, that all 20 rows
draw a preview, that the shop buttons and the settings checkbox are usable
tap targets, that tapping buys and equips a panda design, that **Settings →
Custom panda artwork** loads `panda.png` and the board draws it with the
team colour still painted on top, that a touch tap still moves a troupe, that
the hint still highlights one, and that both landscape phone and small phone
fit. Screenshots land in `/tmp/m-*.png`.

Last run: **19/19 PASS, no page errors** on the iPhone profile and the
360×640 phone. Two of the checks are new: an instantaneous tap with no
hold at all, and a tap whose finger drifts a few pixels before it lifts —
both must move the troupe that was pressed.

---

## 13. Bugs found and fixed in this pass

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

    The whole nightly path is now covered end to end: `nightly-test.js`
    plays tonight's nightly level to a win **by tapping** the troupes on
    the board and checks the dialog, the reward and the way back onto the
    journey (§12).

---

## 14. Known quirks and tech debt

1. **New engine functions must be added to the worker's `fns` array** in
   `workerSrc`, otherwise the worker throws and generation silently falls
   back to the main thread. (The functions themselves are mirrored
   automatically via `Function.prototype.toString()`.)
2. **The misty-reveal threshold `> 4` appears twice** (engine comment and
   renderer). Keep them in sync.
3. **`G.animQueue` and `G.focusIdx` are unused leftovers.** `G.focusId` is
   the live one.
4. **`SAVE.helpersUsed` is written in `onWin` but never read** — the real
   counter is `G.helpersUsed`.
5. **`endlessBest` semantics:** `winNext` in endless goes to `G.level + 1`
   regardless of best; the boot formula is a restart heuristic, not a true
   "continue". The endless run is not resumable at all - only the journey
   writes `SAVE.current` (§11), so leaving an endless run and coming back
   drops you on the journey.
6. **Service worker versioning:** bump `VERSION` in `sw.js` whenever
   `index.html` changes, or returning players get the stale cache. Current:
   `lantern-tumble-v13`.
7. **No CI.** Verification is manual (`?test=1` plus the Playwright
   scripts in §12 - `playwright-e2e.js`, `nightly-test.js`,
   `persist-test.js`, `sw-update-test.js`, `mobile-playtest.js`).
8. **The generator is playtest-tuned, but the targets are hand-picked.**
   `bandTarget` / `bandLength` (§6) are chosen by feel — re-run `playtest.js`
   after changing them and compare the band table. The careful bot models a
   *good* player; the careless bot (still winning ~59 % of late levels) is a
   stress metric, not a target.

---

## 15. Extension cookbook

### Add a new troupe mechanic

1. Add the flag to the troupe objects in `placeTroupes` and in
   `levelParams` (when it starts appearing).
2. Handle it in `applyMove` / `blockedReason` / `movableIds` if it affects
   movability.
3. Draw it in `render()` (new `drawXxx` helper next to `drawBlanket`).
4. Add a `TIPS` entry **and** a detection rule in `checkTooltips`.
5. Add the new function to the worker's `fns` array if it is a new top-level
   function.
6. Add a self-test.

### Add a colour

Add to `COLOURS` (`{ id, hex, sym, name }`), raise the colour count in
`levelParams`, and make sure the river can hold enough of it. Symbols matter
for colour-blind players — use distinct shapes, not just hues.

### Add a lantern shape / mat pattern

`SHAPES` / `PATTERNS` entries (`{ id, name, cost }`); draw the shape in
`drawLantern`, the pattern in `drawMat`; both are picked up automatically by
the shop. `SAVE.shape` / `SAVE.pattern` hold the active selection.

### Add a place

Add a name to `PLACES` and a sky gradient pair to the array in
`drawPlaceBG`. Places are 10 levels each; `drawMap` groups automatically.

### Tune difficulty

1. Change the **target**: `bandTarget` (how often a careful player should
   win) and `bandLength` (how many moves a level should take).
2. Change the **board**: `levelParams` — grid, fill, colours, mats,
   mechanics. `mats` is read in three places (`base`, `state` and
   `levelState` in `generateLevel`); all three must agree.
3. Re-measure with `node playtest.js 1 100 24` and compare the band summary
   in §6. The generator picks its own seed, so a density change mostly
   moves the *band table* rather than one level.
4. If a level is still spiky, raise the seed count in `findLevel` rather
   than hand-editing a single level.

### Make the river more varied

The river is currently one capacity block per troupe in departure order. To
shuffle blocks, shuffle and then **re-verify by replaying the order** — the
level must still end in a win or it is discarded.

---

## 16. Release checklist

- [x] `?test=1` — all 13 self-tests pass (~9 s).
- [x] `playwright-e2e.js` — all 54 checks pass with no page errors.
- [x] `nightly-test.js` — 17/17 checks pass with no page errors (the nightly level is won by tapping).
- [x] `persist-test.js` — 3/3 checks pass with no page errors.
- [x] `sw-update-test.js` — 7/7 checks pass with no page errors.
- [x] `playtest.js` — the band table in §6 matches the current build.
- [x] `mobile-playtest.js` — 19/19 checks pass on the iPhone and small-phone profiles.
- [x] Shop previews — every item renders (asserted by the e2e).
- [x] Generate PNG icons with `make-icons.html` — the PNGs are beside
      `index.html` and the manifest points at real files.
- [x] Bump `VERSION` in `sw.js`.
- [ ] Delete dev residue (`download*.png`, `patch.py`) — **kept on purpose**,
      do not delete.
- [ ] Serve over HTTP(S), confirm the game installs and plays offline after
      one load.

---

*End of handoff. If something in this document disagrees with the code, the
code wins — and fix this document.*