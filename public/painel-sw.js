// Only the static offline notice is cached. Authenticated pages always come from the network.
const OFFLINE = "/painel-offline.html";
const OFFLINE_CACHE = "painel-offline-v1";
self.addEventListener("install", (event) => {
  const notice = new Request(new URL(OFFLINE, self.location.origin), { credentials: "omit", cache: "reload" });
  event.waitUntil(caches.open(OFFLINE_CACHE).then((cache) => cache.add(notice)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !/^\/(loja|operador|rua|unidades)(\/|$)/.test(url.pathname)) return;
  event.respondWith(fetch(request).catch(async () => (await caches.match(OFFLINE, { cacheName: OFFLINE_CACHE })) ?? Response.error()));
});
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { /* not JSON */ }
  event.waitUntil(self.registration.showNotification(data.title || "CredMaisPay", {
    body: data.body || "", icon: "/brand/credmaispay-icon.png", badge: "/brand/credmaispay-icon.png", data: { url: data.url || "/" },
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only paths on this origin are opened.
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  const target = url.origin === self.location.origin ? url.href : `${self.location.origin}/`;
  if (url.origin === self.location.origin && url.pathname === "/unidades/antecipacao-enviada") {
    event.waitUntil(self.clients.openWindow(target));
    return;
  }
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const open = list.find((client) => !new URL(client.url).pathname.startsWith("/cliente"));
    if (!open) return self.clients.openWindow(target);
    return open.focus().then((client) => client.navigate(target)).catch(() => self.clients.openWindow(target));
  }));
});
