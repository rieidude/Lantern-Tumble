// Lantern Tumble v2 entry point: boots the session, DOM screens/HUD/dialogs,
// helpers/modes, audio, PWA plumbing and the Phaser scene.
import Phaser from "phaser";
import {
  PLACES, startWorker, genLevel, dailyNumber, journeyContinueLevel, endlessStart,
  levelDone, restartCharge, starsFor, bambooReward, todayKey,
  journeyFrontier, skipStatus, skipLevel, SKIP_COST, MAX_LEVEL,
} from "./engine/index.js";
import { createSaveStore } from "./state/save.js";
import { ctx } from "./game/context.js";
import { GameSession, colourInfo } from "./game/session.js";
import { GameScene } from "./render/GameScene.js";
import { paletteIndexForLevel } from "./render/palettes.js";
import { audio } from "./audio/AudioSys.js";
import { createScreens } from "./ui/screens.js";
import { initPwa } from "./platform/pwa.js";
import { setCustomPandaImage, clearCustomPandaImage } from "./render/textures.js";

const $ = (id) => document.getElementById(id);
const clampJourneyLevel = (n) => Math.max(1, Math.min(MAX_LEVEL, Math.round(Number(n) || 1)));
const clampAnyLevel = (n, mode) => mode === "journey" ? clampJourneyLevel(n) : Math.max(1, Math.round(Number(n) || 1));

const params = new URLSearchParams(location.search);
const store = createSaveStore();
const save = store.load();
audio.attach(save);
ctx.save = save;

const startMode = (() => {
  const m = (params.get("mode") || "").toLowerCase();
  return (m === "nightly" || m === "endless") ? m : "journey";
})();
const qLevel = parseInt(params.get("level"), 10);
const hasDeepLink = params.has("mode") || params.has("level");
/* The journey is gated: only levels at or below the frontier are open
   (PROGRESS_GATE_PLAN.md §2). A deep link cannot jump ahead of it. */
const journeyCap = journeyFrontier(save);
const requestedLevel = Number.isFinite(qLevel) ? clampAnyLevel(qLevel, startMode) : null;
const startLevel = requestedLevel != null
  ? (startMode === "journey" ? Math.min(journeyCap, requestedLevel) : requestedLevel)
  : (startMode === "nightly" ? dailyNumber()
    : startMode === "endless" ? endlessStart(save)
      : Math.min(journeyCap, journeyContinueLevel(save)));
const deepLinkClamped = startMode === "journey" && requestedLevel != null && requestedLevel > journeyCap;

const session = new GameSession({ save, persist: () => store.save(save) });
ctx.session = session;
window.__session = session;
window.__audio = audio;

const app = (window.__app = {
  phaser: Phaser.VERSION,
  ready: false,
  loaded: false,
  sceneReady: false,
  renderer: null,
  worker: false,
  level: startLevel,
  mode: startMode,
  screen: hasDeepLink ? "gameScreen" : "titleScreen",
  genMs: 0,
  error: null,
});

/* ---------------- DOM HUD ---------------- */
const el = {
  level: $("levelLabel"), place: $("placeLabel"),
  nextDot: $("hudNext"), left: $("hudLeft"), mats: $("hudMats"), moves: $("hudMoves"),
  bamboo: $("bambooGame"), coins: $("coinGame"), stars: $("starsGame"), streak: $("streakBadge"),
  btnPrev: $("btnPrevLevel"), btnNext: $("btnNextLevel"),
  btnUndo: $("btnUndo"), btnRestart: $("btnRestart"), btnPause: $("btnPause"),
  hSpare: $("hSpare"), hWhistle: $("hWhistle"), hHint: $("hHint"),
  spareCount: $("spareCount"), whistleCount: $("whistleCount"), hintCount: $("hintCount"),
  modeJourney: $("modeJourney"), modeNightly: $("modeNightly"), modeEndless: $("modeEndless"),
  dockHint: $("dockHint"), toast: $("toast"), ariaLive: $("ariaLive"),
  tooltip: $("tooltip"), tooltipTitle: $("tooltipTitle"), tooltipText: $("tooltipText"), tooltipOk: $("tooltipOk"),
  winDlg: $("winDlg"), winEyebrow: $("winEyebrow"), winTitle: $("winTitle"), winText: $("winText"),
  winStars: $("winStars"), winNext: $("winNext"), winReplay: $("winReplay"),
  winMap: $("winMap"), winQuit: $("winQuit"),
  stuckDlg: $("stuckDlg"), stuckUndo: $("stuckUndo"), stuckSpare: $("stuckSpare"),
  stuckRestart: $("stuckRestart"), stuckClose: $("stuckClose"), stuckSkip: $("stuckSkip"),
  skipDlg: $("skipDlg"), skipTitle: $("skipTitle"), skipMsg: $("skipMsg"),
  skipYes: $("skipYes"), skipNo: $("skipNo"),
  restartDlg: $("restartDlg"), restartTitle: $("restartTitle"), restartMsg: $("restartMsg"),
  restartYes: $("restartYes"), restartNo: $("restartNo"),
  pauseDlg: $("pauseDlg"), resetDlg: $("resetDlg"), pauseSkip: $("pauseSkip"),
  loading: $("loading"),
};

