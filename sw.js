/* ============================================================
   GLOBAL PILGRIM — Service Worker (offline shell + cache)
   Pure static: caches the shell so the app opens offline.
   Never caches API/CDN responses; those always go to network.
   ============================================================ */
const VERSION = "gp-v5";
const SHELL = [
  "./",
  "./index.html",
  "./hub.html",
  "./bank.html",
  "./trading.html",
  "./mining.html",
  "./wallet.html",
  "./blockchain.html",
  "./network.html",
  "./customer.html",
  "./security.html",
  "./media.html",
  "./admin.html",
  "./css/gp.css",
  "./js/gp-core.js",
  "./js/gp-auth.js",
  "./js/gp-bank.js",
  "./js/gp-trading.js",
  "./js/gp-mining.js",
  "./js/gp-wallet.js",
  "./js/gp-chain.js",
  "./js/gp-network.js",
  "./js/gp-portal.js",
  "./js/gp-security.js",
  "./js/gp-media.js",
  "./js/gp-admin.js",
  "./manifest.json",
  "./assets/owner-banner.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(VERSION).then((c) =>
      Promise.all(
        SHELL.map((u) =>
          c.add(new Request(u, { cache: "reload" })).catch(() => null)
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  /* never intercept third-party APIs, streams or CDNs */
  if (url.origin !== self.location.origin) return;

  /* network-first for HTML so fixes ship immediately */
  if (req.mode === "navigate" || /\.html$/.test(url.pathname)) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("./index.html")))
    );
    return;
  }

  /* cache-first for static assets */
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === "basic") {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});

/* Allow the page to trigger an immediate update */
self.addEventListener("message", (e) => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});
