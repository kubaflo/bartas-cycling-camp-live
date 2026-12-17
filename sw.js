// Service worker: push notifications + offline app shell and map tiles. Paths are relative to where it is served
// (works at the site root and in a GitHub Pages subfolder).
const SHELL = 'cc-shell-v2';
const TILES = 'cc-tiles-v1';
const BASE = self.registration.scope; // e.g. https://kubaflo.github.io/bartas-cycling-camp-live/
const ASSETS = ['app/', 'app/app.css', 'app/app.js', 'shared.js', 'base.css', 'fb.js', 'gpx.js', 'feedback.js', 'feedback.css', 'firebase-config.js', 'vendor/leaflet.js', 'vendor/leaflet.css', 'img/logo.png', 'img/icon-192.png'].map((p) => BASE + p);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => ![SHELL, TILES].includes(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.hostname === 'server.arcgisonline.com') {
    // map tiles: cache first, so routes still show without signal in the mountains
    e.respondWith(caches.open(TILES).then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok || r.type === 'opaque') c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  if (!e.request.url.startsWith(BASE)) return; // Firebase and other services handle their own caching
  // network first, cached copy when offline
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const cl = r.clone(); caches.open(SHELL).then((c) => c.put(e.request, cl)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { d = { title: 'Bartas Cycling Camp', body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Bartas Cycling Camp', {
    body: d.body || '', icon: BASE + 'img/icon-192.png', badge: BASE + 'img/badge.png', tag: d.id ? 'n' + d.id : d.kind,
    renotify: true, requireInteraction: !!d.urgent, data: { url: BASE + (d.page === 'admin' ? 'admin/' : 'app/') + (d.url || '') },
    vibrate: d.urgent ? [300, 100, 300, 100, 300] : [120],
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || BASE + 'app/';
  const page = new URL(url).pathname.replace(/#.*/, '');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => {
    const same = cs.find((c) => new URL(c.url).pathname === page);
    if (same) { same.navigate(url); return same.focus(); }
    return self.clients.openWindow(url);
  }));
});
