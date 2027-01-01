# Lantern Tumble — v2 Graphics Recode Plan

**Branch:** `recode/v2-graphics`
**Scaffold:** `v2/` (legacy game at the repo root is untouched and still the shippable build)
**Status:** Phase 4 (screens, shop, PWA) complete — the v2 app boots to the title screen (or a deep-linked level), with journey map, shop (live previews, exchange and purchases), settings (incl. custom `panda.png`), how-to, pause/reset/win dialogs, manifest icons and a v2 service worker with the update button; offline installable/playable. The full game controller, motion, engine parity and all suites are green. Next: Phase 5 (verification & cutover).

---

## 1. Goal & constraints

Recode the presentation layer of Lantern Tumble so it looks and feels like a premium,
hand-crafted lantern-festival game, while keeping everything that already works:

- **All in the browser, still a static site.** No backend, no runtime network calls, offline PWA, deployable to GitHub Pages / Netlify / itch.io from a subfolder.
- **Zero build step stays zero.** Native ES modules + import map + a vendored ESM build. `python3 -m http.server` is the whole toolchain; players download static files.
- **The rules are settled — keep them.** Rules engine, generator, solver, economy, save format and the 100 journey levels stay behaviourally identical. Mid-journey saves must not break, so v2 must generate the *same* boards as legacy (guarded by `v2/test/parity.cjs`).
- **Phones first.** 60 fps on a mid-range phone, touch targets unchanged, reduced-motion setting honoured, colour symbols retained for colour-blind players.
- **DOM stays for screens.** Title / map / shop / settings / how-to / dialogs remain semantic DOM (accessible, easy to test); Phaser owns the game board and its in-canvas FX.

---

## 2. Stack decision

### Chosen: **Phaser 4.3.0** (MIT, vendored ESM)

Your Phaser suggestion is the right call, and it answers the tween.js question too:
**Phaser has its own TweenManager + TweenChain, so tween.js is not needed** — and it
also replaces the renderer question. One dependency does the job of three.

| Need | Legacy (canvas 2D) | v2 with Phaser 4.3 |
|---|---|---|
| Renderer | Canvas 2D, procedural drawing every frame | WebGL renderer (new in Phaser 4), node-based, SDF Graphics & Shapes since 4.3 |
| Tweening | hand-rolled `setInterval` event queue | built-in `this.tweens` + `this.tweens.chain` (yoyo, repeat, stagger, easing, promises) |
| Glow / bloom / vignette | baked gradients only | built-in Filters: `Glow`, `Blur`, `Shadow`, `Vignette`, `Displacement`, bloom via `Phaser.Actions.AddEffectBloom` |
| Lighting | fake gradients | real per-pixel lights (`this.lights`, normal maps, self-shadow) |
| Particles | hand-drawn fireflies | GPU-friendly `ParticleEmitter` |
| Water / fancy shaders | none | `Shader` game objects (config-based GLSL), `TileSprite`, `Gradient`, `Sky`, simplex `Noise` |
| Input / scaling | custom pointer + resize code | Input manager (pointer, keyboard, touch), Scale Manager (`RESIZE` / `FIT`) |
| Audio | Web Audio synth | keep the existing Web Audio synth (no change needed) |

**Facts that matter for this project**

- `phaser@4.3.0` is the current `latest` on npm (checked for this branch). MIT licence, one runtime dependency bundled in.
- Single self-contained ESM bundle: `dist/phaser.esm.min.js`, **1.56 MB raw / ~411 KB gzip**, vendored at `v2/vendor/phaser/` with its licence. It is cached by the service worker after first load.
- `import Phaser from "phaser"` resolves through an **import map** in `v2/index.html`; no bundler, no node_modules needed to run or ship.
- Phaser 4 is WebGL-only for the fancy features (filters, lighting, shaders, gradients). `Phaser.AUTO` falls back to Canvas if WebGL is unavailable since 4.3, so every WebGL feature must be guarded with `this.renderer.type === Phaser.WEBGL`. We should decide whether Canvas fallback gets flat visuals or a "WebGL recommended" notice.
- Phaser 4's npm package ships **`skills/` docs and `types/phaser.d.ts` for v4.3** — install it in a scratch dir (`npm i phaser@4.3.0`) and read those instead of relying on v3 memories. v3 habits that break in v4: `preFX/postFX`, pipelines, `BitmapMask`, `Mesh`, `Phaser.Geom.Point`, `Math.PI2` do not exist.
- Phaser 4.3 also includes **`World3D`** (a retro-3D game object) and **`SpriteGPULayer`** (millions of quads in one draw call) if a later phase wants a 2.5D set-piece or dense particle fields without leaving Phaser.

### Why not the alternatives

