// Store/operator panel service worker (scope "/"): only Web Push, no caching (pages always come from the network).
self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });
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
