# Lantern Tumble v2 — graphics recode (Phaser 4)

This folder is the Phaser 4 recode described in [`../RECODE_PLAN.md`](../RECODE_PLAN.md).
The legacy game at the repo root is untouched and remains the live build until cutover.

**Status: Phase 4 (screens, shop, PWA) complete.** The v2 app boots to a restyled title
screen with a drawn panda mascot, journey map (10 places × 100 levels), shop with live
previews from the baked board textures, settings (including custom panda artwork from
`panda.png`), how-to diagram, pause/reset/win dialogs, a manifest with icons, and a v2
service worker with the "Update ready - tap to refresh" button. It still plays all 100
journey levels plus Nightly Lantern and Endless with helpers, hints, tooltips, autosave,
restart charges and the Web Audio synth; it installs and plays offline. Rules, generation,
save format and economy parity stay in the pure engine.

## Run it

From the repo root (no install, no build):

```bash
python3 -m http.server 8123
# open http://localhost:8123/v2/  (title screen)
# deep links boot straight into a level:
#   http://localhost:8123/v2/?level=31
#   http://localhost:8123/v2/?mode=nightly   http://localhost:8123/v2/?mode=endless
```

Without a query the app starts on the title screen; **Play** continues the journey at
`journeyContinueLevel(save)`, **Nightly Lantern** starts `dailyNumber()`, **Endless**
starts `endlessStart(save)`. `?level=N` loads a specific journey level (1–100);
`?mode=nightly` / `?mode=endless` (with optional `?level=N`) bypass the title and open
those modes. Leaving the game screen clears the URL query. Only journey writes
`save.current` — nightly and endless never overwrite the journey position. Level
generation and hints run in the module worker and the next journey level is pre-generated.

Controls:

- **Mouse:** hover a panda to preview its path; click to send the troupe.
- **Touch:** single tap sends the pressed troupe even if the finger drifts.
- **Keyboard:** `←/→` (or `↑/↓`) cycle focus, `Enter`/`Space` send, `Escape` clears or
  closes a dialog/tooltip, `U` / `Ctrl+Z` undo, `R` restart (confirm dialog when a
  charge applies), `H` hint, `P` opens the pause dialog.
- **Dock:** helper buttons (Spare mat, Whistle, Hint) with inventory badges and mode
  buttons (Journey / Nightly / Endless) with the nightly streak badge.
- **Confirm mode** (`save.settings.confirm`): first tap arms the troupe, second sends.
- **Reduced motion** (`save.settings.reduced`): skips idle motion, particles, ghost
  flights and the win cascade, keeps instant lane updates and shortens the move tween.

## Screens, shop & PWA

- **Title** — drawn panda mascot on `#heroCanvas` (procedural, no large image shipped),
  Play / Nightly Lantern / Endless / Journey map / Shop / How to play / Settings, bamboo
  and coin badges, streak badge, Install app (shown on `beforeinstallprompt`), iOS
  "Add to Home Screen" hint and the Update button.
- **Journey map** — 10 place panels of 10 nodes with unlocked/done/locked/current classes,
  star counts and aria labels; clicking an unlocked node starts that journey level;
  Back returns to the title.
- **Shop** — 20 items (3 helpers at 8/10/8 coins, 5 pandas, 6 lantern shapes, 6 mat
  weaves) with live preview canvases drawn from the same baked Phaser textures the board
  uses (DPR capped at 2; the whistle uses a small 2D port). The Exchange panel converts
  bamboo to coins at **10 bamboo = 1 coin** (1 / 10 / All buttons disable when short).
  Buying spends coins only, owns and equips cosmetics, stacks helper inventory and
  rebuilds the rows; equipping owned cosmetics is free. Starter items are normalised as
  owned; the custom panda note explains when `panda.png` overrides the designs.
- **Settings** — music, sound, vibration, confirm move, larger symbols, reduced motion and
  custom panda artwork; every change persists immediately. Symbol/panda/mat/motion changes
  rebuild the board through `GameScene.refreshAppearance()`. Reset progress opens the
  confirmation dialog (Keep my progress / Yes, reset → clears both save stores and
  reloads to the default title state).
- **Custom panda artwork** — toggling custom panda loads `panda.png` from next to
  `index.html` into a versioned CanvasTexture (`panda_custom_<version>_<colourId>`) with
  the team scarf painted over the artwork so colour matching still reads; missing file
  shows a toast and falls back to procedural pandas. Shop panda previews always draw the
  procedural designs; the hint/how previews may use the custom artwork.
