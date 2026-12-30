// shopping-list — service worker: pre-cache the app shell for offline use.
//
// DEPLOY FOOTGUN: fetches are answered cache-first, so a stale cache silently
// eats new deploys. Bump CACHE_VERSION on EVERY deploy — that is what triggers
// the install/activate cycle that replaces the old cache.
const CACHE_PREFIX = 'shopping-list-v';
const CACHE_VERSION = `${CACHE_PREFIX}10`;

// Every file the app needs to open offline. New files must be added here too.
const APP_SHELL = [
  './',
  './index.html',
  './css/style.css',
  './js/app.js',
  './js/state.js',
  './js/location.js',
  './js/vendor/Sortable.min.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL))
  );
  // Don't wait for old tabs to close before the new worker takes over.
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Delete caches left behind by previous CACHE_VERSIONs. Only ours: caches are
  // shared by every app on the same origin (all of cr0ck3t.github.io).
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_VERSION)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // Cache-first: right for an app shell that only changes on deploy.
  event.respondWith(
    caches
      .match(event.request)
      .then((cached) => cached || fetch(event.request))
  );
});
