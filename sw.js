/* Offline cache. Bump VERSION on every release so phones pick up the update. */
const VERSION = 'v0.3.2-beta';
/* The original app is on the same github.io origin: only touch caches with this app's prefix. */
const PREFIX = 'workout-log-beta-';
const CACHE = PREFIX + VERSION;
const FILES = [
  './', 'index.html', 'styles.css', 'plan-sample.js', 'engine.js', 'app.js', 'manifest.webmanifest',
  'fonts/inter.woff2', 'fonts/spacegrotesk.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  /* cache: 'reload' skips the browser's HTTP cache, so a new release never stores an older copy of a file. */
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.indexOf(PREFIX) === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match('index.html')))
  );
});
