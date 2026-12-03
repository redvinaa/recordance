const CACHE = 'recordance-v40';
const ASSETS = ['/', '/style.css?v=40', '/app.js?v=40', '/fast-export.js?v=40', '/manifest.json?v=40', '/icon.svg?v=40', '/icon-192.png?v=40', '/icon-512.png?v=40', '/apple-touch-icon.png?v=40'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))));
self.addEventListener('fetch', event => { if (event.request.method === 'GET') event.respondWith(fetch(event.request).catch(() => caches.match(event.request))); });
