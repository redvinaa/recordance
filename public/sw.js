const CACHE = 'recordance-v33';
const ASSETS = ['/', '/style.css?v=33', '/app.js?v=33', '/fast-export.js?v=33', '/manifest.json?v=33', '/icon.svg?v=33', '/icon-192.png?v=33', '/icon-512.png?v=33', '/apple-touch-icon.png?v=33'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => { if (event.request.method === 'GET') event.respondWith(fetch(event.request).catch(() => caches.match(event.request))); });