const DEFAULT_HINT = "Tap a panda to send its troupe to a free mat — match the lantern colours down the river.";
const TIPS = {
  trio: { title: "Trios", text: "Three pandas roll as one troupe. A trio mat holds 6 lanterns - more than any other." },
  rocks: { title: "Rocks", text: "Rocks never move. A troupe that rolls into one just bumps and rolls back - pick another troupe." },
  sleepy: { title: "Sleepyheads", text: "This troupe is tucked in under a blanket. It wakes on its own when a neighbour leaves, or right now if you use the whistle." },
  gates: { title: "Bamboo gates", text: "A gate blocks the meadow until the number of troupes shown on it have rolled off for good." },
  misty: { title: "Fogged lanterns", text: "Only the first five lanterns of a river show their colour. The rest stay grey until the line moves on." },
  twin: { title: "Two rivers", text: "Tonight the river is split in two. Each half has its own NEXT lantern - check both before you send a troupe." },
};

let toastTimer = 0;
function toast(text) {
  if (!el.toast) return;
  el.toast.textContent = text;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2400);
}
function announce(text) {
  if (el.ariaLive) el.ariaLive.textContent = text;
}

function showModal(node) {
  if (!node) return;
  node.hidden = false;
  node.classList.add("show");
}
function hideModal(node) {
  if (!node) return;
  node.hidden = true;
  node.classList.remove("show");
}
function hideDialogs() {
  hideModal(el.winDlg);
  hideModal(el.stuckDlg);
  hideModal(el.restartDlg);
  hideModal(el.tooltip);
  hideModal(el.pauseDlg);
  hideModal(el.resetDlg);
  hideModal(el.skipDlg);
  skipTarget = 0;
}

function setLoading(on, text) {
  if (!el.loading) return;
  const lbl = el.loading.querySelector("[data-loading-text]");
  if (text && lbl) lbl.textContent = text;
  el.loading.hidden = !on;
}

function unlockAudio() {
  audio.init();
  audio.resume();
}
function onBtn(node, fn) {
  if (!node) return;
  node.addEventListener("click", (e) => {
    unlockAudio();
    fn(e);
  });
}
window.addEventListener("pointerdown", unlockAudio, { passive: true });
window.addEventListener("touchstart", unlockAudio, { passive: true });
window.addEventListener("keydown", unlockAudio);

/* ---------------- modes / labels ---------------- */
function modeLabel(mode, level) {
  if (mode === "nightly") return "Nightly Lantern";
  if (mode === "endless") return "Endless " + level;
  return "Level " + level;
}
function modeUrl(mode, level) {
  if (mode === "nightly" || mode === "endless") return "?mode=" + mode + "&level=" + level;
  return "?level=" + level;
}
function restartLabel() {
  const cost = session.restartCost ? session.restartCost() : 0;
  return cost ? "Restart (" + cost + " coins)" : "Restart";
}

