/* Librix service worker — installable + offline shell.
   This same file is deployed at the site root (sw.js, controlling the
   whole app) and kept under assets/ as a fallback registration.
   Strategy, chosen so updates never get stuck:
   - Navigations / HTML: network-first (fresh content wins;
     the cached copy is only an offline fallback).
   - JSON data (books, question banks): stale-while-revalidate —
     cached copy serves instantly, network refreshes in background,
     so repeat book opens are instant even on slow mobile data.
   - Static assets (icons, images, manifest): cache-first, refreshed
     in the background.
   Bump CACHE_VERSION whenever this file's strategy changes; old
   caches are deleted on activate. */
"use strict";

var CACHE_VERSION = "librix-v25.9";
var SHELL_CACHE = CACHE_VERSION + "-shell";
var RUNTIME_CACHE = CACHE_VERSION + "-runtime";

/* The app root relative to wherever this worker lives:
   root sw.js -> "./", assets/sw.js -> "../". */
var IN_ASSETS = /\/assets\/sw\.js$/.test(self.location.pathname);
var ROOT = IN_ASSETS ? "../" : "./";

function rootUrl(path) { return new URL(ROOT + path, self.location.href).href; }

var SHELL_FILES = [
  "",
  "index.html",
  "offline.html",
  "assets/manifest.json",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/icon-maskable-512.png",
  "assets/apple-touch-icon.png",
  "assets/founder.jpg"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      /* Cache each shell file independently: one missing file must
         never fail the whole install. */
      return Promise.all(SHELL_FILES.map(function (path) {
        return cache.add(rootUrl(path)).catch(function () { /* optional */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        return key.indexOf(CACHE_VERSION) === 0 ? null : caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isHtmlOrJson(request, url) {
  return request.mode === "navigate" ||
    /\.html?$/.test(url.pathname) ||
    /\.json$/.test(url.pathname) ||
    url.pathname.endsWith("/");
}

function networkFirst(request) {
  return fetch(request).then(function (response) {
    if (response && response.ok) {
      var copy = response.clone();
      caches.open(RUNTIME_CACHE).then(function (cache) {
        cache.put(request, copy);
      }).catch(function () {});
    }
    return response;
  }).catch(function () {
    return caches.match(request, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      if (request.mode === "navigate") {
        /* Offline shell: the app itself opens; data files that were
           never fetched will show the app's own retry message. */
        return caches.match(rootUrl("index.html"), { ignoreSearch: true })
          .then(function (shell) {
            return shell || caches.match(rootUrl("offline.html"), { ignoreSearch: true });
          });
      }
      throw new Error("offline and not cached");
    });
  });
}

var RUNTIME_CAP = 80;
function trimRuntimeCache(cache) {
  return cache.keys().then(function (keys) {
    if (keys.length <= RUNTIME_CAP) return null;
    /* Oldest entries first (insertion order). */
    return Promise.all(keys.slice(0, keys.length - RUNTIME_CAP).map(function (k) {
      return cache.delete(k);
    }));
  }).catch(function () {});
}
function staleWhileRevalidate(request, event) {
  return caches.open(RUNTIME_CACHE).then(function (cache) {
    return cache.match(request, { ignoreSearch: true }).then(function (cached) {
      var network = fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          cache.put(request, copy).then(function () { return trimRuntimeCache(cache); })
            .catch(function () {});
        }
        return response;
      }).catch(function () { return cached; });
      if (cached) {
        if (event && event.waitUntil) event.waitUntil(network.catch(function () {}));
        return cached;
      }
      return network.then(function (response) {
        if (response) return response;
        throw new Error("offline and not cached");
      });
    });
  });
}
function cacheFirst(request) {
  return caches.match(request, { ignoreSearch: true }).then(function (cached) {
    var network = fetch(request).then(function (response) {
      if (response && response.ok) {
        var copy = response.clone();
        caches.open(RUNTIME_CACHE).then(function (cache) {
          cache.put(request, copy);
        }).catch(function () {});
      }
      return response;
    }).catch(function () { return cached; });
    return cached || network;
  });
}

self.addEventListener("fetch", function (event) {
  var request = event.request;
  if (request.method !== "GET") return;
  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  /* Cross-origin (fonts, visitor counter) passes straight through —
     never cached, never intercepted. */
  if (url.origin !== self.location.origin) return;
  if (/\.json$/.test(url.pathname)) {
    event.respondWith(staleWhileRevalidate(request, event));
  } else {
    event.respondWith(isHtmlOrJson(request, url) ? networkFirst(request) : cacheFirst(request));
  }
});

self.addEventListener("message", function (event) {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});