- **tween.js**: not needed once Phaser owns the scene. Two animation clocks (Phaser tweens + tween.js groups) is a source of drift bugs; Phaser's `TweenChain` already maps cleanly onto the legacy ordered event queue (`roll → land → collect → depart → win`).
- **PixiJS v8 + tween.js + pixi-filters**: was the initial pick before you suggested Phaser. It is an excellent pure 2D renderer, but Phaser subsumes it here (scene/input/scale/tweens/particles/filters in one, plus lighting and World3D) with a comparable bundle size. No reason to carry both.
- **Three.js**: highest ceiling for a true 3D diorama, but every piece of art, lighting, layout and hit-testing would be rebuilt in 3D for a top-down hex puzzle. Phaser's 4.x renderer + filters + lighting already delivers "high-end 2D/2.5D" at a fraction of the cost, and `World3D` keeps 3D available as an accent.
- **Bundler (Vite)**: not required for a static PWA and the repo's "no build step" identity is worth keeping. Revisit only if the module graph or HMR becomes painful; `v2/` is already organised so a bundler can be layered on later without code changes.

---

## 3. Art direction — "Lantern Festival at Dusk"

The upgrade is mostly **light, depth, motion and material**, not more widgets:

1. **Sky & atmosphere** — banded gradient sky (Phaser `Sky` / `Gradient`), drifting stars, moon with glow, slow simplex-noise clouds. Each of the 10 `PLACES` gets its own sky palette, ambient colour and particle type (fireflies, petals, mist, embers, snow).
2. **Depth** — 2–3 parallax hill silhouettes with rim-light, soft shadows under every piece.
3. **River** — animated water (shader or scrolling `TileSprite` with caustics/sparkle), lanterns floating with internal glow, bobbing, warm reflection streaks; front lantern ringed in gold with the **NEXT** label; misty lanterns veiled until they enter the first five; twin rivers split by a stone divider.
4. **Meadow** — hex tiles as textured mossy tiles with edge highlight, ambient-occlusion blobs under troupes/rocks; board framed by petals/grass/bamboo; rocks and gates as props with glow and animation when a gate opens; sleepers on breathing blankets with "z" particles.
5. **Troupes** — panda sprites (high-res baked textures or optional illustrated overrides), coloured scarf + colour symbol, bold travel arrow, idle bob, squash-and-stretch roll, landing dust, mat parade departure.
6. **Mats** — woven tea mats / little dock boats with capacity pips, glow when a matching colour is due, baked weave patterns (plain/check/ring/stripe/dot/gold) preserved.
7. **Light & post** — emissive lantern glow, one bloom pass on brights, drawn vignette overlay, per-place colour grade. **Keep UI text DOM-rendered for crispness and accessibility.**
8. **Motion** — scene transitions, reward bursts, star pops, shop previews rendered from the same baked textures.

All art can start **procedural** (Phaser Graphics `generateTexture` at 2× resolution into atlases at boot) so nothing blocks on external assets, with optional sprite overrides later — same approach as the legacy renderer, just baked once and lit.

---

## 4. Architecture

```
v2/
  index.html                 # import map (phaser -> vendor), screens + game shell + DOM HUD
  styles.css
  sw.js                      # DONE — versioned service worker cache + SKIP_WAITING
  manifest.webmanifest       # DONE — installable PWA metadata + icons
  icon.svg, icon-192.png, icon-512.png, icon-maskable-512.png,
  favicon-32.png, apple-touch-icon.png, panda.png
  vendor/phaser/
    phaser.esm.min.js        # Phaser 4.3.0, self-contained ESM
    LICENSE.md
  src/
    main.js                  # app boot: save/session, worker, DOM HUD/dialogs, Phaser.Game
    engine/                  # DONE — pure, DOM-free, browser+Node
      config.js              # DIRS, COLOURS, CAP, PLACES, SHAPES, PATTERNS, PANDAS
      rng.js                 # mulberry32, rngInt, rngPick, shuffle, keyCell, neighboursOf
      hex.js                 # cellsOf, inGrid, pathCells, occSet, blockedReason, movableIds, stateKey...
      rules.js               # resolveRiver, computeStatus, wakeSleepy, placeOnMat, applyMove, addSpareMat
      solver.js              # solve, playBot, botScore...
      generator.js           # levelParams, greedyOrder, buildRiver, generateLevel, findLevel, hand levels
      economy.js             # bamboo curve, lucky levels, levelDone, restartCharge, starsFor
      worker.js              # module worker: gen + hint (same protocol as legacy)
      client.js              # startWorker / genLevel / askHint with main-thread fallback
      index.js               # public re-exports
    state/
      save.js                # DONE — defaultSave, sanitizeSave, createSaveStore(env)
    game/                    # DONE — Phase 3 full controller (helpers, modes, hint, autosave)
      context.js             # shared ctx = { session, save } (scene reads session, save)
      session.js             # GameSession: load/resume, tryMove (busy gate), tagged undo, restart, helpers, async hint, persist callback, events
    render/                  # DONE (Phase 1)
      layout.js              # pure computeLayout / hexToPixel / pixelToHex / matSlotCenter
      palettes.js            # 10 place palettes mapped across the 100 journey levels
      textures.js            # 2x procedural texture baker (hex tiles, pandas, lanterns, mats, props)
      GameScene.js           # Phaser scene: scenery, river, mats, troupes, previews, input, choreography
      # Phase 2 splits out: app.js (quality tiers), layers/, anim/ (event → TweenChain director), scenes/HudScene.js
    ui/                      # DONE in Phase 4 — model.js (pure shop/map), previews.js (canvas art), screens.js (DOM screens)
    audio/                   # DONE in Phase 3 — port of AudioSys (Web Audio synth) + vibrate
    platform/                # DONE in Phase 4 — pwa.js (install prompt, SW registration, update button)
  test/
    engine.test.mjs          # DONE — 15 node:test cases (legacy self-tests 1–13 + save/economy/fallback)
    layout.test.mjs          # DONE — 7 node:test cases for hex/layout maths incl. legacy DIRS quirks
    smoke.cjs                # DONE — Playwright boot/render/resize smoke (15 checks)
    phase1.cjs               # DONE — Playwright Phase 1 suite (69 checks: input, previews, HUD, dialogs, mobile, cosmetics, complex levels)
    phase2.cjs               # DONE — Playwright Phase 2 motion/FX suite (49 checks)
    phase3.cjs               # DONE — Playwright Phase 3 controller suite (64 checks: helpers, hint, tooltips, modes, restart, autosave, audio)
    phase3-unit.test.mjs     # DONE — 4 node:test cases (audio synth, economy helpers, 5-mat layout)
    phase4-unit.test.mjs     # DONE — 7 node:test cases (catalogue/exchange/buy/equip/map, manifest+SW CORE, PWA)
    phase4.cjs               # DONE — Playwright Phase 4 suite (88 checks: title, map, shop, settings, dialogs, custom panda, PWA/offline, phone)
    sw-update.cjs            # DONE — Playwright SW update-button test on a temp copy of v2/ (9 checks)
    parity.cjs               # DONE — compares 15 sampled levels against legacy findLevel() via Playwright
  package.json               # scripts + pinned phaser 4.3.0 (provenance; not needed to run)
```