function updateHud() {
  if (screens) screens.refreshBadges();
  const s = session.state;
  const mode = session.mode || "journey";
  const level = session.level || 1;
  if (el.level) el.level.textContent = modeLabel(mode, level);
  const place = PLACES[paletteIndexForLevel(level)] || "";
  if (el.place) el.place.textContent = place;
  document.title = "Lantern Tumble · " + modeLabel(mode, level);

  for (const [m, btn] of [["journey", el.modeJourney], ["nightly", el.modeNightly], ["endless", el.modeEndless]]) {
    if (btn) btn.setAttribute("aria-pressed", String(mode === m));
  }
  const helpers = save.helpers || {};
  if (el.spareCount) el.spareCount.textContent = String(helpers.spare != null ? helpers.spare : 0);
  if (el.whistleCount) el.whistleCount.textContent = String(helpers.whistle != null ? helpers.whistle : 0);
  if (el.hintCount) el.hintCount.textContent = String(helpers.hint != null ? helpers.hint : 0);
  if (el.bamboo) el.bamboo.textContent = String(save.bamboo || 0);
  if (el.coins) el.coins.textContent = String(save.coins || 0);
  if (el.stars) el.stars.textContent = String(Object.values(save.stars || {}).reduce((a, b) => a + (Number(b) || 0), 0));
  if (el.streak) el.streak.textContent = save.streak > 0 ? "🔥 " + save.streak : "";

  const journey = mode === "journey";
  if (el.btnPrev) el.btnPrev.disabled = session.loading || session.animBusy || !journey || level <= 1;
  /* Next only leads to a level that is actually open. */
  if (el.btnNext) {
    el.btnNext.disabled = session.loading || session.animBusy || !journey || level >= MAX_LEVEL ||
      level + 1 > journeyFrontier(save);
  }
  for (const btn of [el.hSpare, el.hWhistle, el.hHint]) {
    if (btn) btn.disabled = session.loading || session.animBusy || !s;
  }
  if (el.hHint) el.hHint.disabled = session.loading || session.animBusy || !s || session.hinting;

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
  if (el.btnRestart) {
    el.btnRestart.disabled = session.animBusy || session.loading;
    el.btnRestart.textContent = restartLabel();
  }
  if (el.dockHint) {
    if (session.loading) el.dockHint.textContent = "Growing the meadow…";
    else if (s.status === "win") el.dockHint.textContent = "Every lantern has been fed. Lovely work!";
    else if (s.status === "stuck") el.dockHint.textContent = "No free mat matches the next lantern colour — undo a move or restart.";
    else if (session.pendingConfirm != null) el.dockHint.textContent = "Tap the glowing panda again to send that troupe.";
    else if (mode === "nightly") el.dockHint.textContent = "Tonight's nightly lantern puzzle — same rules, fresh board every day.";
    else if (mode === "endless") el.dockHint.textContent = "Endless run — keep going as far as you can.";
    else el.dockHint.textContent = DEFAULT_HINT;
  }
}

/* ---------------- tooltips ---------------- */
function showTooltip(kind) {
  const t = TIPS[kind];
  if (!t || !el.tooltip) return;
  if (el.tooltipTitle) el.tooltipTitle.textContent = t.title;
  if (el.tooltipText) el.tooltipText.textContent = t.text;
  showModal(el.tooltip);
  if (el.tooltipOk) el.tooltipOk.focus({ preventScroll: true });
}
function hideTooltip() { hideModal(el.tooltip); }
function checkTooltips() {
  const s = session.state;
  if (!s) return null;
  const present = [];
  if (s.troupes.some(t => t.size === 3)) present.push("trio");
  if (s.rocks && s.rocks.length) present.push("rocks");
  if (s.troupes.some(t => t.sleepy)) present.push("sleepy");
  if (s.gates && s.gates.length) present.push("gates");
  if (s.rivers.some(l => l.some(x => x.misty))) present.push("misty");
  if (s.rivers.length > 1) present.push("twin");
  const kind = present.find(k => !(save.seenTips && save.seenTips[k]));
  if (!kind) return null;
  save.seenTips[kind] = true;
  store.save(save);
  showTooltip(kind);
  return kind;
}
app.checkTooltips = checkTooltips;
app.showTooltip = showTooltip;
app.hideTooltip = hideTooltip;

/* ---------------- level loading ---------------- */
const levelCache = new Map();
let loadSerial = 0;
let currentLevel = startLevel;
let currentMode = startMode;
let sceneDirty = false;
let screens = null;

async function getLevel(n) {
  if (levelCache.has(n)) return levelCache.get(n);
  const gen = await genLevel(n, 0);
  if (gen) levelCache.set(n, gen);
  return gen;
}
function pregen(n, mode) {
  if (mode !== "journey" || n < 1 || n > MAX_LEVEL || levelCache.has(n)) return;
  getLevel(n).catch(() => {});
}

