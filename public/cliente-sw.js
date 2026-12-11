// Customer app service worker: makes /cliente installable and shows a friendly page when offline.
// Pages, balances and boletos are always fetched from the network (they must never come from a cache).
// Only immutable assets are cache-first: hashed build files (/_next/static), app icons and fonts.
const OFFLINE = "/cliente-offline.html";
// shortcut: old build files and replaced icons stay cached until STATIC is bumped; bump it when /brand changes.
const STATIC = "cliente-static-v5";
self.addEventListener("install", (event) => {
  const assets = [OFFLINE, "/brand/credcompras-192.png"].map((path) =>
    new Request(new URL(path, self.location.origin), { credentials: "omit", cache: "reload" }));
  event.waitUntil(caches.open(STATIC).then((cache) => cache.addAll(assets)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => (key.startsWith("cliente-static-") || key === "cliente-v1") && key !== STATIC).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    if (!/^\/cliente(\/|$)/.test(url.pathname)) return;
    event.respondWith(fetch(request).catch(async () => (await caches.match(OFFLINE, { cacheName: STATIC })) ?? Response.error()));
    return;
  }
  if (!url.pathname.startsWith("/_next/static/") && !url.pathname.startsWith("/brand/")) return;
  event.respondWith(caches.open(STATIC).then((cache) => cache.match(request).then((hit) => hit || fetch(request).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }))));
});
// Web Push (due-date reminders): show the notification and open the app on the page from the payload.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
  event.waitUntil(self.registration.showNotification(data.title || "CredCompras", {
    body: data.body || "", icon: "/brand/credcompras-192.png", badge: "/brand/credcompras-192.png", data: { url: data.url || "/cliente/inicio" },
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