**Boundary rules**

- `engine/` never imports Phaser or touches the DOM. It runs in Node tests, the browser main thread and the module worker unchanged.
- A move is always: `applyMove(state, id) → { state, events, result }` (pure). The game controller swaps state, then hands `events` to the animation director; input is gated while the choreography runs (same contract as legacy, HANDOFF §5/§9).
- Renderer reads a *snapshot* of `state` and never mutates it.
- The generator's RNG call order must never change — parity test guards this.

---

## 5. Mapping the legacy game onto Phaser 4

| Legacy piece | v2 approach |
|---|---|
| `bakeBackground()` + per-frame canvas draw | Phaser scenes/layers; static scenery baked into `RenderTexture`/textures, animated layers are live Game Objects |
| `drawPanda / drawLantern / drawMat` | Boot-time texture baker: draw once with Phaser Graphics (gradients, SDF shapes) → `generateTexture` → sprites/containers; crisp at 2× and cheap per frame |
| `drawDirArrow`, hover preview | Container of Graphics shapes per troupe; preview layer with dashed path/ring/blocker mark driven by pointer + keyboard focus |
| `animate(events, after)` + `setInterval` | `this.tweens.chain` / async `tween.finished`; events mapped to choreography (see below); `reduced` motion → near-instant timeline |
| `render()` loop | Phaser `update(time, delta)`; ambient tweens run on Scene's TweenManager |
| Canvas pointer/keyboard hit testing | Phaser Input on troupe containers + `pixelToHex` retained for cell-accurate taps; one-tap touch semantics kept |
| Layout in `resizeCanvas()/layout()` | `Scale.RESIZE` + `Phaser.Scale.Events.RESIZE` layout handler; grid fit maths ported as pure layout function |
| DOM screens/dialogs/HUD | Same IDs/semantics where practical, restyled CSS; Phaser canvas only on the game screen |
| `AudioSys` Web Audio synth | Port as-is into `src/audio/` |
| Worker source built from `Function.toString()` | Real module worker (`new Worker(new URL("./worker.js", import.meta.url), { type: "module" })`) — no `fns` mirror list to maintain |
| `?test=1` self-tests | Moved to `node --test` (engine) + Playwright suites (browser) |

**Event → choreography (target)**

| Event | Motion |
|---|---|
| `roll` | squash/stretch, slide to edge, dust puff; chain into `land` |
| `bump` | quick shake away from blocker + blocker flash |
| `land` | drop onto mat with bounce, panda lands, mat glow pulse |
| `collect` | lantern flies river → mat in arc, chime pitch by `carried`, mat pip fills, small burst |
| `depart` | troupe pops up, mat sweeps off-screen, mat frees |
| `reveal` | blanket flies off, "!" sparkle |
| `gateOpen` | gate leaves swing/slide, glow ring |
| `whistle` | radial wave from HUD, all sleepers wake together |
| `win` / `stuck` | celebratory burst / soft dim + dialog |

---

## 6. Performance & quality tiers

