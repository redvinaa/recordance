const CACHE = 'recordance-v36';
const ASSETS = ['/', '/style.css?v=36', '/app.js?v=36', '/fast-export.js?v=36', '/manifest.json?v=36', '/icon.svg?v=36', '/icon-192.png?v=36', '/icon-512.png?v=36', '/apple-touch-icon.png?v=36'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => { if (event.request.method === 'GET') event.respondWith(fetch(event.request).catch(() => caches.match(event.request))); });
