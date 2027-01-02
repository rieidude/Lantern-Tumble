# Lantern Tumble

A calm colour-matching escape puzzle: tumble panda troupes off the meadow, land them on tea mats, and feed them the lanterns drifting down the river. A standalone, offline-first PWA — static files only, no build step, no runtime network calls.

The board is rendered with a vendored Phaser 4.3.0 (WebGL); screens, dialogs and the HUD are semantic DOM. The rules engine and save format are unchanged from the original build; the journey now runs 200 levels with ten colours, and the generator's difficulty curve was retuned in v2.1 (see `DIFFICULTY_200_PLAN.md`).

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000/ . A service worker needs `http://` or `https://`, not a `file://` URL.

Deep links: `?level=N` jumps straight into journey level N, `?mode=nightly` opens tonight's nightly level, `?mode=endless` opens endless at your best-level start.

## Deploy

Upload the whole folder to any static host (GitHub Pages, Netlify, Vercel, itch.io, your own server). All paths are relative, so it works from a subfolder. To publish only what players need, ship `index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, `src/`, `vendor/`, the icon files and `panda.png` — tests, docs and `package.json` are dev-only.

## Install

- **Android / desktop Chrome:** open the game, then tap the **Install** button on the title screen when it appears.
- **iPhone / iPad:** open the game in Safari, tap **Share → Add to Home Screen**.

## Controls

Tap a troupe to tumble it. Keyboard: arrows / Tab move focus, Enter taps, U or Ctrl+Z undoes, H hints, P or Esc pauses, R restarts. Settings has confirm-before-move, large colour symbols, reduced motion and custom panda artwork.

## Modes

- **Journey** — 200 levels across 20 places; progress auto-saves. The journey is
  sequential: you can only open the level you have reached, and a level you
  cannot finish can be **skipped for 50 coins**.
- **Nightly** — one deterministic level per calendar day with a streak.
- **Endless** — unlocked from level 21; difficulty starts from your best level.

## Custom panda artwork

Drop a transparent `panda.png` next to `index.html` and turn on **Settings → Custom panda artwork**. While the toggle is off the file is never requested, so a missing PNG cannot break anything.

## Offline & updates

On first load the service worker caches the game so it plays offline afterwards. When a new build is deployed, an **Update ready - tap to refresh** button appears on the title screen; tapping it switches to the new build.

## Icons

`icon.svg`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` and `favicon-32.png` are already generated and shipped; the manifest points at them.

## Development & tests

No install is needed to run or ship the game. The Node unit tests run with the built-in runner:

```bash
npm test          # 44 tests: engine, layout, phase3-unit, phase4-unit, fixture (200-level frozen boards)
```

Browser suites use Playwright against a local server on port 8123:

```bash
npm run serve &                                  # python3 -m http.server 8123
node test/smoke.cjs      # also phase1.cjs, phase2.cjs, phase3.cjs, phase4.cjs, phase5.cjs
node test/e2e.cjs        # also nightly.cjs, persist.cjs, mobile.cjs, sw-update.cjs
node test/playtest.mjs   # difficulty playtest (pure Node)
node test/make-fixture.mjs  # regenerate test/fixtures/boards.json after a generator change
```

See `HANDOFF.md` for architecture, the file inventory and the full test list, `RECODE_PLAN.md` for the v2 recode plan and audit results, `PROGRESS_GATE_PLAN.md` for the journey gate and the level skip, and `DIFFICULTY_200_PLAN.md` for the v2.1 difficulty contract and the 200-level journey.
