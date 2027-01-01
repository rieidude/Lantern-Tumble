/* Lantern Tumble service worker: versioned cache, tolerant of missing optional files. */
const VERSION="lantern-tumble-v12";
const CORE=["./","./index.html","./manifest.webmanifest","./icon.svg","./make-icons.html","./README.md","./hero.png","./icon-192.png","./icon-512.png","./icon-maskable-512.png","./apple-touch-icon.png","./favicon-32.png"];
self.addEventListener("install",e=>{
  e.waitUntil(caches.open(VERSION).then(c=>Promise.allSettled(CORE.map(u=>c.add(u).catch(()=>{})))));
  self.skipWaiting();
});
self.addEventListener("message",e=>{
  /* The page asks a waiting worker to take over ("Update ready - tap to
     refresh"). Without this listener the message was dropped on the floor
     and the button did nothing at all. */
  if(e.data&&e.data.type==="SKIP_WAITING")self.skipWaiting();
});
self.addEventListener("activate",e=>{
  e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
self.addEventListener("fetch",e=>{
  const url=new URL(e.request.url);
  if(e.request.method!=="GET"||url.origin!==self.location.origin)return;
  if(e.request.mode==="navigate"){
    e.respondWith(fetch(e.request).then(r=>{if(r&&r.ok){const c=r.clone();caches.open(VERSION).then(ca=>ca.put("./index.html",c));}return r;}).catch(()=>caches.match("./index.html").then(r=>r||caches.match("./"))));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(r=>{if(r&&r.ok){const c=r.clone();caches.open(VERSION).then(ca=>ca.put(e.request,c));}return r;}).catch(()=>caches.match("./index.html"))));
});