- Single `GameScene` + optional HUD overlay; scenery textures baked once per place/level size.
- Filters are per-object framebuffer passes: prefer **additive glow sprites + one bloom pass** over a Glow filter on every lantern; benchmark early on a phone.
- `resolution`/DPR: verify Phaser 4's ScaleManager behaviour on high-DPI phones in Phase 1 and cap device pixel ratio at 2 (quality tier).
- Quality tiers (Low / Medium / High): particle counts, bloom, light count, shadows, max DPR. Auto-pick from WebGL renderer string / measured FPS, overridable in Settings.
- Respect `SAVE.settings.reduced`: skip bobbing/particles, shorten tweens to ~60 ms.
- Keep the worker for generation/hints so level loads never block rendering.
- Budget targets (to validate in Phase 5): 60 fps on mid-range phone, < 16 ms frame JS on a full 8×11 board, p95 input→animation-start < 50 ms, initial transfer ≤ ~0.6 MB gzip (Phaser 411 KB + game code).

---

## 7. Migration phases

| Phase | Scope | Exit criteria | Status |
|---|---|---|---|
| **0. Prep** | Branch, vendor Phaser, extract pure engine + worker + save/economy, unit tests, Phaser scaffold, smoke + parity scripts, this plan | Unit 15/15, smoke 10/10, parity 15/15, zero console errors | **DONE** |
| **1. Renderer foundation** | Layout maths, texture baker, `GameScene` renders a real level from `G.state`, pointer + keyboard input with one-tap touch, hover/focus preview, resize | Level 1–2 playable start-to-finish on v2 scene with plain sprites (no fancy FX yet); layout matches legacy fit on phone + desktop | **DONE** — engine 15/15, layout 7/7, smoke 15/15, phase1 69/69 (DPR2 desktop + phone, level 1 win → level 2, level 31/70, cosmetics) |
| **2. Motion & FX** | Event→TweenChain director, roll/bump/land/collect/depart/reveal/gateOpen, particles, lantern glow, river animation, place palettes, reduced-motion path | All mechanics visually readable; feels better than legacy; 60 fps budget on reference phone | **DONE** — motion 49/49 (unreduced/reduced, rejects, reveal/gate, win cascade counts, twin rivers, resize-during-move); real-device 60 fps budget still to measure in Phase 5 |
| **3. Full game controller** | `loadLevel`, commit/undo, helpers (spare mat, whistle, hint via worker), tooltips, modes (journey/nightly/endless), autosave/resume, HUD | All 100 levels + nightly + endless playable in v2; save format and positions identical | **DONE** — unit 26/26, phase3 64/64 (helpers + hint fallback, tooltips, journey/nightly/endless, restart charge, autosave/resume + undo, audio synth ported early) |
| **4. Screens, PWA** | Title, map, shop (live previews from baked textures), settings, how-to, dialogs; restyled CSS; manifest icons; v2 service worker + update button | Full feature parity with legacy; installable/offline; shop/rooms polished | **DONE** — unit 33/33, phase4 88/88 (title/map/shop/settings/custom panda/pause/win/how/PWA offline/phone layout), sw-update 9/9; full legacy suites still green |
| **5. Verification & cutover** | Port e2e/nightly/persist/sw-update/mobile/playtest suites to v2, acceptance pass, perf + a11y audit, promote `v2/` to root, bump SW, update README/HANDOFF | All legacy suites pass against v2; legacy files removed; Pages serves new build | planned |

**Cutover note:** until Phase 5, root files stay the live game and `v2/` is served alongside (e.g. `/v2/`). At cutover either move `v2/*` to the root (favouring a simple static folder) or publish `v2/`; update the service worker cache name and bump `VERSION`.

---

## 8. Verification commands

```bash
# unit tests (pure engine + layout maths + audio/economy + screens/PWA, Node only) — 33 pass, ~17 s
cd v2 && node --test test/engine.test.mjs test/layout.test.mjs test/phase3-unit.test.mjs test/phase4-unit.test.mjs

# static server for repo root (any port; scripts default to 8123)
python3 -m http.server 8123 --directory . &

# browser suites (Playwright; installed outside repo in /tmp/pwrun here)
NODE_PATH=/tmp/pwrun/node_modules node v2/test/smoke.cjs       # 15/15, screenshots /tmp/v2-phase1-smoke*.png
NODE_PATH=/tmp/pwrun/node_modules node v2/test/phase1.cjs      # 69/69, screenshots /tmp/v2-phase1/*.png
NODE_PATH=/tmp/pwrun/node_modules node v2/test/phase2.cjs      # 49/49, screenshots /tmp/v2-phase2/*.png
NODE_PATH=/tmp/pwrun/node_modules node v2/test/phase3.cjs      # 64/64, screenshots /tmp/v2-phase3/*.png
NODE_PATH=/tmp/pwrun/node_modules node v2/test/phase4.cjs      # 88/88, screenshots /tmp/v2-phase4/*.png
NODE_PATH=/tmp/pwrun/node_modules node v2/test/sw-update.cjs   # 9/9 update button on a temp copy (port 8132)

# legacy ↔ v2 board parity
NODE_PATH=/tmp/pwrun/node_modules node v2/test/parity.cjs      # 15/15 identical boards
```

