// Offline-Speicher. Alle Dateien einer Version gehören zusammen: Bei Änderungen am Spiel die Nummer erhöhen,
// dann lädt die App alles neu und übernimmt es im Hauptmenü von selbst.
const CACHE = 'bastion-v10';
const ASSETS = ['./', './index.html', './app.js', './lib.js', './karten.js', './manifest.json',
  './apple-touch-icon.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request)));
});
