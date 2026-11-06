/** Keep queue filters and pagination without accepting an external return address. */
export function queueReturnHref(requested?: string) {
  try {
    const url = new URL((requested ?? "").slice(0, 2000), "http://local");
    if (url.origin === "http://local" && url.pathname === "/operador/fila") return `${url.pathname}${url.search}`;
  } catch { /* Invalid return address: use the queue. */ }
  return "/operador/fila";
}