Phone network access for manual checks: `http://localhost:8123/v2/`.

---

## 9. Findings, risks, and decisions to make

**Phase 1 notes (resolved defaults):**

- **Hi-DPI strategy:** `Phaser.Scale.NONE` + manual `scale.resize(cssW*dpr, cssH*dpr)` with the scene's `world` container scaled by `dpr` (capped at 2). All layout, input hit-testing and scene coordinates stay in CSS pixels. Verified at DPR2 desktop (canvas 2200×1520) and phone 390×844 (canvas 780×1688).
- **Legacy hex quirk:** engine `DIRS` offset steps do not always match ideal pointy-top angles (even rows dir 1 is 3R at -30°, dir 2 points to -60°; odd rows dir 4 is 3R at 150°, dir 5 points to 120°). Parity/rules stay frozen; the scene derives arrow/tilt/roll angles from the actual next-cell pixel vector (`GameScene.troupeAngle`), documented in `layout.test.mjs`.
- **Phaser 4 Graphics facts:** `fillRadialGradient(x, y, innerR, outerR, stops)` takes 5 args (not 6); `fillStyle` needs numeric colours (hex strings render black); textures are baked at 2× via `Graphics.scaleCanvas(2,2)` + `generateTexture`, so `setScale` divides by `TEX_SCALE` while `setDisplaySize` uses CSS pixels.
- **Input semantics:** one-tap touch remembers the pressed troupe across pointer drift (`touch-action:none` + pointer capture + synthetic `press` fallback); busy gate rejects input while the move choreography runs; confirm mode arms on first tap and sends on second.

**Phase 2 notes (resolved defaults):**

- **Director shape:** `src/render/motion.js` (`MotionDirector`, `scene.motion`) owns the whole event→animation timeline: hop chain (`tweens.chain` on a proxy object with per-hop `onUpdate`), ghost lantern flights, lane pops/follower slides/tail refills, pip pulse, reveal/gate/reject FX and the win cascade. `GameScene` keeps the 11 layers and exposes hooks (`onMove`, `setGateOpen`, `animReveal`, `onReject`, `onWin`); `motion.counts` records moves/hops/lands/pops/departures/reveals/gates/bumps/pipPops/win cascades for tests.
- **Particles & FX textures:** white tintable `fx_ring`, `fx_star`, `fx_star4`, `fx_dust`, `fx_petal` baked at 2× in `bakeCommon`; reusable emitters `burst`, `stars`, `dust`, `trail`, `confetti`, `riverSparkles` live on the `fx`/`ambient` layers. Transient FX sprites tween themselves out and destroy; `fullBuild` removes them while keeping `fxG` alive (fixed a Phase 1 cleanup that destroyed `fxG`).
- **River lanes:** `GameScene.buildRiverLights` now builds `riverLanes` (`{li, queue, imgs, fx, cy, r, step, showCount, bob, glow, ring, nextLbl, entry, ...}`) and keeps `riverFronts` for Phase 1 tests. Popping a lane shifts the queue, slides followers, refills the visible window from the queue (also instantly in reduced motion) and updates the NEXT glow/label tint.
- **Win cascade:** fires non-blocking on the `win` event (~2.8 s game time; deterministic totals on a solved level with 4 mats: 38 rings, 9 bursts, 300 stars) while the DOM win dialog opens immediately. `styles.css` lightens `#winDlg`'s backdrop (rgba(3,7,18,0.22) + 2px blur) and gives its sheet a short pop so the cascade shows behind it; reduced motion counts the cascade but draws nothing.
- **Reduced motion:** no ambient tweens/particles, no confetti/river sparkles, no hop chain/ghost/rings/stars/confetti/win cascade; lane updates are instant and the move is a short tween. Counters still record logical events.
- **Headless timing:** Playwright SwiftShader renders ~7 fps, and Phaser's smoothed `delta` (≈16.7 ms/frame) makes game time run several times slower than wall time — Phase 2 tests use `settings.reduced` where possible and generous `waitForFunction` timeouts, with a small number of full-speed scenarios. Real-device 60 fps validation remains a Phase 5 item.
- **Bug caught by tests:** reduced `popLane` originally returned before refilling the visible lane window (lane shrank mid-move) and the blocked-reject path passed the session wrapper instead of `s.state` to `pathCells` (no blocker ring/✕); both fixed and pinned by `phase2.cjs`.

**Phase 3 notes (resolved defaults):**

