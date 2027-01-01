# Lantern Tumble — v2 Graphics Recode Plan

**Branch:** `recode/v2-graphics`
**Scaffold:** `v2/` (legacy game at the repo root is untouched and still the shippable build)
**Status:** Phase 0 (preparation) complete — stack proven, pure engine extracted and tested, parity with legacy boards verified.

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
  index.html                 # import map (phaser -> vendor), module entry, probe overlay (scaffold only)
  styles.css
  vendor/phaser/
    phaser.esm.min.js        # Phaser 4.3.0, self-contained ESM
    LICENSE.md
  src/
    main.js                  # boots Phaser.Game + worker + probes (scaffold entry; becomes app boot)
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
    render/                  # PHASE 1+ (only scaffoldScene.js exists now)
      app.js                 # Phaser.Game factory / config / quality tiers
      textures/              # boot-time baked sprite atlases (panda, lanterns, tiles, props, particles)
      scenes/GameScene.js    # board scene (layers, input, render from G.state)
      scenes/HudScene.js     # optional in-canvas crisp HUD over the board
      layers/                # sky, river, meadow, props, troupes, mats, fx
      anim/                  # event → TweenChain choreography (reduced-motion aware)
    game/                    # PHASE 3 — session/controller: loadLevel, commitMove, undo, helpers, modes, hint
    ui/                      # PHASE 4 — DOM screens (title/map/shop/settings/how) + dialogs + HUD bindings
    audio/                   # PHASE 4 — port of AudioSys (Web Audio synth)
    platform/                # PHASE 4 — PWA install/update, SW registration, haptics
  test/
    engine.test.mjs          # DONE — 15 node:test cases (legacy self-tests 1–13 + save/economy/fallback)
    smoke.cjs                # DONE — Playwright smoke for the Phaser scaffold (10 checks)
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
| **1. Renderer foundation** | Layout maths, texture baker, `GameScene` renders a real level from `G.state`, pointer + keyboard input with one-tap touch, hover/focus preview, resize | Level 1–2 playable start-to-finish on v2 scene with plain sprites (no fancy FX yet); layout matches legacy fit on phone + desktop | next |
| **2. Motion & FX** | Event→TweenChain director, roll/bump/land/collect/depart/reveal/gateOpen, particles, lantern glow, river animation, place palettes, reduced-motion path | All mechanics visually readable; feels better than legacy; 60 fps budget on reference phone | planned |
| **3. Full game controller** | `loadLevel`, commit/undo, helpers (spare mat, whistle, hint via worker), tooltips, modes (journey/nightly/endless), autosave/resume, HUD | All 100 levels + nightly + endless playable in v2; save format and positions identical | planned |
| **4. Screens, audio, PWA** | Title, map, shop (live previews from baked textures), settings, how-to, dialogs; restyled CSS; audio port; manifest icons; v2 service worker + update button | Full feature parity with legacy; installable/offline; shop/rooms polished | planned |
| **5. Verification & cutover** | Port e2e/nightly/persist/sw-update/mobile/playtest suites to v2, acceptance pass, perf + a11y audit, promote `v2/` to root, bump SW, update README/HANDOFF | All legacy suites pass against v2; legacy files removed; Pages serves new build | planned |

**Cutover note:** until Phase 5, root files stay the live game and `v2/` is served alongside (e.g. `/v2/`). At cutover either move `v2/*` to the root (favouring a simple static folder) or publish `v2/`; update the service worker cache name and bump `VERSION`.

---

## 8. Verification commands

```bash
# unit tests (pure engine, Node only) — 15 pass, ~11 s
cd v2 && node --test test/engine.test.mjs

# static server for repo root (any port; scripts default to 8123)
python3 -m http.server 8123 --directory . &

# Phaser scaffold smoke (Playwright; installed outside repo in /tmp/pwrun here)
NODE_PATH=/tmp/pwrun/node_modules node v2/test/smoke.cjs       # 10/10, screenshots /tmp/v2-scaffold*.png

# legacy ↔ v2 board parity
NODE_PATH=/tmp/pwrun/node_modules node v2/test/parity.cjs      # 15/15 identical boards
```

Phone network access for manual checks: `http://localhost:8123/v2/`.

---

## 9. Findings, risks, and decisions to make

**Finding (already hit in the scaffold):** Phaser 4.3.0 **camera-wide external filters**
(`cameras.main.filters.external.addVignette`) blanked almost the entire scene under
headless Chromium + SwiftShader — the scene rendered correctly the moment the filter was
removed. Object-level `filters.internal.addGlow` on the moon worked fine. Until this is
understood on real GPUs, use **drawn overlays and per-object effects**; add camera
post-processing only after testing on real hardware and keeping a non-filter fallback.

**Risks / to investigate**

- **Hi-DPI crispness** — Phaser 4 canvas sizing under `Scale.RESIZE` vs devicePixelRatio; pick an explicit strategy (resolution/zoom cap) in Phase 1.
- **WebGL fallback** — Canvas renderer in 4.3 lacks filters/lighting/gradients; decide minimum experience and messaging.
- **Phaser 4 freshness** — v4 is newer than the widely known v3; pin 4.3.0 and rely on the shipped `types/phaser.d.ts` + `skills/` docs. Do not copy v3-only APIs.
- **Bundle weight** — 411 KB gzip Phaser on first load; service-worker precache solves repeat visits; keep an eye on mobile cold start.
- **Generator parity** — any future generator change must be a deliberate versioned decision (save compatibility), not an accident. The parity test only samples 15 levels; re-run a full 100-level check before cutover.
- **Scope** — Phase 2/3 are the bulk of the work; keep the pure engine and its tests green at every step so the game is always playable.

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
- `v2/src/render/scaffoldScene.js` + `v2/src/main.js` + `v2/index.html` — working Phaser 4 proof scene (sky gradient, glow-filtered moon, river, tweened lanterns, particles, hex meadow, panda tokens) with live probe overlay and worker-generated level-1 readout.
- `v2/test/engine.test.mjs` — 15/15 pass.
- `v2/test/smoke.cjs` — 10/10 pass (zero console/page errors, WebGL active, worker generated level 1, tweens live, resize works).
- `v2/test/parity.cjs` — 15/15 sampled levels byte-identical to legacy `findLevel()`.