- **How to play** — 660×250 diagram canvas drawn from the baked lantern/panda/mat
  textures plus rule copy (goal, troupe, colour match, mat capacity, rocks/sleepers/gates/
  fog/twin rivers, bamboo→coin rate, stuck help) and Back / Got it buttons.
- **Dialogs** — pause (level/moves info, Resume, Restart with the 25-coin link, How to
  play, Quit to title), reset, and win (mascot, stars, text, Next level, Map, Replay,
  Title). `P` opens pause on the game screen while no modal is open and focus is not in
  an input; `Escape` closes restart/tooltip/pause/reset; cancelling a paid restart from
  pause returns to pause.
- **PWA** — `manifest.webmanifest` (standalone, portrait, theme `#071021`, icons
  `icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`),
  `apple-touch-icon.png`, `favicon-32.png`. `sw.js` (`VERSION` string) precaches the
  whole v2 runtime (HTML, CSS, manifest, icons, Phaser bundle, every `src/**` module) into
  one versioned cache; navigation is network-first with cache fallback to `index.html`,
  assets are cache-first with runtime caching, install calls `skipWaiting()`, message
  `SKIP_WAITING` calls `skipWaiting()`, activate deletes old caches and calls
  `clients.claim()`. A new waiting/activated worker shows the Update button;
  `updateApp()` posts `SKIP_WAITING` and reloads on `controllerchange` (with a 900 ms
  fallback); `visibilitychange` triggers `reg.update()`. `panda.png` is runtime-cached
  only when used, not precached. Offline reload serves the cached title and a level can
  be started/generated from cache.
- **URL & title** — entering the game sets `?level=N` (or `?mode=...&level=N`);
  returning to any screen clears the query and restores `document.title` to
  "Lantern Tumble"; the game screen sets `Lantern Tumble · <mode label>`.

## Motion & FX

`src/render/motion.js` (`MotionDirector`, exposed as `window.__scene.motion`) turns the
pure engine event list into a readable, bouncy choreography:

- **roll / land** — squash-stretch anticipation, two-hop wave on the panda stack, arcing
  flight to the mat with dust + trail, mat bounce/pulse and landing ring.
- **collect** — river lane front pops with a flash/ring, followers slide up, tail refills
  from the queue, a ghost lantern arcs river → mat, pip fills + pops and the NEXT entry
  updates its glow/label colour. `pulsePips` lights progress pips with a staggered wave.
- **depart** — panda flies off the mat, mat wiggles, ring/stars burst, mat frees with a
  popped "free" label.
- **reject** — blocked tap bumps the troupe against the blocker (ring + ✕ + dust); sleepy
  plays a z-z-z shake; noMat pulses every mat; invalid gives a tiny nudge.
- **reveal / gateOpen** — blankets fly off with a "!" sparkle and pandas pop in; gate
  frame bounces, badge redraws to its check mark, ring/stars/burst fire.
- **helpers** — whistle sends radial rings and wakes sleepers in a staggered troupe
  reveal; a spare mat drops onto the meadow; a hint flashes the troupe and its path.
- **win** — non-blocking ~2.8 s cascade: river pop wave, double gold mat rings, eight
  meadow fireworks (ring + glow + star + burst) and drifting petals, while the DOM win
  sheet lands on a lightened backdrop so the celebration shows behind it.
- **Reduced motion** — everything collapses to short tween(s) or instant lane/state
  updates: no ambient particles/tweens, no ghost/ghost flight, no rings/stars/confetti,
  no win cascade. Counters still record moves/hops/lands/pops/departures/reveals/gates/
  bumps/whistles/spare mats/hints/win cascades (`motion.counts`) so tests can assert the
  full timeline.
- **Particles/FX textures** — white tintable `fx_ring`, `fx_star`, `fx_star4`, `fx_dust`
  and `fx_petal` are baked at 2× alongside the Phase 1 textures; reusable emitters
  (`burst`, `stars`, `dust`, `trail`, `confetti`, `riverSparkles`) live in the `fx` and
  `ambient` layers. Event sounds/vibrations are emitted from the director.

## Helpers, modes, save & audio

- **Spare mat** adds a fifth mat when the level allows it; **Whistle** decrements inventory,
  wakes all sleepers and is undoable (undo restores state, moves and history counts).
- **Hint** validates the exact next move against the solution, otherwise asks the worker
  (`askHint`); if the worker cannot answer, the cost is refunded and a movable troupe is
  highlighted as a fallback. The highlight auto-clears after 3 s.