function sceneAppearanceChanged() {
  const scene = window.__scene;
  if (!scene || typeof scene.refreshAppearance !== "function") return false;
  if (!scene.ready || !session.state || session.animBusy) return false;
  scene.refreshAppearance();
  sceneDirty = false;
  return true;
}
function markSceneDirty() {
  sceneDirty = true;
  if (app.screen === "gameScreen") sceneAppearanceChanged();
}

async function loadLevel(n, opts = {}) {
  const mode = opts.mode || currentMode || "journey";
  const fresh = !!opts.fresh;
  n = clampAnyLevel(n, mode);
  /* The gate. Every route into a journey level comes through here, so a level
     above the frontier can never be opened - not from the map, the HUD
     arrows, the mode bar or a deep link. */
  if (mode === "journey") {
    const cap = journeyFrontier(save);
    if (n > cap) {
      toast("Level " + n + " is locked — opening level " + cap + " instead.");
      n = cap;
    }
  }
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
  currentMode = mode;
  app.level = n;
  app.mode = mode;
  session.load(gen, n, { mode, fresh });
  sceneDirty = false;
  hideDialogs();
  try { history.replaceState(null, "", modeUrl(mode, n)); } catch (e) {}
  setLoading(false);
  updateHud();
  app.loaded = true;
  if (app.sceneReady) app.ready = true;
  checkTooltips();
  pregen(n + 1, mode);
}

async function startGame(level, mode = "journey") {
  hideDialogs();
  if (screens) screens.showScreen("gameScreen");
  await loadLevel(level, { mode });
}

/* ---------------- custom panda artwork ---------------- */
function loadCustomPanda() {
  clearCustomPandaImage();
  if (!save.settings || !save.settings.customPanda) {
    sceneDirty = true;
    if (screens) screens.refreshShopIfOpen();
    if (app.screen === "gameScreen") sceneAppearanceChanged();
    return;
  }
  let im = null;
  try { im = new Image(); } catch (e) { return; }
  im.onload = () => {
    setCustomPandaImage(im);
    sceneDirty = true;
    toast("Custom panda loaded");
    if (screens) screens.refreshShopIfOpen();
    if (app.screen === "gameScreen") sceneAppearanceChanged();
  };
  im.onerror = () => {
    clearCustomPandaImage();
    sceneDirty = true;
    toast("No panda.png found next to index.html");
    if (screens) screens.refreshShopIfOpen();
  };
  im.src = "./panda.png";
}

function onSettingChange(key, checked) {
  if (key === "music" || key === "sound") {
    audio.applySettings();
  } else if (key === "largeSym" || key === "reduced") {
    markSceneDirty();
  } else if (key === "customPanda") {
    loadCustomPanda();
  }
}

/* ---------------- helpers / modes ---------------- */
function useSpareMat() {
  return session.useSpareMat();
}
function useWhistle() {
  return session.useWhistle();
}
async function useHint() {
  const r = await session.useHint();
  updateHud();
  return r;
}

function switchMode(mode) {
  if (session.loading) return;
  if (session.mode === mode) return;
  if (mode === "journey") loadLevel(journeyContinueLevel(save), { mode: "journey" });
  else if (mode === "nightly") loadLevel(dailyNumber(), { mode: "nightly" });
  else loadLevel(endlessStart(save), { mode: "endless" });
}

/* ---------------- skip a level (the skip price) ---------------- */
let skipTarget = 0;
let skipFrom = "bar";

/* The level that blocks the journey is the frontier. Skipping it is the only
   way past a level the player cannot finish (PROGRESS_GATE_PLAN.md §2). */
function skipOffer(level) {
  const frontier = journeyFrontier(save);
  const lvl = Math.floor(Number(level) || 0);
  const st = lvl ? skipStatus(save, lvl) : { ok: false, reason: "notFrontier" };
  return {
    level: lvl, frontier, ok: !!st.ok, reason: st.reason, cost: SKIP_COST,
    coins: save.coins || 0,
    label: lvl ? "Skip level " + lvl + " (" + SKIP_COST + " coins)" : "Skip level",
  };
}
/* The offer for the level the player is standing on right now. */
function skipOfferHere() {
  const journey = (session.mode || currentMode) === "journey";
  const lvl = journey ? session.level : 0;
  return skipOffer(lvl === journeyFrontier(save) ? lvl : 0);
}
/* The offer for the map: always the frontier level. */
function skipOfferMap() {
  return skipOffer(journeyFrontier(save));
}

