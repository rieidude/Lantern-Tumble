// PWA plumbing: install prompt, iOS hint, service worker registration and the
// "Update ready - tap to refresh" button (ported from the legacy boot logic).
export function initPwa(env = {}) {
  const win = env.window || (typeof window !== "undefined" ? window : null);
  const doc = env.document || (typeof document !== "undefined" ? document : null);
  const nav = env.navigator || (win && win.navigator) || {};

  const installBtn = doc && doc.getElementById("btnInstall");
  const updateBtn = doc && doc.getElementById("btnUpdate");
  const iosHint = doc && doc.getElementById("iosHint");

  let deferredInstall = null;
  let SWREG = null;
  let SWFIRST = null;
  let updateWanted = false;
  let reloading = false;

  function isInstalled() {
    try {
      return !!(win.matchMedia && win.matchMedia("(display-mode: standalone)").matches) ||
        nav.standalone === true;
    } catch (e) { return false; }
  }

  function installApp() {
    if (!deferredInstall) return false;
    try {
      deferredInstall.prompt();
      const choice = deferredInstall.userChoice;
      if (choice && typeof choice.then === "function") {
        choice.then(() => { deferredInstall = null; }, () => { deferredInstall = null; });
      } else {
        deferredInstall = null;
      }
    } catch (e) { deferredInstall = null; }
    return true;
  }

  function showUpdate() {
    if (updateBtn) updateBtn.hidden = false;
  }
  function hideUpdate() {
    if (updateBtn) updateBtn.hidden = true;
  }
  function reloadNow() {
    if (reloading) return;
    reloading = true;
    try { win.location.reload(); } catch (e) {}
  }

  /* A new service worker means the page is running stale code. The button has
     to get the new worker in charge (SKIP_WAITING when it is waiting) and
     reload, because the reload is what actually swaps the old code out. */
  function updateApp() {
    const swc = nav.serviceWorker;
    if (!swc) return false;
    updateWanted = true;
    const waiting = SWREG && SWREG.waiting;
    if (waiting) waiting.postMessage({ type: "SKIP_WAITING" });
    else if (swc.controller) swc.controller.postMessage({ type: "SKIP_WAITING" });
    if (SWFIRST && swc.controller && swc.controller !== SWFIRST) {
      reloadNow();
      return true;
    }
    setTimeout(reloadNow, 900);
    return true;
  }

  let registered = false;
  function register() {
    if (registered) return;
    if (!win || !("serviceWorker" in nav)) return;
    registered = true;
    const swc = nav.serviceWorker;
    SWFIRST = swc.controller; /* the worker serving this page (null on a first visit) */
    swc.addEventListener("controllerchange", () => {
      const c = swc.controller;
      if (updateWanted) { reloadNow(); return; }
      if (!SWFIRST) { SWFIRST = c; return; } /* the very first worker claimed the page */
      if (c && c !== SWFIRST) showUpdate(); /* a new worker took over: this page is stale */
    });
    swc.register("./sw.js").then((reg) => {
      SWREG = reg;
      /* A worker that is waiting to take over means an update is ready. */
      const watch = (nw) => {
        if (!nw) return;
        const check = () => { if (nw.state === "installed" && swc.controller) showUpdate(); };
        nw.addEventListener("statechange", check);
        check();
      };
      reg.addEventListener("updatefound", () => watch(reg.installing));
      watch(reg.installing);
      if (reg.waiting && swc.controller) showUpdate();
      /* update() bypasses the HTTP cache, so a changed sw.js is noticed even
         when the browser would otherwise re-use the cached script. */
      const checkForUpdate = () => reg.update().catch(() => {});
      checkForUpdate();
      if (doc) doc.addEventListener("visibilitychange", () => { if (!doc.hidden) checkForUpdate(); });
    }).catch(() => {});
  }

  /* beforeinstallprompt only fires in browsers that support install prompts. */
  if (win) {
    win.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      deferredInstall = e;
      if (installBtn) installBtn.hidden = false;
    });
  }
  if (doc && !isInstalled() && iosHint) iosHint.hidden = false;
  if (win) {
    if (doc && doc.readyState === "complete") register();
    else win.addEventListener("load", register);
  }

  return {
    installApp, updateApp, isInstalled, register,
    showUpdate, hideUpdate,
    get installAvailable() { return !!deferredInstall; },
    get updateShown() { return !!(updateBtn && !updateBtn.hidden); },
    get controlled() { return !!(nav.serviceWorker && nav.serviceWorker.controller); },
  };
}