- **Tooltips** appear once in legacy order (trio, rocks, sleepy, gates, misty, twin) and
  persist `seenTips` in the save.
- **Modes:** journey win updates stars/unlocked and advances `save.current` to the next
  level with `moves: []` (repeat clears earn half bamboo); nightly uses `dailyNumber()`
  with streak + `lastNightly`; endless uses `endlessStart()` and tracks `endlessBest`.
- **Restart** is free on a cleared level; an uncleared level after a move costs 25 coins
  with a confirm dialog (short on coins → refusal toast).
- **Autosave/resume:** journey moves persist `save.current.moves`; reloading resumes and
  replays them with correct undo snapshots. Mid-move state is never written.
- **Audio:** `src/audio/AudioSys.js` ports the legacy Web Audio synth — master/music/SFX
  buses, settings-aware mute, pentatonic music loop, move/UI/helper/whistle/win sounds and
  `vibrate(save, pattern)` — created lazily on the first user gesture (`window.__audio`).

## Test it

```bash
cd v2
node --test test/engine.test.mjs test/layout.test.mjs test/phase3-unit.test.mjs test/phase4-unit.test.mjs
# 33 unit tests (15 engine + 7 layout + 4 audio/economy/layout + 7 screens/shop/PWA), no browser needed

# with the static server running (see above) and Playwright available:
NODE_PATH=/tmp/pwrun/node_modules node test/smoke.cjs     # 15 boot/render/resize checks
NODE_PATH=/tmp/pwrun/node_modules node test/phase1.cjs    # 69 gameplay/input/UX checks + screenshots
NODE_PATH=/tmp/pwrun/node_modules node test/phase2.cjs    # 49 motion & FX checks + screenshots
NODE_PATH=/tmp/pwrun/node_modules node test/phase3.cjs    # 64 helpers/modes/audio checks + screenshots
NODE_PATH=/tmp/pwrun/node_modules node test/phase4.cjs    # 88 screens/shop/settings/PWA/phone checks + screenshots
NODE_PATH=/tmp/pwrun/node_modules node test/sw-update.cjs # 9 update-button checks on a temp copy (port 8132)
NODE_PATH=/tmp/pwrun/node_modules node test/parity.cjs    # 15 boards identical to legacy
```

npm scripts: `npm test` runs the Node suites; `npm run test:browser`, `test:phase1`,
`test:phase2`, `test:phase3`, `test:phase4`, `test:sw`, `test:parity` run the
Playwright suites (need the server and `NODE_PATH` when Playwright is installed outside
the repo). `sw-update.cjs` copies `v2/` to a temp folder, serves it at the root on port
8132 (`V2_SW_PORT` overrides), deploys a modified `sw.js`/`index.html` and checks the
Update button reloads onto the new cache version.

`phase1.cjs` writes screenshots to `/tmp/v2-phase1/`, `phase2.cjs` to `/tmp/v2-phase2/`,
`phase3.cjs` to `/tmp/v2-phase3/` and `phase4.cjs` to `/tmp/v2-phase4/` (override with
`V2_SHOTS`). Headless SwiftShader is slow (~7 fps, so Phaser's smoothed delta makes game
time run several times slower than wall time); the suites use `settings.reduced` where
possible, DPR1 except where DPR2 is explicitly checked, and generous timeouts. The
Phase 4 suite triggers screen/level-loading buttons through `element.click()` because
Playwright's actionability waits on `#btnPlay` can stall under headless SwiftShader
main-thread churn.

## Layout