function skipRefusal(offer) {
  if (offer.reason === "coins") {
    return "Skipping a level costs " + SKIP_COST + " coins — you have " + offer.coins + ".";
  }
  if (offer.reason === "cleared") return "You already cleared level " + offer.level + ".";
  if (offer.reason === "skipped") return "You already skipped level " + offer.level + ".";
  if (offer.reason === "notFrontier") return "Only the level that blocks your journey can be skipped.";
  return "Level " + offer.level + " cannot be skipped.";
}

function requestSkip(level, from = "bar") {
  skipFrom = from || "bar";
  const offer = skipOffer(level);
  if (!offer.level || !offer.ok) {
    toast(skipRefusal(offer));
    return false;
  }
  skipTarget = offer.level;
  const next = Math.min(MAX_LEVEL, offer.level + 1);
  if (el.skipTitle) el.skipTitle.textContent = "Skip level " + offer.level + "?";
  if (el.skipYes) el.skipYes.textContent = "Skip for " + SKIP_COST + " coins";
  if (el.skipMsg) {
    el.skipMsg.textContent = "Skipping costs " + SKIP_COST + " coins. Level " + offer.level +
      " counts as passed and level " + next + " opens straight away. A skipped level pays no stars " +
      "and no bamboo, but you can play it again later.";
  }
  showModal(el.skipDlg);
  if (el.skipNo) el.skipNo.focus({ preventScroll: true });
  return true;
}

function doSkip() {
  const lvl = skipTarget;
  const from = skipFrom;
  hideModal(el.skipDlg);
  skipTarget = 0;
  if (!lvl) return;
  const res = skipLevel(save, lvl);
  if (!res.ok) {
    toast(skipRefusal(skipOffer(lvl)));
    updateHud();
    return;
  }
  store.save(save);
  updateHud();
  announce("Level " + lvl + " skipped. Level " + res.next + " is open.");
  toast("Skipped level " + lvl + " — level " + res.next + " is open.");
  if (from === "map") {
    if (screens) screens.showScreen("gameScreen");
  } else {
    hideDialogs();
  }
  if (res.next > lvl) loadLevel(res.next, { mode: "journey" });
  else if (screens) screens.refreshBadges();
}

function cancelSkip() {
  hideModal(el.skipDlg);
  skipTarget = 0;
  if (skipFrom === "stuck") showStuck();
  else if (skipFrom === "pause" && screens) screens.showPause();
}

