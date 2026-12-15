/* Librix service worker — v31.4 (audit 2026-12-15 point 9).
   Versioned cache: bump CACHE_NAME with every release; old caches are
   deleted on activate and the new worker takes over immediately
   (skipWaiting + clients.claim), so students never stick on a stale
   version. The page reloads once on controllerchange (quiz-safe). */
var CACHE_NAME = "librix-v33.9";
var SCOPE = self.registration.scope; /* root on live site, assets/ in fallback */
var BASE = SCOPE.replace(/assets\/$/, ""); /* app root either way */
var SHELL = [
  BASE,
  BASE + "index.html",
  BASE + "offline.html",
  BASE + "assets/manifest.json",
  BASE + "assets/icon-192.png",
  BASE + "assets/icon-512.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (c) { return c.addAll(SHELL); })
      .catch(function () { /* shell precache is best-effort */ })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (n) {
        return n === CACHE_NAME ? null : caches.delete(n);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; /* APIs/fonts: network */

  /* Page navigations: network-first so updates land at once,
     cached shell / offline page when there is no connection. */
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (c) { c.put(BASE + "index.html", copy); });
        return res;
      }).catch(function () {
        return caches.match(BASE + "index.html")
          .then(function (r) { return r || caches.match(BASE + "offline.html"); });
      })
    );
    return;
  }

  /* Book/question JSON: stale-while-revalidate — instant from cache,
     refreshed in the background (filenames are not content-hashed). */
  if (/\/assets\/data\/.*\.json$/.test(url.pathname)) {
    e.respondWith(
      caches.open(CACHE_NAME).then(function (c) {
        return c.match(req).then(function (hit) {
          var net = fetch(req).then(function (res) {
            if (res && res.ok) c.put(req, res.clone());
            return res;
          }).catch(function () { return hit; });
          return hit || net;
        });
      })
    );
    return;
  }

  /* Other same-origin assets (icons, manifest): cache-first. */
  e.respondWith(
    caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE_NAME).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});
