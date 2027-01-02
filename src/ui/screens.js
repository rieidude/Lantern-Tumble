// DOM screens: title, journey map, shop, settings, how-to, pause and reset.
// The game board stays in Phaser (GameScene); everything here is semantic DOM
// wired to the pure model helpers in model.js and the canvas previews drawn
// from the same baked textures the board uses.
import {
  dailyNumber, journeyContinueLevel, endlessStart, MAX_LEVEL,
} from "../engine/index.js";
import {
  BAMBOO_PER_COIN, catalogue, exchangeState, exchangeCoins, exchangeAll,
  buyItem, equipItem, mapModel, ensureBaselineOwned,
} from "./model.js";
import { drawShopPreview, drawHow, drawMascot } from "./previews.js";
import { hasCustomPandaImage } from "../render/textures.js";

export function createScreens(opts = {}) {
  const {
    save, persist, app = {}, toast = () => {}, getScene,
    onPlay, onRestart, restartLabel, pauseInfo, onSettingChange, onSaveChanged,
    onReset, onScreenChange, skipOffer, skipOfferMap, onSkip,
  } = opts;

  const $ = (id) => document.getElementById(id);
  const screens = Array.from(document.querySelectorAll(".screen"));
  let shopBackTo = "titleScreen";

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

  function refreshBadges() {
    const set = (id, v) => { const node = $(id); if (node) node.textContent = String(v); };
    const stars = Object.values(save.stars || {}).reduce((a, b) => a + (Number(b) || 0), 0);
    set("bambooTop", save.bamboo || 0);
    set("bambooGame", save.bamboo || 0);
    set("coinTop", save.coins || 0);
    set("coinMap", save.coins || 0);
    set("coinShop", save.coins || 0);
    set("coinGame", save.coins || 0);
    set("starsGame", stars);
    set("streakBadge", save.streak > 0 ? "🔥 " + save.streak : "");
    set("titleStreak", save.streak > 0 ? "🔥 " + save.streak : "");
  }

  function showScreen(id) {
    for (const node of screens) node.classList.toggle("active", node.id === id);
    app.screen = id;
    if (id === "howScreen") drawHowScreen();
    refreshBadges();
    if (typeof onScreenChange === "function") onScreenChange(id);
  }

  function showTitle() {
    showScreen("titleScreen");
  }

  /* ---------------- title ---------------- */
  function drawTitleArt() {
    drawMascot($("heroCanvas"));
    drawMascot($("winHero"));
  }

  function bindButton(id, fn) {
    const node = $(id);
    if (!node) return;
    node.addEventListener("click", (e) => fn(e));
  }

  /* ---------------- map ---------------- */

  /* Why a skip is not on offer right now. */
  function skipWhy(offer) {
    if (!offer) return "";
    if (offer.reason === "coins") {
      return "Skipping costs " + offer.cost + " coins — you have " + offer.coins + ".";
    }
    if (offer.reason === "cleared") return "You already cleared level " + offer.level + ".";
    if (offer.reason === "skipped") return "You already skipped level " + offer.level + ".";
    return "Only the level that blocks your journey can be skipped.";
  }

  /* The map's "stuck?" panel: buying past the level that blocks the journey. */
  function renderMapSkip() {
    const panel = $("mapSkipPanel");
    if (!panel) return;
    const offer = typeof skipOfferMap === "function" ? skipOfferMap() : null;
    if (!offer || !offer.level || offer.reason === "cleared" || offer.reason === "skipped") {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const lvl = $("mapSkipLevel");
    if (lvl) lvl.textContent = String(offer.level);
    const txt = $("mapSkipText");
    if (txt) {
      txt.textContent = offer.ok
        ? "Stuck on level " + offer.level + "? Buy your way past it for " + offer.cost +
          " coins and level " + Math.min(MAX_LEVEL, offer.level + 1) + " opens straight away. " +
          "A skipped level pays no stars and no bamboo."
        : skipWhy(offer);
    }
    const btn = $("mapSkip");
    if (btn) {
      btn.textContent = offer.label;
      btn.disabled = !offer.ok;
      btn.setAttribute("aria-label", offer.ok
        ? "Skip level " + offer.level + " for " + offer.cost + " coins"
        : "Skip level " + offer.level + " — " + skipWhy(offer));
    }
  }

  /* The per-node label: locked, skipped, next up, stars or simply open. */
  function nodeAria(node) {
    if (node.locked) return " (locked)";
    if (node.skipped) return ", skipped";
    if (node.frontier) return ", next up";
    if (node.stars) return ", " + node.stars + " stars";
    return ", open";
  }

  function renderMap() {
    const list = $("placeList");
    if (!list) return;
    list.innerHTML = "";
    const model = mapModel(save);
    for (const place of model) {
      const panel = document.createElement("div");
      panel.className = "panel";
      const h = document.createElement("h2");
      h.textContent = place.place;
      const grid = document.createElement("div");
      grid.className = "mapGrid";
      for (const node of place.nodes) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "node" + (node.done ? " done" : " locked") +
          (node.cleared ? " cleared" : "") + (node.skipped ? " skipped" : "") +
          (node.frontier ? " next" : "") + (node.current ? " current" : "");
        b.disabled = node.locked;
        b.dataset.level = String(node.level);
        b.setAttribute("aria-label", "Level " + node.level + nodeAria(node));
        const num = document.createElement("span");
        num.className = "node-num";
        num.textContent = String(node.level);
        const st = document.createElement("span");
        st.className = "st";
        st.textContent = node.skipped ? "—" : "★".repeat(node.stars);
        b.append(num, st);
        b.addEventListener("click", () => {
          if (!node.unlocked) return;
          if (onPlay) onPlay(node.level, "journey");
        });
        grid.appendChild(b);
      }
      panel.append(h, grid);
      list.appendChild(panel);
    }
    renderMapSkip();
  }

  function showMap() {
    renderMap();
    showScreen("mapScreen");
  }

  /* ---------------- shop ---------------- */
  function makeShopIcon(entry) {
    const cv = document.createElement("canvas");
    cv.className = "shopIcon";
    cv.setAttribute("aria-hidden", "true");
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(76 * dpr);
    cv.height = Math.round(58 * dpr);
    cv.style.width = "76px";
    cv.style.height = "58px";
    const cx = cv.getContext("2d");
    if (cx) {
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawShopPreview(cv, entry, { save, scene: getScene ? getScene() : null });
    }
    return cv;
  }

  function onShopClick(item) {
    const status = item.status;
    if (status.action === "buy") {
      const res = buyItem(save, item);
      if (!res.ok) {
        if (res.reason === "coins") toast("Not enough coins");
        return;
      }
      persist();
      if (onSaveChanged) onSaveChanged();
      renderShop();
      refreshBadges();
      return;
    }
    if (status.action === "equip") {
      const res = equipItem(save, item);
      if (!res.ok) return;
      persist();
      if (onSaveChanged) onSaveChanged();
      renderShop();
      refreshBadges();
    }
  }

  function buildShopRows(containerId, items) {
    const el = $(containerId);
    if (!el) return;
    el.innerHTML = "";
    for (const item of items) {
      const row = document.createElement("div");
      row.className = "shopItem" + (item.status.active ? " active" : "");
      row.dataset.id = item.id;
      row.dataset.group = item.group;
      row.appendChild(makeShopIcon(item));

      const text = document.createElement("div");
      text.className = "shopText";
      const nm = document.createElement("div");
      nm.className = "shopName";
      nm.textContent = item.name;
      const sb = document.createElement("div");
      sb.className = "shopSub";
      sb.textContent = item.sub;
      text.append(nm, sb);
      row.appendChild(text);

      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn small " + (item.status.action === "buy" ? "primary" : "ghost");
      b.dataset.action = item.status.action;
      if (item.status.action === "buy") {
        b.innerHTML = item.status.cost + ' <span class="coin"></span>';
        b.setAttribute("aria-label", "Buy " + item.name + " for " + item.status.cost + " coins");
      } else {
        b.textContent = item.status.action === "active" ? "In use ✓" : "Equip";
        b.setAttribute("aria-label", item.status.action === "active"
          ? item.name + " is in use" : "Equip " + item.name);
      }
      if (item.status.disabled) b.disabled = true;
      b.addEventListener("click", () => onShopClick(item));
      row.appendChild(b);
      el.appendChild(row);
    }
  }

  function renderExchange() {
    const el = $("shopExchange");
    if (!el) return;
    const ex = exchangeState(save);
    el.innerHTML = "";
    const bal = document.createElement("div");
    bal.className = "shopBalance";
    bal.innerHTML = "You have <b>" + ex.bamboo + "</b> bamboo 🎋 and <b>" + ex.coins + "</b> coins.";
    const row = document.createElement("div");
    row.className = "exchangeRow";
    const runExchange = (kind, n) => {
      const res = kind === "all" ? exchangeAll(save) : exchangeCoins(save, n);
      if (!res.ok) { toast("Not enough bamboo"); return; }
      persist();
      if (onSaveChanged) onSaveChanged();
      renderShop();
      refreshBadges();
      toast("+" + res.coins + " coins");
    };
    const mk = (label, disabled, kind, n, aria) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn ghost small";
      b.innerHTML = label;
      b.setAttribute("aria-label", aria);
      b.disabled = disabled;
      b.addEventListener("click", () => runExchange(kind, n));
      row.appendChild(b);
    };
    mk("1 <span class=\"coin\"></span>", !ex.can1, "single", 1, "Exchange 1 coin for 10 bamboo");
    mk("10 <span class=\"coin\"></span>", !ex.can10, "single", 10, "Exchange 10 coins for 100 bamboo");
    mk("All (" + ex.maxCoins + " <span class=\"coin\"></span>)", !ex.canAll, "all", 0,
      "Exchange all bamboo for " + ex.maxCoins + " coins");
    el.append(bal, row);
    const note = $("exchangeNote");
    if (note) note.textContent = ex.note;
  }

  function renderShop() {
    ensureBaselineOwned(save);
    const cat = catalogue(save);
    renderExchange();
    buildShopRows("shopHelpers", cat.helpers);
    buildShopRows("shopPandas", cat.pandas);
    buildShopRows("shopShapes", cat.shapes);
    buildShopRows("shopPatterns", cat.patterns);
    const pn = $("shopPandaNote");
    if (pn) pn.textContent = hasCustomPandaImage()
      ? "A custom panda.png is in use and overrides these designs." : "";
  }

  function showShop() {
    const act = document.querySelector(".screen.active");
    if (act && act.id && act.id !== "shopScreen") shopBackTo = act.id;
    else if (!shopBackTo) shopBackTo = "titleScreen";
    ensureBaselineOwned(save);
    showScreen("shopScreen");
    renderShop();
  }

  /* ---------------- settings ---------------- */
  function showSettings() {
    const set = (id, v) => { const node = $(id); if (node) node.checked = !!v; };
    const s = save.settings || {};
    set("setMusic", s.music);
    set("setSound", s.sound);
    set("setVibe", s.vibrate);
    set("setConfirm", s.confirm);
    set("setSymbols", s.largeSym);
    set("setMotion", s.reduced);
    set("setCustomPanda", s.customPanda);
    showScreen("settingsScreen");
  }

  function bindSet(id, key) {
    const input = $(id);
    if (!input) return;
    input.addEventListener("change", () => {
      if (!save.settings) save.settings = {};
      save.settings[key] = !!input.checked;
      persist();
      if (onSettingChange) onSettingChange(key, !!input.checked);
      if (onSaveChanged) onSaveChanged();
      refreshBadges();
    });
  }

  function showReset() {
    showModal($("resetDlg"));
    const no = $("resetNo");
    if (no) no.focus({ preventScroll: true });
  }
  function hideReset() { hideModal($("resetDlg")); }

  /* ---------------- how-to ---------------- */
  function drawHowScreen() {
    drawHow($("howCanvas"), { save, scene: getScene ? getScene() : null });
  }
  function showHow() {
    showScreen("howScreen");
    drawHowScreen();
  }

  /* ---------------- pause ---------------- */
  function showPause() {
    const info = $("pauseInfo");
    if (info) info.textContent = typeof pauseInfo === "function" ? pauseInfo() : "";
    const rb = $("pauseRestart");
    if (rb) rb.textContent = typeof restartLabel === "function" ? restartLabel() : "Restart";
    /* The skip is only on offer while standing on the level that blocks the
       journey. */
    const sk = $("pauseSkip");
    if (sk) {
      const offer = typeof skipOffer === "function" ? skipOffer() : null;
      if (offer && offer.level) {
        sk.hidden = false;
        sk.textContent = offer.label;
        sk.disabled = !offer.ok;
        sk.title = offer.ok ? "Buy your way past this level" : skipWhy(offer);
      } else {
        sk.hidden = true;
      }
    }
    showModal($("pauseDlg"));
    const resume = $("pauseResume");
    if (resume) resume.focus({ preventScroll: true });
  }
  function hidePause() { hideModal($("pauseDlg")); }

  /* ---------------- public refresh hooks ---------------- */
  function onSceneReady() {
    if (app.screen === "shopScreen") renderShop();
    else if (app.screen === "howScreen") drawHowScreen();
  }
  function refreshShopIfOpen() {
    if (app.screen === "shopScreen") renderShop();
  }

  /* ---------------- wiring ---------------- */
  bindButton("btnPlay", () => { if (onPlay) onPlay(journeyContinueLevel(save), "journey"); });
  bindButton("btnNightly", () => { if (onPlay) onPlay(dailyNumber(), "nightly"); });
  bindButton("btnEndless", () => { if (onPlay) onPlay(endlessStart(save), "endless"); });
  bindButton("btnMap", showMap);
  bindButton("btnShop", showShop);
  bindButton("btnHow", showHow);
  bindButton("btnSettings", showSettings);

  bindButton("mapBack", showTitle);
  bindButton("mapSkip", () => {
    const offer = typeof skipOfferMap === "function" ? skipOfferMap() : null;
    if (!offer || !offer.level) return;
    if (onSkip) onSkip(offer.level, "map");
  });
  bindButton("shopBack", () => showScreen(shopBackTo || "titleScreen"));
  bindButton("setBack", showTitle);
  bindButton("howBack", showTitle);
  bindButton("howGotIt", showTitle);

  bindButton("pauseResume", hidePause);
  bindButton("pauseRestart", () => {
    hidePause();
    if (onRestart) onRestart("pause");
  });
  bindButton("pauseHow", () => {
    hidePause();
    showHow();
  });
  bindButton("pauseQuit", () => {
    hidePause();
    showTitle();
  });

  bindButton("btnReset", showReset);
  bindButton("resetNo", hideReset);
  bindButton("resetYes", () => {
    hideReset();
    if (onReset) onReset();
  });

  bindSet("setMusic", "music");
  bindSet("setSound", "sound");
  bindSet("setVibe", "vibrate");
  bindSet("setConfirm", "confirm");
  bindSet("setSymbols", "largeSym");
  bindSet("setMotion", "reduced");
  bindSet("setCustomPanda", "customPanda");

  drawTitleArt();
  refreshBadges();

  return {
    showScreen, showTitle, showMap, renderMap, showShop, renderShop, showSettings,
    showHow, drawHowScreen, showPause, hidePause, showReset, hideReset,
    refreshBadges, onSceneReady, refreshShopIfOpen,
    get currentScreen() { return app.screen || null; },
    get shopBackTo() { return shopBackTo; },
  };
}