- **Controller shape:** `src/main.js` owns the DOM HUD, mode/helper buttons, tooltips, dialogs, URL state and aria live; `GameSession` owns the rules-adjacent state (mode, `helpersUsed`, `spareUsed`, tagged undo snapshots, persist callback, async hint). `load(gen, level, {mode, fresh})` resumes a matching `save.current` by replaying its moves, rebuilds tagged undo snapshots during replay, and clears them on `fresh`.
- **Helpers & hint:** spare mat decrements inventory and calls `addSpareMat`; whistle wakes all sleepers and pushes an undoable snapshot; undo restores state, moves and history counts. `solutionHint` validates the exact next move by replaying the solution prefix + `stateKey`, falls back to worker `askHint`, and on worker failure refunds the cost and highlights a movable troupe. Highlight auto-clears after 3 s.
- **Modes, restart & save:** nightly board uses `dailyNumber(now)` with streak + `lastNightly`; endless uses `endlessStart(save)` and tracks `endlessBest`; only journey writes `save.current`. Win records stars (by helpers used), bamboo (half on repeats), unlocks/advances journey current to the next level with `moves: []`. Restart is free on a cleared level; an uncleared level after a move costs 25 coins with confirm dialog (or refuses when coins are short). `restartCharge(save, run, now)` gained an injectable clock.
- **Tooltips & dialogs:** first-encounter tips show once in legacy order (trio, rocks, sleepy, gates, misty, twin) and persist `seenTips`; restart/win/stuck/tooltip dialogs are DOM modals with Escape handling and an `ariaLive` region.
- **Audio:** `src/audio/AudioSys.js` ports the legacy Web Audio synth with an injectable `env`, lazy context creation on the first user gesture, master/music/SFX buses, settings-aware mute, pentatonic music loop, all SFX and `vibrate`. `MotionDirector` emits event sounds/vibrations (including reduced motion); `window.__audio` exposes the instance. Phaser itself creates an AudioContext at boot, so tests assert lazy init via `audio.ctx` rather than zero page contexts.
- **Tests & fixtures:** Phase 1/2 save fixtures seed all `seenTips` so tooltip modals don't intercept input, and the R-key check clicks through `#restartDlg`. New suites: `phase3-unit.test.mjs` (4 tests) and `phase3.cjs` (9 scenarios, 64 checks). Bug caught and fixed: replay undo snapshots kept the wrong moves/history counts while resuming.

**Phase 4 notes (resolved defaults):**

- **Boot & URL state:** a visit without a query boots the title screen and does not generate a level (`app.loaded=false`, `session.state=null`); `?level=N` / `?mode=nightly|endless` deep links bypass the title and boot straight into the game. Entering the game writes `?level=N` (or `?mode=...&level=N`); leaving the game screen clears the query and restores `document.title = "Lantern Tumble"`. Smoke now uses `?level=1` and `phase3.cjs` scenario H reloads land on the title before clicking Play.
- **Title art:** no large `hero.png` is shipped; `#heroCanvas` and `#winHero` are drawn procedurally by `previews.js` (`drawMascot`). `panda.png` is copied into `v2/` for the custom-panda setting and kept out of the service worker precache (runtime-cached only when used).
- **Screens & model:** `src/ui/model.js` is pure and unit-tested (20-item catalogue: 3 helpers / 5 pandas / 6 shapes / 6 patterns with legacy coin prices, 10:1 bamboo exchange 1/10/All, buy/own/equip, journey map of 10 places × 10 nodes). `screens.js` renders semantic DOM screens and wires buttons; `main.js` routes `screen`/HUD/dialog visibility. Shop previews draw from the same baked Phaser textures via DOM 2D canvases at DPR ≤ 2 (fallback circle before scene ready; `onSceneReady` redraws an open shop/how screen).
- **Custom panda:** `loadCustomPanda()` reads `./panda.png` only when `settings.customPanda` is on, reports `"Custom panda loaded"` / `"No panda.png found next to index.html"`, and stores it in a versioned CanvasTexture (`panda_custom_<version>_<colour>`) with the team-colour scarf painted over the art. Shop panda previews force procedural designs; `#shopPandaNote` explains the override. Turning it off clears the active image and the board rebuilds with procedural pandas.
- **Appearance rebuilds:** shape/pattern/panda/large-symbol/reduced/custom-panda changes mark the scene dirty and rebuild via `GameScene.refreshAppearance()` (`applyViewport(true)`) when the game is visible (or on the next level load). Large symbols bake `lantern_<shape>_<colour>_xl`; reduced motion comes from `save.settings.reduced`.
- **Dialogs & keys:** `P` opens the pause dialog on the game screen when no modal is open and focus is not in an input; `Escape` closes restart → tooltip → pause → reset in that order. Pause shows `Level N · M moves` and the restart charge label; cancelling a paid restart opened from pause returns to pause (`restartFrom`). Pause How opens the how-to screen; Quit clears the query to the title. Win adds `#winHero`, Map and Title buttons alongside Next/Replay, and Map/Title route through the screens module. Reset confirms via `#resetYes` → `store.clear()` + reload (seed init script uses a sessionStorage marker so it does not re-seed after reset).
- **PWA:** `manifest.webmanifest` carries standalone/portrait/theme metadata plus 4 icons (`icon.svg`, 192, 512, maskable 512) and `apple-touch-icon.png`/`favicon-32.png`; `sw.js` `VERSION` = `lantern-tumble-v2-p4-1` precaches every runtime file including all `src/**` modules and vendor Phaser using `Promise.allSettled`, skips waiting on install, handles `SKIP_WAITING`, deletes old caches + `clients.claim()` on activate, network-first navigation with cache fallback and cache-first assets. `src/platform/pwa.js` ports install prompt, iOS hint, SW registration, controllerchange/updatefound/waiting detection, `visibilitychange` → `reg.update()`, `updateApp()` posting `SKIP_WAITING` and reloading (900 ms fallback). `phase4-unit.test.mjs` checks every `src/**/*.js` is in `CORE`; `sw-update.cjs` copies `v2/` to a temp dir served at root on port 8132, swaps `VERSION` + appends a build marker, and verifies the Update button reloads onto the new cache.
- **Tests & quirks:** new suites `phase4-unit.test.mjs` (7 tests) and `phase4.cjs` (8 scenarios, 88 checks: A title/nav/deep link, B map, C shop/exchange/buys/board appearance, D settings/custom panda/large symbols/reduced/reset, E pause/paid restart/win Map/Title, F how-to, G PWA manifest/SW/install/offline play, H phone 390×844@2x layout) plus `sw-update.cjs` (9 checks). Headless SwiftShader `page.click("#btnPlay")` can stall after heavy flows, so phase4 uses programmatic `.click()` for screen/level-loading buttons while keeping real keyboard/click coverage for install/update/pause dialogs. Fixed a date-sensitive engine test by pinning `restartCharge(..., new Date(2027,0,1))` (the environment clock rolled to Jan 1 2027); no engine semantics changed.
- **Regression check:** after Phase 4, smoke 15/15, phase1 69/69, phase2 49/49, phase3 64/64, parity 15/15 and unit 33/33 all still pass.

