/* ==================================================================
   service-worker.js — PWA piece #2: offline support.

   A service worker is a script the browser runs in the BACKGROUND,
   separate from any page. It can't touch the DOM. Its superpower is
   intercepting network requests (the "fetch" event) and answering
   them from a cache — which is what makes the app work with no signal.

   Lifecycle: install → activate → (then it handles fetches).
   Bump CACHE_VERSION whenever you change any cached file, so the old
   cache is thrown away and users get the new version.
================================================================== */
const CACHE_VERSION = 'v53';
const CACHE_NAME = `workout-tracker-${CACHE_VERSION}`;

// The "app shell": the minimum set of files needed to boot offline.
// Relative URLs resolve against the SW's location, so this works under
// a subpath (github.io/pwa/) with no changes.
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/store.js',
  './js/ui.js',
  './js/bodymap.js',
  './js/shareimage.js',
  './js/buddy.js',
  './js/game.js',
  './js/journey.js',
  './js/coach.js',
  './js/wrapped.js',
  './js/cardio.js',
  './js/trip.js',
  './js/road.js',
  './js/app.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

// ---- install: pre-cache the app shell ----
self.addEventListener('install', (event) => {
  event.waitUntil(
    // cache: 'reload' goes to the network, past the browser's own HTTP cache.
    // Without it, a file fetched in the last few minutes (GitHub Pages lets
    // browsers keep files for 10) could be the OLD one, and it would then
    // sit in the new version's cache until the next release.
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL.map(url => new Request(url, { cache: 'reload' }))))
  );
  self.skipWaiting(); // activate the new SW immediately
});

// ---- activate: delete caches from older versions ----
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim(); // control open pages right away
});

// ---- fetch: cache-first, with a network fallback ----
// For a static, offline-first app this is the simplest solid strategy:
//   1. serve from cache if we have it (instant, works offline)
//   2. otherwise hit the network, and stash a copy for next time
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return; // only cache GETs

  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        // Cache same-origin successful responses for next time.
        if (response.ok && new URL(request.url).origin === self.location.origin) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }).catch(() => {
        // Offline and not cached: for navigations, fall back to the shell.
        if (request.mode === 'navigate') return caches.match('./index.html');
      });
    })
  );
});