/* ---------------- restart flow ---------------- */
let restartFrom = "bar";
function hideRestart() { hideModal(el.restartDlg); }
function requestRestart(from = "bar") {
  restartFrom = from || "bar";
  if (session.animBusy || session.loading) return;
  const cost = session.restartCost ? session.restartCost() : 0;
  if (!cost) { doRestart(); return; }
  if ((save.coins || 0) < cost) {
    toast("Restarting costs " + cost + " coins - you have " + (save.coins || 0));
    if (restartFrom === "stuck") showStuck();
    return;
  }
  if (el.restartTitle) el.restartTitle.textContent = "Restart for " + cost + " coins?";
  if (el.restartMsg) {
    el.restartMsg.textContent = "You have not cleared this level yet, so restarting costs " +
      cost + " coins. You have " + (save.coins || 0) + ".";
  }
  showModal(el.restartDlg);
  if (el.restartNo) el.restartNo.focus({ preventScroll: true });
}
function doRestart() {
  const cost = session.restartCost ? session.restartCost() : 0;
  hideRestart();
  if (cost) {
    if ((save.coins || 0) < cost) return;
    save.coins -= cost;
    store.save(save);
    updateHud();
    toast("-" + cost + " coins for the restart");
  }
  const mode = session.mode || currentMode;
  const level = session.level || currentLevel;
  loadLevel(level, { mode, fresh: true });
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
session.on("undo", () => { hideDialogs(); updateHud(); announce("Undone"); });
session.on("restart", () => { hideDialogs(); updateHud(); });
session.on("settled", () => checkTooltips());

session.on("helper", (p) => {
  updateHud();
  if (!p) return;
  if (p.kind === "spare") {
    if (p.ok) { announce("A spare mat is open."); toast("Spare mat opened"); }
    else if (p.reason === "empty") { announce("No spare mats left."); toast("No spare mats left — visit the shop."); }
  } else if (p.kind === "whistle") {
    if (p.ok) { announce("The whistle woke every sleepy troupe."); toast("Sleepyheads woken"); }
    else if (p.reason === "none") { announce("No sleepy troupes right now."); toast("Nobody is sleeping"); }
    else if (p.reason === "empty") { announce("No whistles left."); toast("No whistles left — visit the shop."); }
  } else if (p.kind === "hint") {
    if (p.pending) { announce("Looking for a way in..."); }
    else if (p.ok) {
      if (p.fallback) announce("Not certain, but this troupe can move.");
      else announce("Try the highlighted troupe.");
      toast("Try the highlighted troupe");
    } else if (p.reason === "empty") { announce("No hints left."); toast("No hints left — visit the shop."); }
    else if (p.reason === "stuck") { announce("No troupe can move right now."); toast("No troupe can move right now"); }
  }
});
session.on("hint", () => { updateHud(); });

/* ---------------- win / stuck dialogs ---------------- */
let winModeSnapshot = "journey";
let winLevelSnapshot = 1;

function showWin() {
  const mode = session.mode || "journey";
  const level = session.level || 1;
  const stars = starsFor(session.helpersUsed || 0);
  const repeat = levelDone(save, mode, level);
  const reward = bambooReward(level, repeat);
  save.bamboo = (save.bamboo || 0) + reward;
  if (mode === "journey") {
    save.stars[level] = Math.max(save.stars[level] || 0, stars);
    save.unlocked = Math.max(save.unlocked || 1, Math.min(MAX_LEVEL, level + 1));
    save.current = { mode: "journey", level: Math.min(MAX_LEVEL, level + 1), moves: [] };
  } else if (mode === "nightly") {
    const key = todayKey();
    if (save.lastNightly !== key) {
      const y = new Date(Date.now() - 86400000);
      const yk = todayKey(y);
      save.streak = save.lastNightly === yk ? (save.streak || 0) + 1 : 1;
      save.lastNightly = key;
    }
  } else if (mode === "endless") {
    save.endlessBest = Math.max(save.endlessBest || 0, level);
  }
  store.save(save);
  winModeSnapshot = mode;
  winLevelSnapshot = level;

  if (el.winEyebrow) el.winEyebrow.textContent = mode === "nightly" ? "Nightly Lantern" : mode === "endless" ? "Endless run" : "Level cleared";
  if (el.winTitle) el.winTitle.textContent = mode === "nightly" ? "Nightly Lantern complete!" : mode === "endless" ? "Endless level clear!" : "Level clear!";
  if (el.winStars) {
    el.winStars.textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
    el.winStars.setAttribute("aria-label", stars + " of 3 stars");
  }
  if (el.winText) {
    const ms = session.moves;
    let text;
    if (mode === "journey") {
      text = "Level " + level + " cleared in " + ms + " move" + (ms === 1 ? "" : "s") +
        ". +" + reward + " bamboo earned." +
        (repeat ? " Half reward - you cleared this level before." : "") +
        " Exchange it for coins in the shop.";
    } else {
      text = "+" + reward + " bamboo earned in " + ms + " move" + (ms === 1 ? "" : "s") + "." +
        (repeat ? " Half reward - you cleared this level before." : "") +
        " Exchange it for coins in the shop." +
        (save.streak && mode === "nightly" ? " Streak: " + save.streak + " days 🔥" : "") +
        (mode === "nightly" ? " Your journey continues at level " + journeyContinueLevel(save) + "." : "");
    }
    el.winText.textContent = text;
  }
  if (el.winNext) {
    if (mode === "nightly") {
      el.winNext.textContent = "Continue journey";
      el.winNext.disabled = false;
    } else if (mode === "endless") {
      el.winNext.textContent = "Next level";
      el.winNext.disabled = false;
    } else {
      const last = level >= MAX_LEVEL;
      el.winNext.textContent = last ? "Journey complete" : "Next level";
      el.winNext.disabled = last;
    }
  }
  showModal(el.winDlg);
  if (el.winNext && !el.winNext.disabled) el.winNext.focus({ preventScroll: true });
  updateHud();
}

function showStuck() {
  if (el.stuckSpare) {
    const s = session.state;
    const paramsMats = (session.params && session.params.mats) || 4;
    el.stuckSpare.disabled = !s || session.spareUsed || s.mats.length > paramsMats;
  }
  if (el.stuckRestart) el.stuckRestart.textContent = restartLabel();
  if (el.stuckSkip) {
    const offer = skipOfferHere();
    el.stuckSkip.textContent = offer.label;
    el.stuckSkip.hidden = !offer.level;
    el.stuckSkip.disabled = !offer.ok;
  }
  audio.tone(220, 0.3, "sine", 0.15);
  showModal(el.stuckDlg);
  if (el.stuckUndo) el.stuckUndo.focus({ preventScroll: true });
}

session.on("win", () => showWin());
session.on("stuck", () => showStuck());

/* ---------------- buttons ---------------- */
onBtn(el.btnPrev, () => {
  if (session.mode === "journey" && currentLevel > 1) loadLevel(currentLevel - 1, { mode: "journey" });
});
onBtn(el.btnNext, () => {
  if (session.mode !== "journey" || currentLevel >= MAX_LEVEL) return;
  if (currentLevel + 1 > journeyFrontier(save)) {
    toast("Level " + (currentLevel + 1) + " is locked — finish level " + currentLevel + " first.");
    return;
  }
  loadLevel(currentLevel + 1, { mode: "journey" });
});
onBtn(el.btnUndo, () => {
  if (!session.undo()) {
    if (!session.animBusy && session.state && session.undoStack.length === 0) toast("Nothing to undo yet.");
  }
});
onBtn(el.btnRestart, () => {
  if (session.animBusy || session.loading) return;
  requestRestart("bar");
});
onBtn(el.btnPause, () => {
  if (screens) screens.showPause();
});
onBtn(el.hSpare, () => useSpareMat());
onBtn(el.hWhistle, () => useWhistle());
onBtn(el.hHint, () => useHint());
onBtn(el.modeJourney, () => switchMode("journey"));
onBtn(el.modeNightly, () => switchMode("nightly"));
onBtn(el.modeEndless, () => switchMode("endless"));
onBtn(el.tooltipOk, () => hideTooltip());
onBtn(el.winNext, () => {
  hideDialogs();
  const mode = winModeSnapshot;
  if (mode === "nightly") loadLevel(journeyContinueLevel(save), { mode: "journey" });
  else if (mode === "endless") loadLevel(winLevelSnapshot + 1, { mode: "endless" });
  else loadLevel(Math.min(MAX_LEVEL, winLevelSnapshot + 1), { mode: "journey" });
});
onBtn(el.winReplay, () => {
  hideDialogs();
  requestRestart("win");
});
onBtn(el.winMap, () => {
  hideDialogs();
  if (screens) screens.showMap();
});
onBtn(el.winQuit, () => {
  hideDialogs();
  if (screens) screens.showTitle();
});
onBtn(el.stuckUndo, () => {
  hideDialogs();
  session.undo();
});
onBtn(el.stuckSpare, () => {
  hideDialogs();
  useSpareMat();
});
onBtn(el.stuckRestart, () => {
  hideDialogs();
  requestRestart("stuck");
});
onBtn(el.stuckClose, () => hideDialogs());
onBtn(el.stuckSkip, () => {
  const offer = skipOfferHere();
  if (!offer.level) { toast(skipRefusal(offer)); return; }
  hideDialogs();
  requestSkip(offer.level, "stuck");
});
onBtn(el.pauseSkip, () => {
  const offer = skipOfferHere();
  if (!offer.level) { toast(skipRefusal(offer)); return; }
  hideDialogs();
  requestSkip(offer.level, "pause");
});
onBtn(el.skipYes, () => doSkip());
onBtn(el.skipNo, () => cancelSkip());
onBtn(el.restartYes, () => doRestart());
onBtn(el.restartNo, () => {
  hideRestart();
  if (restartFrom === "stuck") showStuck();
  else if (restartFrom === "pause" && screens) screens.showPause();
});

function anyModalOpen() {
  for (const id of ["winDlg", "stuckDlg", "restartDlg", "tooltip", "pauseDlg", "resetDlg", "skipDlg"]) {
    const node = $(id);
    if (node && !node.hidden) return true;
  }
  return false;
}

window.addEventListener("keydown", (e) => {
  const key = e.key;
  if (key === "Escape") {
    if (el.restartDlg && !el.restartDlg.hidden) {
      e.preventDefault();
      hideRestart();
      if (restartFrom === "stuck") showStuck();
      else if (restartFrom === "pause" && screens) screens.showPause();
    } else if (el.tooltip && !el.tooltip.hidden) {
      e.preventDefault();
      hideTooltip();
    } else if (el.pauseDlg && !el.pauseDlg.hidden) {
      e.preventDefault();
      if (screens) screens.hidePause();
    } else if (el.resetDlg && !el.resetDlg.hidden) {
      e.preventDefault();
      if (screens) screens.hideReset();
    } else if (el.skipDlg && !el.skipDlg.hidden) {
      e.preventDefault();
      cancelSkip();
    }
    return;
  }
  if ((key === "p" || key === "P") && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (app.screen !== "gameScreen") return;
    const ae = document.activeElement;
    const tag = ae && ae.tagName ? ae.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (!session.state || anyModalOpen()) return;
    e.preventDefault();
    if (screens) screens.showPause();
  }
});

ctx.requestRestart = (from) => requestRestart(from);
ctx.requestHint = () => useHint();
app.requestRestart = requestRestart;
app.useHint = useHint;
app.requestSkip = (level, from) => requestSkip(level, from);
app.skipCost = SKIP_COST;
app.skipOffer = () => skipOfferHere();
app.skipOfferMap = () => skipOfferMap();
app.doSkip = doSkip;

/* ---------------- screens + PWA ---------------- */
screens = createScreens({
  save,
  persist: () => store.save(save),
  app,
  toast,
  getScene: () => window.__scene || null,
  onPlay: (level, mode) => startGame(level, mode),
  onRestart: (from) => requestRestart(from),
  restartLabel: () => restartLabel(),
  skipOffer: () => skipOfferHere(),
  skipOfferMap: () => skipOfferMap(),
  onSkip: (level, from) => requestSkip(level, from),
  pauseInfo: () => "Level " + (session.level || 1) + " · " + (session.moves || 0) + " moves",
  onSettingChange,
  onSaveChanged: () => { markSceneDirty(); updateHud(); },
  onReset: () => {
    try { store.clear(); } catch (e) {}
    try { location.reload(); } catch (e) {}
  },
  onScreenChange: (id) => {
    if (id === "titleScreen") document.title = "Lantern Tumble";
    if (id !== "gameScreen" && location.search) {
      try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) {}
    }
    if (id === "gameScreen") {
      updateHud();
      if (sceneDirty) sceneAppearanceChanged();
    }
  },
});

