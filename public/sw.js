const CACHE = 'recordance-v37';
const ASSETS = ['/', '/style.css?v=37', '/app.js?v=37', '/fast-export.js?v=37', '/manifest.json?v=37', '/icon.svg?v=37', '/icon-192.png?v=37', '/icon-512.png?v=37', '/apple-touch-icon.png?v=37'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => { if (event.request.method === 'GET') event.respondWith(fetch(event.request).catch(() => caches.match(event.request))); });
