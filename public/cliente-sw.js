// Customer app service worker: makes /cliente installable and shows a friendly page when offline.
// Pages are always fetched from the network (balances and boletos must never come from a cache).
const OFFLINE = "/cliente-offline.html";
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open("cliente-v1").then((cache) => cache.addAll([OFFLINE, "/brand/app-icon-192.png"])));
  self.skipWaiting();
});
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => caches.match(OFFLINE)));
});
