# Lantern Tumble

A calm colour-matching escape puzzle: tumble panda troupes off the meadow, land them on tea mats, and feed them the lanterns drifting down the river. Plain HTML/CSS/JS, no build step, no network calls, fully playable offline.

## Adding the hero artwork

1. Save your mascot image as `hero.png` in this folder (same folder as `index.html`).
2. If it is missing, the game falls back to a drawn panda automatically — nothing breaks.

## Making icons

1. Open `make-icons.html` in a browser (with `hero.png` beside it).
2. Download `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` and `apple-touch-icon.png` and place them beside `index.html`.
3. The game also works without them (the manifest falls back to `icon.svg`), but PNGs give the best home-screen result.

## Run locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000/ . (A service worker needs http or https, not a `file://` URL.)

## Deploy

Upload the whole folder to any static host (GitHub Pages, Netlify, Vercel, itch.io, your own server). Relative paths keep it working inside a subfolder.

## Install

- **Android / desktop Chrome:** open the game, then tap the **Install** button on the title screen when it appears.
- **iPhone / iPad:** open the game in Safari, tap **Share → Add to Home Screen**.

## Self-tests

Open `index.html?test=1` to run the built-in checks (generation, determinism, counts, undo, stuck logic, monotonicity, corrupt-save recovery, the spare mat, and the bamboo reward curve).

## Controls

Tap a troupe to tumble it. Keyboard: arrows move focus, Enter taps, U undoes, H hints, Esc pauses.
