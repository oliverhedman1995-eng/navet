// Navet service worker: offline-skal + web push.
const SHELL = 'navet-skal-v4';
const FILES = ['./', './index.html', './app.css', './app.js', './sortera.js', './manifest.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Egna filer: nätet först (uppdateras direkt), cachen när offline.
// CDN och typsnitt: cachen först (versionerade URL:er). Supabase-API:t går alltid direkt mot nätet.
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET' || request.url.includes('.supabase.co/')) return;
  const url = new URL(request.url);
  const egen = url.origin === location.origin;
  const key = request.mode === 'navigate' ? './index.html' : request;
  e.respondWith(caches.open(SHELL).then(async (cache) => {
    const hit = await cache.match(key, { ignoreSearch: egen });
    if (hit && !egen) return hit;
    try {
      const res = await fetch(request);
      if (res.ok || res.type === 'opaque') cache.put(key, res.clone());
      return res;
    } catch (err) {
      if (hit) return hit;
      throw err;
    }
  }));
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Navet', {
    body: d.body || '',
    tag: d.tag || 'navet',
    icon: 'assets/nav/icon-192.png',
    badge: 'assets/nav/icon-192.png',
    data: { url: d.url || './' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    const w = wins.find((c) => c.url.startsWith(self.registration.scope));
    return w ? w.focus().then(() => w.navigate(target)) : self.clients.openWindow(target);
  }));
});
