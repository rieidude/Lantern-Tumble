// Lantern Tumble v2 entry point: boots the session, DOM HUD and Phaser scene.
import Phaser from "phaser";
import { COLOURS, PLACES, startWorker, genLevel } from "./engine/index.js";
import { createSaveStore } from "./state/save.js";
import { ctx } from "./game/context.js";
import { GameSession, colourInfo } from "./game/session.js";
import { GameScene } from "./render/GameScene.js";
import { paletteIndexForLevel } from "./render/palettes.js";

const $ = (id) => document.getElementById(id);
const clampLevel = (n) => Math.max(1, Math.min(100, Math.round(Number(n) || 1)));

const params = new URLSearchParams(location.search);
const store = createSaveStore();
const save = store.load();

const startLevel = (() => {
  const q = parseInt(params.get("level"), 10);
  if (Number.isFinite(q)) return clampLevel(q);
  if (save.current && save.current.mode === "journey" && save.current.level) return clampLevel(save.current.level);
  return 1;
})();

const session = new GameSession({ save });
ctx.session = session;
ctx.save = save;
window.__session = session;

const app = (window.__app = {
  phaser: Phaser.VERSION,
  ready: false,
  loaded: false,
  sceneReady: false,
  renderer: null,
  worker: false,
  level: startLevel,
  genMs: 0,
  error: null,
});

/* ---------------- DOM HUD ---------------- */
const el = {
  level: $("levelLabel"), place: $("placeLabel"),
  nextDot: $("hudNext"), left: $("hudLeft"), mats: $("hudMats"), moves: $("hudMoves"),
  btnPrev: $("btnPrevLevel"), btnNext: $("btnNextLevel"),
  btnUndo: $("btnUndo"), btnRestart: $("btnRestart"),
  dockHint: $("dockHint"), toast: $("toast"),
  winDlg: $("winDlg"), winText: $("winText"), winStars: $("winStars"), winNext: $("winNext"), winReplay: $("winReplay"),
  stuckDlg: $("stuckDlg"), stuckUndo: $("stuckUndo"), stuckRestart: $("stuckRestart"),
  loading: $("loading"),
};

const DEFAULT_HINT = "Tap a panda to send its troupe to a free mat — match the lantern colours down the river.";

let toastTimer = 0;
function toast(text) {
  if (!el.toast) return;
  el.toast.textContent = text;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2400);
}

function hideDialogs() {
  if (el.winDlg) el.winDlg.hidden = true;
  if (el.stuckDlg) el.stuckDlg.hidden = true;
}

function setLoading(on, text) {
  if (!el.loading) return;
  const lbl = el.loading.querySelector("[data-loading-text]");
  if (text && lbl) lbl.textContent = text;
  el.loading.hidden = !on;
}

function updateHud() {
  const s = session.state;
  if (el.level) el.level.textContent = "Level " + session.level;
  const place = PLACES[paletteIndexForLevel(session.level)] || "";
  if (el.place) el.place.textContent = place;
  document.title = "Lantern Tumble · Level " + session.level;
  if (el.btnPrev) el.btnPrev.disabled = session.loading || session.animBusy || session.level <= 1;
  if (el.btnNext) el.btnNext.disabled = session.loading || session.animBusy || session.level >= 100;
  if (!s) {
    if (el.left) el.left.textContent = "…";
    if (el.mats) el.mats.textContent = "…";
    if (el.moves) el.moves.textContent = "0";
    if (el.btnUndo) el.btnUndo.disabled = true;
    if (el.btnRestart) el.btnRestart.disabled = true;
    if (el.dockHint) el.dockHint.textContent = "Loading the meadow…";
    return;
  }
  const left = s.rivers.reduce((a, l) => a + l.length, 0);
  if (el.left) el.left.textContent = String(left);
  const front = (s.rivers.find(l => l.length) || [])[0];
  if (el.nextDot) {
    if (front) {
      const hex = colourInfo(front.c).hex;
      el.nextDot.style.background = hex;
      el.nextDot.style.borderColor = "rgba(255,255,255,.75)";
      el.nextDot.title = "Next lantern: " + colourInfo(front.c).name;
    } else {
      el.nextDot.style.background = "transparent";
      el.nextDot.style.borderColor = "rgba(255,255,255,.25)";
      el.nextDot.title = "River empty";
    }
  }
  const freeMats = s.mats.filter(m => m.troupeId == null).length;
  if (el.mats) el.mats.textContent = String(freeMats);
  if (el.moves) el.moves.textContent = String(session.moves);
  if (el.btnUndo) el.btnUndo.disabled = session.animBusy || session.loading || session.undoStack.length === 0;
  if (el.btnRestart) el.btnRestart.disabled = session.animBusy || session.loading;
  if (el.dockHint) {
    if (session.loading) el.dockHint.textContent = "Growing the meadow…";
    else if (s.status === "win") el.dockHint.textContent = "Every lantern has been fed. Lovely work!";
    else if (s.status === "stuck") el.dockHint.textContent = "No free mat matches the next lantern — undo a move or restart.";
    else if (session.pendingConfirm != null) el.dockHint.textContent = "Tap the glowing panda again to send that troupe.";
    else el.dockHint.textContent = DEFAULT_HINT;
  }
}

/* ---------------- level loading ---------------- */
const levelCache = new Map();
let loadSerial = 0;

