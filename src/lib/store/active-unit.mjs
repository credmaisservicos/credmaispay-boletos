// The unit (store) a request works on. The database resolves and checks it for every request
// (private.active_unit); this module only reads what the browser asked for.
export const ACTIVE_UNIT_HEADER = "x-active-store";
export const ACTIVE_UNIT_COOKIE = "cm_unit";
/** Per-tab memory (sessionStorage): the unit this tab was last used on. */
export const TAB_UNIT_KEY = "cm_unit_tab";
export const STORE_DOWNLOAD_PARAM = "unidade";
export const STORE_DOWNLOAD_HEADER = "x-store-download";

/** A new login must not inherit the unit of another session in the same browser. */
export function clearBrowserUnitSelection() {
  try { window.sessionStorage.removeItem(TAB_UNIT_KEY); } catch { /* storage blocked */ }
  document.cookie = `${ACTIVE_UNIT_COOKIE}=; path=/; max-age=0; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A unit id exactly as the database accepts it (lowercase uuid), or null. */
export function parseUnitId(value) {
  const text = String(value ?? "").trim().toLowerCase();
  return UUID.test(text) ? text : null;
}

/** The tab names its unit in the header of every request; the cookie is only the default of a fresh page load. */
export function requestedUnit({ header, cookie }) {
  return header != null ? parseUnitId(header) ?? "invalid" : parseUnitId(cookie);
}

/**
 * What the page does with the answer of the database (current_unit):
 * - selected: the request named a usable unit;
 * - needsChoice: several units and none was picked (or the picked one is no longer usable) -> choice screen.
 */
export function unitState({ requested, row }) {
  const usable = Boolean(row?.store_id);
  const multi = Number(row?.units ?? 1) > 1;
  const selected = Boolean(requested) && usable;
  return { selected, multi, needsChoice: Boolean(requested && !usable) || (multi && !selected) };
}

/** Header sent by the browser for a request of a page rendered for `unit` (same-origin only). */
export function withUnitHeader(headers, unit) {
  const next = new Headers(headers ?? undefined);
  if (unit && !next.has(ACTIVE_UNIT_HEADER)) next.set(ACTIVE_UNIT_HEADER, unit);
  return next;
}

/** @param {string} pathname */
export function isStoreDownload(pathname) {
  return /^\/loja\/(?:[a-z-]+\/exportar|exportar-modulos|repasses\/ofx|certificado)\/?$/.test(pathname)
    || /^\/loja\/repasses\/[^/]+\/comprovante\/?$/.test(pathname)
    || /^\/loja\/mensalidade\/[^/]+\/recibo\/?$/.test(pathname)
    || /^\/loja\/orcamentos\/[^/]+\/pdf\/?$/.test(pathname)
    || /^\/loja\/importacoes\/[^/]+\/erros\/?$/.test(pathname)
    || /^\/api\/(?:documentos\/[^/]+|consultas\/[^/]+\/pdf|contratos-loja\/[^/]+)\/?$/.test(pathname);
}

/** @param {Pick<URL, "pathname" | "searchParams">} url @param {HeadersInit} headers */
export function storeDownloadHeaders(url, headers) {
  if (!isStoreDownload(url.pathname)) return null;
  const values = url.searchParams.getAll(STORE_DOWNLOAD_PARAM);
  const unit = values.length > 0 ? (values.length === 1 ? parseUnitId(values[0]) : null) ?? "invalid" : null;
  const next = withUnitHeader(headers, unit);
  next.set(STORE_DOWNLOAD_HEADER, "1");
  return next;
}

/** @param {boolean} explicit @param {number} units */
export function requireDownloadUnit(explicit, units) {
  return !explicit && units !== 1;
}