**Finding (already hit in the scaffold):** Phaser 4.3.0 **camera-wide external filters**
(`cameras.main.filters.external.addVignette`) blanked almost the entire scene under
headless Chromium + SwiftShader — the scene rendered correctly the moment the filter was
removed. Object-level `filters.internal.addGlow` on the moon worked fine. Until this is
understood on real GPUs, use **drawn overlays and per-object effects**; add camera
post-processing only after testing on real hardware and keeping a non-filter fallback.

**Risks / to investigate**

- **Hi-DPI crispness** — resolved in Phase 1 (`Scale.NONE` + manual backing store at capped DPR2, world scaled by DPR); real-device check still pending in Phase 5.
- **WebGL fallback** — Canvas renderer in 4.3 lacks filters/lighting/gradients; Phase 1 keeps `Phaser.AUTO` + a toast notice when falling back, flat-canvas visual parity still to verify.
- **Phaser 4 freshness** — v4 is newer than the widely known v3; pin 4.3.0 and rely on the shipped `types/phaser.d.ts` + `skills/` docs. Do not copy v3-only APIs.
- **Bundle weight** — 411 KB gzip Phaser on first load; service-worker precache solves repeat visits; keep an eye on mobile cold start.
- **Generator parity** — any future generator change must be a deliberate versioned decision (save compatibility), not an accident. The parity test only samples 15 levels; re-run a full 100-level check before cutover.
- **Scope** — Phases 2–4 are done; Phase 5 (verification/cutover) remains. Keep the pure engine and its tests green at every step so the game is always playable.

**Decisions to confirm with the owner (defaults chosen)**

1. **Look:** 2D WebGL "lit paper-diorama" (chosen default) vs pushing toward a 3D set-piece using Phaser 4.3 `World3D`.
2. **Menu UI:** keep DOM screens restyled (default — accessible, fast) vs moving everything into Phaser.
3. **Art source:** procedural baked textures (default — zero asset pipeline) vs illustrated sprites dropped into `public/assets`.
4. **Canvas fallback:** flat fallback with notice (default) vs block non-WebGL browsers.

---

## 10. What exists on this branch right now

