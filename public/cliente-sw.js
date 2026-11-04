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
// Web Push (due-date reminders): show the notification and open the app on the page from the payload.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
  event.waitUntil(self.registration.showNotification(data.title || "CredMaisPay", {
    body: data.body || "", icon: "/brand/app-icon-192.png", badge: "/brand/app-icon-192.png", data: { url: data.url || "/cliente/inicio" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/cliente/inicio", self.location.origin);
  const target = url.origin === self.location.origin && url.pathname.startsWith("/cliente") ? url.href : `${self.location.origin}/cliente/inicio`;
  event.waitUntil(self.clients.matchAll({ type: "window" }).then((list) => {
    const open = list[0];
    if (!open) return self.clients.openWindow(target);
    return open.focus().then((client) => client.navigate(target)).catch(() => self.clients.openWindow(target));
  }));
});
