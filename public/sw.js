const CACHE = 'recordance-v35';
const ASSETS = ['/', '/style.css?v=35', '/app.js?v=35', '/fast-export.js?v=35', '/manifest.json?v=35', '/icon.svg?v=35', '/icon-192.png?v=35', '/icon-512.png?v=35', '/apple-touch-icon.png?v=35'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => { if (event.request.method === 'GET') event.respondWith(fetch(event.request).catch(() => caches.match(event.request))); });
