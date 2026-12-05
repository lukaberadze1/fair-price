/* Fair Price service worker: the page shell and pictures work offline; past days are kept once fetched.
   Today's game always goes to the network, because the server holds the answers. */
const SHELL = "fp-shell-v1", DATA = "fp-data-v1";
const FILES = ["./", "index.html", "css/app.css", "js/app.js", "js/board.js", "manifest.webmanifest", "img/icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES))); self.skipWaiting(); });
// Only our own old caches are removed: the AI models players download (several GB) live in other caches.
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("fp-") && ![SHELL, DATA].includes(k)).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (/\/api\/day\/\d+$/.test(u.pathname)) {          // a finished day never changes
    e.respondWith(caches.open(DATA).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  if (u.origin !== location.origin) return;
  if (u.pathname.includes("/img/")) {                 // pictures: cache first
    e.respondWith(caches.open(DATA).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  // the shell: network first, so a new version shows up straight away; the cache when offline
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request)));
});