async function getLevel(n) {
  if (levelCache.has(n)) return levelCache.get(n);
  const gen = await genLevel(n, 0);
  if (gen) levelCache.set(n, gen);
  return gen;
}
function pregen(n) {
  if (n < 1 || n > 100 || levelCache.has(n)) return;
  getLevel(n).catch(() => {});
}

let currentLevel = startLevel;
async function loadLevel(n) {
  n = clampLevel(n);
  const serial = ++loadSerial;
  app.error = null;
  session.setLoading(true);
  setLoading(true, "Growing level " + n + "…");
  const t0 = performance.now();
  let gen = null;
  try { gen = await getLevel(n); } catch (e) { gen = null; }
  if (serial !== loadSerial) return;
  if (!gen) {
    app.error = "generation failed";
    session.setLoading(false);
    setLoading(false);
    toast("Could not grow that level — please try again.");
    return;
  }
  app.genMs = Math.round(performance.now() - t0);
  currentLevel = n;
  app.level = n;
  session.load(gen, n);
  hideDialogs();
  try { history.replaceState(null, "", "?level=" + n); } catch (e) {}
  save.current = { mode: "journey", level: n, moves: [] };
  store.save(save);
  setLoading(false);
  updateHud();
  app.loaded = true;
  if (app.sceneReady) app.ready = true;
  pregen(n + 1);
}

/* ---------------- session events ---------------- */
const REJECT_MSG = {
  blocked: "That path is blocked — try another panda or undo.",
  sleepy: "That panda is asleep. Move a neighbour away to wake it.",
  noMat: "Every mat is busy — feed a lantern to free one up.",
  invalid: "That troupe can't move right now.",
};

session.on("state", () => updateHud());
session.on("level", () => { hideDialogs(); updateHud(); });
session.on("hover", () => updateHud());
session.on("reject", (p) => {
  updateHud();
  toast(REJECT_MSG[p.reason] || REJECT_MSG.invalid);
});
session.on("confirm", () => {
  updateHud();
  toast("Tap the same panda again to send it.");
});
session.on("undo", () => { hideDialogs(); updateHud(); });
session.on("restart", () => { hideDialogs(); updateHud(); });

function showWin() {
  const stars = 3; // no helpers are used in journey play
  const prev = save.stars[currentLevel] || 0;
  save.stars[currentLevel] = Math.max(prev, stars);
  save.unlocked = Math.max(save.unlocked || 1, Math.min(100, currentLevel + 1));
  save.current = { mode: "journey", level: currentLevel, moves: session.history.slice() };
  store.save(save);
  if (el.winText) {
    const ms = session.moves;
    el.winText.textContent = "Level " + currentLevel + " cleared in " + ms + " move" + (ms === 1 ? "" : "s") + ". The lanterns are glowing.";
  }
  if (el.winStars) el.winStars.textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
  if (el.winNext) {
    const last = currentLevel >= 100;
    el.winNext.textContent = last ? "Journey complete" : "Next level";
    el.winNext.disabled = last;
  }
  if (el.winDlg) el.winDlg.hidden = false;
  if (el.winNext && !el.winNext.disabled) el.winNext.focus({ preventScroll: true });
  updateHud();
}

function showStuck() {
  if (el.stuckDlg) el.stuckDlg.hidden = false;
  if (el.stuckUndo) el.stuckUndo.focus({ preventScroll: true });
}

session.on("win", () => showWin());
session.on("stuck", () => showStuck());

/* ---------------- buttons ---------------- */
if (el.btnPrev) el.btnPrev.addEventListener("click", () => { if (currentLevel > 1) loadLevel(currentLevel - 1); });
if (el.btnNext) el.btnNext.addEventListener("click", () => { if (currentLevel < 100) loadLevel(currentLevel + 1); });
if (el.btnUndo) el.btnUndo.addEventListener("click", () => {
  if (!session.undo()) { if (!session.animBusy && session.state && session.undoStack.length === 0) toast("Nothing to undo yet."); }
});
if (el.btnRestart) el.btnRestart.addEventListener("click", () => {
  if (session.restart()) hideDialogs();
});
if (el.winNext) el.winNext.addEventListener("click", () => {
  hideDialogs();
  if (currentLevel < 100) loadLevel(currentLevel + 1);
});
if (el.winReplay) el.winReplay.addEventListener("click", () => {
  hideDialogs();
  session.restart();
});
if (el.stuckUndo) el.stuckUndo.addEventListener("click", () => {
  hideDialogs();
  if (!session.undo()) session.restart();
});
if (el.stuckRestart) el.stuckRestart.addEventListener("click", () => {
  hideDialogs();
  session.restart();
});

/* ---------------- boot ---------------- */
app.worker = startWorker();
updateHud();
loadLevel(currentLevel);

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: "stage",
  backgroundColor: "#071021",
  scale: { mode: Phaser.Scale.NONE, width: 960, height: 640, autoCenter: Phaser.Scale.NO_CENTER },
  render: { antialias: true, antialiasGL: true, powerPreference: "high-performance" },
  banner: false,
  scene: [GameScene],
});
window.__game = game;

game.events.once(Phaser.Core.Events.READY, () => {
  const webgl = !!(game.renderer && game.renderer.type === Phaser.WEBGL);
  app.renderer = webgl ? "webgl" : "canvas";
  if (!webgl) toast("WebGL is unavailable — running the simpler canvas renderer.");
});
