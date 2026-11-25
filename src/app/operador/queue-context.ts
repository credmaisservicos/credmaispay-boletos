/** Keep credit list filters and pagination inside the operator panel. */
export function queueReturnHref(requested?: string) {
  try {
    const url = new URL((requested ?? "").slice(0, 2000), "http://local");
    if (url.origin === "http://local" && (url.pathname === "/operador/fila" || url.pathname === "/operador/solicitacoes")) return `${url.pathname}${url.search}`;
  } catch { /* Invalid return address: use the queue. */ }
  return "/operador/fila";
}

export function queueReturnLabel(href: string) {
  return href.split("?")[0] === "/operador/solicitacoes" ? "Voltar às solicitações" : "Voltar à fila";
}
