const RECORD = /^\/(loja|operador)\/(solicitacoes|clientes|lojas|suporte)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/venda)?$/i;

/** Store paths and opaque record IDs only. Search terms and document links are never retained. */
export function allowedVisit(href, screens, area) {
  if (typeof href !== "string") return undefined;
  if (screens.includes(href)) return href;
  const match = RECORD.exec(href);
  if (!match) return undefined;
  const [, panel, section, , sale] = match;
  if (panel !== (area === "store" ? "loja" : "operador") || !screens.includes(`/${panel}/${section}`)) return undefined;
  if (sale && (panel !== "loja" || section !== "solicitacoes")) return undefined;
  return href;
}

export function addRecent(recent, href) {
  return [href, ...recent.filter((item) => item !== href)].slice(0, 5);
}

export function readNavigationPreferences(raw, screens, area) {
  let preferences;
  try { preferences = JSON.parse(raw ?? "null"); } catch { /* Unusable browser storage. */ }
  const pinned = Array.isArray(preferences?.pinned) ? preferences.pinned.filter((href) => screens.includes(href)) : [];
  const recent = Array.isArray(preferences?.recent) ? preferences.recent.filter((href) => allowedVisit(href, screens, area)) : [];
  return { pinned: [...new Set(pinned)], recent: [...new Set(recent)].slice(0, 5) };
}
