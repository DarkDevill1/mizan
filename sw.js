// Mizan Offline-First Service Worker (v3)
// Network-first with instant offline cache fallback for HTML & JS/CSS so updates
// never stay permanently stale while guaranteeing 100% offline launch & operation.
const CACHE_NAME = 'mizan-cache-v3';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './css/views.css',
  './js/app.js',
  './js/utils/money.js',
  './js/utils/date.js',
  './js/utils/csv.js',
  './js/utils/crypto.js',
  './js/utils/dom.js',
  './js/utils/id.js',
  './js/data/currencies.js',
  './js/data/defaults.js',
  './js/data/db.js',
  './js/data/backup.js',
  './js/data/store.js',
  './js/charts/charts.js',
  './js/ui/icons.js',
  './js/ui/toast.js',
  './js/ui/modal.js',
  './js/ui/quickAdd.js',
  './js/ui/onboarding.js',
  './js/ui/lockScreen.js',
  './js/ui/reminders.js',
  './js/views/homeView.js',
  './js/views/transactionsView.js',
  './js/views/planningView.js',
  './js/views/reportsView.js',
  './js/views/settingsView.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_ASSETS))
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first, fall back to cached index.html offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  // Static app assets: network-first when online with fast cache fallback offline
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((cached) => cached || new Response('Offline', { status: 503, statusText: 'Offline' })))
  );
});