app.showScreen = (id) => screens.showScreen(id);
app.showTitle = () => screens.showTitle();
app.showMap = () => screens.showMap();
app.showShop = () => screens.showShop();
app.showSettings = () => screens.showSettings();
app.showHow = () => screens.showHow();
app.showPause = () => screens.showPause();
app.hidePause = () => screens.hidePause();
app.startGame = (level, mode) => startGame(level, mode || "journey");
app.screens = screens;

const pwa = initPwa();
app.pwa = pwa;
onBtn($("btnInstall"), () => pwa.installApp());
onBtn($("btnUpdate"), () => pwa.updateApp());

/* ---------------- boot ---------------- */
app.worker = startWorker();
/* The skip price appears in the how-to text too - keep it in one place. */
const howSkipCost = $("howSkipCost");
if (howSkipCost) howSkipCost.textContent = String(SKIP_COST);
if (save.settings && save.settings.customPanda) loadCustomPanda();
updateHud();
if (hasDeepLink) {
  screens.showScreen("gameScreen");
  loadLevel(startLevel, { mode: startMode }).then(() => {
    if (deepLinkClamped) {
      toast("Level " + requestedLevel + " is locked — opening level " + startLevel + " instead.");
    }
  });
} else {
  screens.showTitle();
}

app.onSceneCreated = () => {
  if (screens) screens.onSceneReady();
  if (sceneDirty) sceneAppearanceChanged();
};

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