- `vendor/phaser/` — pinned `phaser@4.3.0` ESM bundle (`dist/phaser.esm.min.js`, MIT) + `LICENSE.md`. Resolved by the import map in `index.html`; nothing else is fetched at runtime.
- `src/engine/` — pure rules, hex maths, generator, solver/bots, economy (incl. `dailyNumber`, `journeyContinueLevel`, `endlessStart`), worker + client. No DOM, no Phaser; runs in Node, browser and the module worker.
- `src/state/save.js` — save schema, sanitising, newest-wins two-store persistence.
- `src/audio/AudioSys.js` — Web Audio synth (`AudioSystem`, singleton `audio`, `vibrate`), injectable `env`, safe to import in Node.
- `src/game/` — `context.js` (shared `ctx = { session, save }`) and `session.js` (`GameSession`: load/resume replay, tryMove, tagged undo, restart, hover/focus, confirm mode, helpers, async hint, autosave callback, events; no Phaser/DOM).
- `src/ui/` — `model.js` (pure catalogue/exchange/purchase/equip/map model), `previews.js` (shop/how/mascot canvas painters from baked textures), `screens.js` (DOM screens, map, shop, settings, how-to, pause/reset wiring).
- `src/platform/pwa.js` — install prompt, iOS hint, service worker registration, update detection/reload.
- `src/render/` — `layout.js` (pure hex/layout maths, unit tested), `palettes.js` (10 place palettes), `textures.js` (procedural 2× texture baker for hex tiles, pandas, lanterns, mats, props, white FX sprites, custom panda canvas textures), `motion.js` (`MotionDirector`: event → tween/particle/win choreography, helper FX, event audio, reduced-motion path, counters), `GameScene.js` (Phaser scene: scenery, river lanes, mats, troupes, previews, input, motion hooks, `refreshAppearance`).
- `src/main.js` — app controller: save/session/audio wiring, worker generation, title/screen routing, DOM HUD, mode/helper buttons, tooltips, restart/win/stuck/pause/reset dialogs, custom panda loading, URL state, aria live, screens + PWA boot; exposes `window.__app`, `window.__session`, `window.__game`, `window.__scene`, `window.__audio`.
- `index.html`, `styles.css` — app shell with all DOM screens, HUD chips, helper dock, mode bar, dialogs (tooltip, restart, win, stuck, pause, reset), aria live, loading overlay; `?level=N` and `?mode=nightly|endless` deep links.
- `sw.js`, `manifest.webmanifest`, `icon.svg`, `favicon-32.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `panda.png` — PWA files and optional custom panda artwork.
- `test/` — `engine.test.mjs`, `layout.test.mjs`, `phase3-unit.test.mjs`, `phase4-unit.test.mjs` (node:test), `smoke.cjs`, `phase1.cjs`, `phase2.cjs`, `phase3.cjs`, `phase4.cjs`, `sw-update.cjs`, `parity.cjs` (Playwright, optional).

## Ground rules for new code

1. `src/engine/` stays pure — no imports from `render/`, `ui/`, `game/` or Phaser. Export new engine helpers from `src/engine/index.js` and add a unit test.
2. The generator's RNG call order is frozen: changing it changes levels and breaks save compatibility. `parity.cjs` guards a sample; re-check all 100 levels before cutover.
3. Phaser 4 APIs only — check `node_modules/phaser/types/phaser.d.ts` or the `skills/` docs shipped inside the `phaser@4.3.0` npm package when unsure. WebGL-only features (filters, lighting, shaders, gradients) must be guarded with `this.renderer.type === Phaser.WEBGL`.
4. The engine's legacy `DIRS` offset steps do not always line up with the ideal pointy-top angles: on even rows dir 1 spans 3R at -30° and dir 2 points to -60°; on odd rows dir 4 spans 3R at 150° and dir 5 points to 120°. Rules/parity must not change; the scene derives arrow/tilt/roll angles from the actual next-cell pixels (`GameScene.troupeAngle`), pinned by `layout.test.mjs`.
5. Avoid camera-wide external filters for now: `addVignette` on the main camera blanked the scene under headless SwiftShader in Phaser 4.3.0. Object-level `filters.internal.addGlow` works; drawn gradient overlays work.
6. Hi-DPI: the game uses `Phaser.Scale.NONE`, sizes the canvas backing store to `css * dpr` (dpr capped at 2), and scales the scene's `world` container by `dpr`; all layout/input maths stays in CSS pixels.
7. New dependencies get vendored under `vendor/` with their licence and wired through the import map — the game must keep running from a plain static server with no build step.
8. Save compatibility: journey writes `save.current` / `stars` / `unlocked` / `bamboo` / `coins`; nightly/endless must never overwrite `save.current`.
9. PWA cache compatibility: add every new runtime file (HTML/CSS/JS/asset under `v2/`) to `CORE` in `sw.js` and bump `VERSION` for releases; `phase4-unit.test.mjs` checks that every `src/**/*.js` file is precached. `panda.png` is runtime-cached only.

## Updating Phaser

```bash
npm pack phaser@<version>    # or npm install --prefix /tmp phaser@<version>
cp package/dist/phaser.esm.min.js v2/vendor/phaser/
cp package/LICENSE.md v2/vendor/phaser/
```
Then re-run `smoke.cjs`, `phase1.cjs` and check `package.json`'s pinned version.