- `v2/vendor/phaser/` — Phaser 4.3.0 ESM + licence (from npm `phaser@4.3.0`).
- `v2/src/engine/` — the complete pure rules engine, generator, solver/bots, economy, module worker + client, exported via `index.js`.
- `v2/src/state/save.js` — save defaults/validation/two-store persistence with injectable storage.
- `v2/src/game/context.js`, `v2/src/game/session.js` — full `GameSession` controller (load/resume replay, tryMove with busy gate, tagged undo, restart, hover/focus/confirm, helpers, async hint, persist callback, events) shared by the DOM HUD and scene.
- `v2/src/audio/AudioSys.js` — legacy Web Audio synth port (`AudioSystem`, singleton `audio`, `vibrate`), injectable env, Node-safe.
- `v2/src/render/layout.js`, `palettes.js`, `textures.js`, `motion.js`, `GameScene.js` — pure layout maths, 10 place palettes, 2× procedural texture baker (incl. white FX sprites), the `MotionDirector` (hops, lantern pops, lane refills, pip pulse, rejects, reveal/gate, helper whistle/spare/hint FX, event audio, win cascade, reduced path, counters) and the live Phaser `GameScene` (scenery, river lanes with NEXT ring + followers, mats with pandas/carried pips, troupes with arrows/scarves/blankets, hover/focus previews with blocker marks, DPR-aware resize, pointer + keyboard input, `H` hint / `R` restart).
- `v2/index.html`, `v2/styles.css`, `v2/src/main.js` — app shell with title/map/shop/settings/how screens, game screen with DOM HUD (level/place, mode label, meta chips, streak badge, next-colour dot, lanterns left, free mats, moves, Undo/Restart/Pause), helper dock (spare mat / whistle / hint with badges), mode bar (journey/nightly/endless), dock hint, toast, tooltip, restart, win (mascot, stars, Next/Map/Replay/Title), stuck (spare/undo/restart/close), pause and reset dialogs, aria live, loading overlay; default title boot plus `?level=N` and `?mode=nightly|endless` deep links; exposes `window.__app`, `window.__session`, `window.__game`, `window.__scene`, `window.__audio`.
- `v2/src/ui/model.js`, `previews.js`, `screens.js` — pure shop/exchange/purchase/equip/map model (DOM-free, unit tested), canvas previews for shop/how/mascot from baked Phaser textures, and the DOM screens + dialog wiring (title, map, shop, settings, how-to, pause, reset).
- `v2/src/platform/pwa.js` — install prompt, iOS hint, service worker registration, waiting/installed update detection and `SKIP_WAITING` + reload.
- `v2/sw.js`, `v2/manifest.webmanifest`, icons and `v2/panda.png` — versioned service worker precache (`lantern-tumble-v2-p4-1`, every runtime file incl. all `src/**` modules), installable manifest (standalone, svg/192/512/maskable icons), and optional custom panda artwork.
- `v2/src/render/textures.js` — also bakes versioned custom panda CanvasTextures when `panda.png` is active (`panda_custom_<v>_<colour>` with team scarf painted over).
- `v2/test/engine.test.mjs` — 15/15 pass.
- `v2/test/layout.test.mjs` — 7/7 pass.
- `v2/test/smoke.cjs` — 15/15 pass (boot, Phaser 4.3.0 WebGL, worker, level 1 state, scene layers/views, HUD, DPR1 canvas, resize, screenshots).
- `v2/test/phase1.cjs` — 69/69 pass (DPR2 render + hover preview + resize + stuck dialog; mouse/keyboard play with undo/restart/busy gate/win/next level/save; unreduced choreography; mobile touch layout/tap/remembered press on drift; confirm mode; cosmetics; level 31 rocks/gates/sleepers/reject toast; level 70 twin rivers/3 mats).
- `v2/test/phase2.cjs` — 49/49 pass (FX textures/emitters/lanes; unreduced hop chain + busy gate + counters + FX cleanup; blocked/sleepy/noMat rejects; reveal x2 + gateOpen; full unreduced win cascade + lightened dialog backdrop + exact cascade totals; reduced path + direct lane pop + resize during move + reduced win; twin-river lane pops/reveal/gate).
- `v2/test/phase3-unit.test.mjs` — 4 tests: fake AudioContext buses/settings/SFX/music, economy helpers (`dailyNumber`, `journeyContinueLevel`, `endlessStart`, `levelDone`, `starsFor`, `restartCharge`), 5-mat layout fit.
- `v2/test/phase3.cjs` — 64/64 pass (A helpers spare/hint/fallback/inventory, B whistle unreduced + undo, C tooltips order/seen/Escape/move trigger, D journey win/2-star/replay/half-reward/next, E nightly fixed date/streak/current preserved/continue journey, F endless deep link/best/next/switch, G restart charge dialog/keep/pay/refusal/cleared free, H autosave/resume reload/undo after reload/fresh, I fake audio unlock/buses/mute/SFX-only).
- `v2/test/phase4-unit.test.mjs` — 7 tests: 20-item catalogue/prices/statuses, exchange math/refusals, buy/equip rules, baseline ownership, map unlock/current/stars, manifest+icons+SW CORE coverage, PWA install/update plumbing with fake env.
- `v2/test/phase4.cjs` — 88/88 pass (A title boot/mascot/badges/Nightly/Endless/Play/deep link, B map 10×10 nodes/stars/locked click/load level, C shop 20 painted previews/exchange 1,10,All/purchases/equip/persistence/board appearance, D settings persistence/custom panda note+textures/large symbols/reduced/reset keep+reload, E pause P/Escape/restart link/How/Quit/resume/paid restart/win Map+Title/winQuit, F how-to diagram+copy, G manifest/icons/SW cache/install prompt/update hidden/offline reload+level, H phone 390×844@2x title/map/shop/settings/how/game fit + screenshots).
- `v2/test/sw-update.cjs` — 9/9 pass on a temp copy of `v2/` (initial cache version, button appears on new worker, tap reloads to new build/cache, update hidden again, no page errors).
- `v2/test/parity.cjs` — 15/15 sampled levels byte-identical to legacy `findLevel()`.
