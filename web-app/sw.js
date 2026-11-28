const APP_CACHE = 'color-vision-app-v4';
const IMG_CACHE = 'color-vision-imgs-v2';

const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css?v=4',
  './app.js?v=4',
  './data/plates.js?v=4',
  './manifest.json'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(APP_CACHE)
      .then(cache => cache.addAll(CORE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k !== APP_CACHE && k !== IMG_CACHE)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cache-first for plate images (strip retry query param when matching cache)
  if (url.pathname.includes('/images/') && url.pathname.endsWith('.jpg')) {
    const cleanUrl = url.origin + url.pathname;
    event.respondWith(
      caches.open(IMG_CACHE).then(cache =>
        cache.match(cleanUrl).then(cached => {
          if (cached) return cached;
          return fetch(req).then(resp => {
            if (resp && resp.ok) {
              cache.put(cleanUrl, resp.clone());
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  // Network-first with cache fallback for HTML/CSS/JS/data so updates arrive cleanly
  event.respondWith(
    fetch(req)
      .then(resp => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches.open(APP_CACHE).then(cache => cache.put(req, clone));
        }
        return resp;
      })
      .catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
  );
});
