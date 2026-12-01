const CACHE = 'recordance-v34';
const ASSETS = ['/', '/style.css?v=34', '/app.js?v=34', '/fast-export.js?v=34', '/manifest.json?v=34', '/icon.svg?v=34', '/icon-192.png?v=34', '/icon-512.png?v=34', '/apple-touch-icon.png?v=34'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => { if (event.request.method === 'GET') event.respondWith(fetch(event.request).catch(() => caches.match(event.request))); });
