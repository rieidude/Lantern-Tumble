# Lantern Tumble v2 — graphics recode (Phaser 4)

This folder is the Phaser 4 recode described in [`../RECODE_PLAN.md`](../RECODE_PLAN.md).
The legacy game at the repo root is untouched and remains the live build until cutover.

**Status: Phase 2 (motion & FX) complete.** A real `GameScene` renders a live level,
plays it with mouse / touch / keyboard, previews moves on hover or focus, and runs a
Phaser 4 motion & FX director for troupe hops, lantern pops, rejects, reveals, gates
and the win cascade (with a quiet reduced-motion path). Rules, generation and parity
stay in the pure engine.

## Run it

From the repo root (no install, no build):

```bash
python3 -m http.server 8123
# open http://localhost:8123/v2/  or  http://localhost:8123/v2/?level=31
```

`?level=N` (1–100) loads a specific journey level; otherwise the level from the save
(`lanternTumble.save.v1`) resumes. Level generation runs in the module worker and the
next level is pre-generated.

Controls:

- **Mouse:** hover a panda to preview its path; click to send the troupe.
- **Touch:** single tap sends the pressed troupe even if the finger drifts.
- **Keyboard:** `←/→` (or `↑/↓`) cycle focus, `Enter`/`Space` send, `Escape` clears,
  `U` / `Ctrl+Z` undo, `R` restart.
- **Confirm mode** (`save.settings.confirm`): first tap arms the troupe, second sends.
- **Reduced motion** (`save.settings.reduced`): skips idle motion, particles, ghost
  flights and the win cascade, keeps instant lane updates and shortens the move tween.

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
  plays the z-z-z shake; noMat pulses every mat; invalid gives a tiny nudge.
- **reveal / gateOpen** — blankets fly off with a "!" sparkle and pandas pop in; gate
  frame bounces, badge redraws to its check mark, ring/stars/burst fire.
- **win** — non-blocking ~2.8 s cascade: river pop wave, double gold mat rings, eight
  meadow fireworks (ring + glow + star + burst) and drifting petals, while the DOM win
  sheet lands on a lightened backdrop so the celebration shows behind it.
- **Reduced motion** — everything collapses to short tween(s) or instant lane/state
  updates: no ambient particles/tweens, no ghost/ghost flight, no rings/stars/confetti,
  no win cascade. Counters still record moves/hops/lands/pops/departures/reveals/gates/
  bumps/win cascades (`motion.counts`) so tests can assert the full timeline.
- **Particles/FX textures** — white tintable `fx_ring`, `fx_star`, `fx_star4`, `fx_dust`
  and `fx_petal` are baked at 2× alongside the Phase 1 textures; reusable emitters
  (`burst`, `stars`, `dust`, `trail`, `confetti`, `riverSparkles`) live in the `fx` and
  `ambient` layers.

## Test it

```bash
cd v2
node --test test/engine.test.mjs test/layout.test.mjs   # 15 engine + 7 layout tests, no browser needed

# with the static server running (see above) and Playwright available:
NODE_PATH=/tmp/pwrun/node_modules node test/smoke.cjs    # 15 boot/render/resize checks
NODE_PATH=/tmp/pwrun/node_modules node test/phase1.cjs   # 69 gameplay/input/UX checks + screenshots
NODE_PATH=/tmp/pwrun/node_modules node test/phase2.cjs   # 49 motion & FX checks + screenshots
NODE_PATH=/tmp/pwrun/node_modules node test/parity.cjs   # 15 boards identical to legacy
```

`phase1.cjs` writes screenshots to `/tmp/v2-phase1/` and `phase2.cjs` to
`/tmp/v2-phase2/` (override with `V2_SHOTS`). Headless SwiftShader is slow (~7 fps, so
Phaser's smoothed delta makes game time run several times slower than wall time); the
suites use `settings.reduced` where possible, DPR1 except where DPR2 is explicitly
checked, and generous timeouts.

## Layout

- `vendor/phaser/` — pinned `phaser@4.3.0` ESM bundle (`dist/phaser.esm.min.js`, MIT) + `LICENSE.md`. Resolved by the import map in `index.html`; nothing else is fetched at runtime.
- `src/engine/` — pure rules, hex maths, generator, solver/bots, economy, worker + client. No DOM, no Phaser; runs in Node, browser and the module worker.
- `src/state/save.js` — save schema, sanitising, newest-wins two-store persistence.
- `src/game/` — `context.js` (shared `ctx = { session, save }`) and `session.js` (`GameSession`: load, tryMove, undo, restart, hover/focus, confirm mode, events; no Phaser/DOM).
- `src/render/` — `layout.js` (pure hex/layout maths, unit tested), `palettes.js` (10 place palettes), `textures.js` (procedural 2× texture baker for hex tiles, pandas, lanterns, mats, props, white FX sprites), `motion.js` (`MotionDirector`: event → tween/particle/win choreography, reduced-motion path, counters), `GameScene.js` (Phaser scene: scenery, river lanes, mats, troupes, previews, input, motion hooks).
- `src/main.js` — app boot: save/session wiring, worker generation, DOM HUD/dialogs, Phaser game; exposes `window.__app`, `window.__session`, `window.__game`, `window.__scene`.
- `test/` — `engine.test.mjs`, `layout.test.mjs` (node:test), `smoke.cjs`, `phase1.cjs`, `phase2.cjs`, `parity.cjs` (Playwright, optional).

## Ground rules for new code

1. `src/engine/` stays pure — no imports from `render/`, `ui/`, `game/` or Phaser. Export new engine helpers from `src/engine/index.js` and add a unit test.
2. The generator's RNG call order is frozen: changing it changes levels and breaks save compatibility. `parity.cjs` guards a sample; re-check all 100 levels before cutover.
3. Phaser 4 APIs only — check `node_modules/phaser/types/phaser.d.ts` or the `skills/` docs shipped inside the `phaser@4.3.0` npm package when unsure. WebGL-only features (filters, lighting, shaders, gradients) must be guarded with `this.renderer.type === Phaser.WEBGL`.
4. The engine's legacy `DIRS` offset steps do not always line up with the ideal pointy-top angles: on even rows dir 1 spans 3R at -30° and dir 2 points to -60°; on odd rows dir 4 spans 3R at 150° and dir 5 points to 120°. Rules/parity must not change; the scene derives arrow/tilt/roll angles from the actual next-cell pixels (`GameScene.troupeAngle`), pinned by `layout.test.mjs`.
5. Avoid camera-wide external filters for now: `addVignette` on the main camera blanked the scene under headless SwiftShader in Phaser 4.3.0. Object-level `filters.internal.addGlow` works; drawn gradient overlays work.
6. Hi-DPI: the game uses `Phaser.Scale.NONE`, sizes the canvas backing store to `css * dpr` (dpr capped at 2), and scales the scene's `world` container by `dpr`; all layout/input maths stays in CSS pixels.
7. New dependencies get vendored under `vendor/` with their licence and wired through the import map — the game must keep running from a plain static server with no build step.

## Updating Phaser

```bash
npm pack phaser@<version>    # or npm install --prefix /tmp phaser@<version>
cp package/dist/phaser.esm.min.js v2/vendor/phaser/
cp package/LICENSE.md v2/vendor/phaser/
```
Then re-run `smoke.cjs`, `phase1.cjs` and check `package.json`'s pinned version.
