/* Lantern Tumble v2 service worker: versioned cache, tolerant of missing optional files. */
const VERSION = "lantern-tumble-v2-p4-1";
const CORE = [
  "./", "./index.html", "./styles.css", "./manifest.webmanifest",
  "./icon.svg", "./favicon-32.png", "./icon-192.png", "./icon-512.png",
  "./icon-maskable-512.png", "./apple-touch-icon.png",
  "./vendor/phaser/phaser.esm.min.js", "./vendor/phaser/LICENSE.md",
  "./src/main.js",
  "./src/state/save.js",
  "./src/game/context.js", "./src/game/session.js",
  "./src/audio/AudioSys.js",
  "./src/engine/client.js", "./src/engine/config.js", "./src/engine/economy.js",
  "./src/engine/generator.js", "./src/engine/hex.js", "./src/engine/index.js",
  "./src/engine/rng.js", "./src/engine/rules.js", "./src/engine/solver.js",
  "./src/engine/worker.js",
  "./src/render/GameScene.js", "./src/render/layout.js", "./src/render/motion.js",
  "./src/render/palettes.js", "./src/render/textures.js",
  "./src/ui/model.js", "./src/ui/previews.js", "./src/ui/screens.js",
  "./src/platform/pwa.js"
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(CORE.map(u => c.add(u).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener("message", e => {
  /* The page asks a waiting worker to take over ("Update ready - tap to
     refresh"). Without this listener the message was dropped on the floor
     and the button did nothing at all. */
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (e.request.mode === "navigate") {
    e.respondWith(
      fetch(e.request)
        .then(r => {
          if (r && r.ok) {
            const c = r.clone();
            caches.open(VERSION).then(ca => ca.put("./index.html", c));
          }
          return r;
        })
        .catch(() => caches.match("./index.html").then(r => r || caches.match("./")))
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
      if (r && r.ok) {
        const c = r.clone();
        caches.open(VERSION).then(ca => ca.put(e.request, c));
      }
      return r;
    }).catch(() => caches.match("./index.html")))
  );
});
