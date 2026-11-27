/** @typedef {{ nodeEnv: string, supabaseConfigured: boolean, demoEnabled: boolean }} PreviewEnvironment */
/** @typedef {PreviewEnvironment & { role: string | null }} PreviewRequest */

export const PREVIEW_ROLES = Object.freeze(["store_admin", "store_staff", "operator", "field_agent"]);
export const PREVIEW_ROLE_COOKIE = "cmp_preview_role";
export const PREVIEW_BROWSER_COOKIE = "cmp_preview_browser";
const previewRoles = new Set(PREVIEW_ROLES);
const PREVIEW_PAGE_PREFIXES = Object.freeze(["/loja", "/rua", "/operador", "/entrar", "/instalar", "/previa", "/termos", "/privacidade", "/crediario-digital", "/cadastro-loja", "/unidades"]);
const developerAssets = new Set([
  "/desenvolvedores", "/desenvolvedores/importacao", "/desenvolvedores/guia.pdf", "/desenvolvedores/colecao.json", "/api/v1/openapi.json",
  "/modelos/importacao/clientes.csv", "/modelos/importacao/clientes.xlsx", "/modelos/importacao/produtos.csv", "/modelos/importacao/produtos.xlsx",
]);

/** @param {PreviewEnvironment} environment */
export function isPreviewAvailable({ nodeEnv, supabaseConfigured, demoEnabled }) {
  return (nodeEnv === "development" && !supabaseConfigured)
    || (nodeEnv === "production" && demoEnabled);
}

/** @param {PreviewRequest} request */
export function shouldUsePreview({ nodeEnv, supabaseConfigured, demoEnabled, role }) {
  if (nodeEnv === "development" && !supabaseConfigured) return true;
  return nodeEnv === "production" && demoEnabled && previewRoles.has(role);
}

/** @param {string} method */
export function isReadOnlyPreviewMethod(method) {
  return ["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

/** @param {string} pathname */
export function isPreviewPagePath(pathname) {
  return pathname === "/" || PREVIEW_PAGE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** @param {string} method @param {string} pathname @param {boolean} allowLocalSandbox */
export function isAllowedPreviewRequest(method, pathname, allowLocalSandbox = false) {
  const localSandbox = allowLocalSandbox && (pathname === "/demo" || pathname.startsWith("/demo/"));
  const panelOfflineAsset = pathname === "/painel-sw.js" || pathname === "/painel-offline.html";
  return isReadOnlyPreviewMethod(method) && (isPreviewPagePath(pathname) || localSandbox || panelOfflineAsset || developerAssets.has(pathname));
}

/** @param {string} cookieHeader */
export function hasPreviewBrowserMarker(cookieHeader) {
  return cookieHeader.split(";").some((cookie) => cookie.trim() === `${PREVIEW_BROWSER_COOKIE}=1`);
}

/** @param {boolean} supabaseConfigured @param {string} cookieHeader */
export function shouldCreateBrowserSupabaseClient(supabaseConfigured, cookieHeader) {
  return supabaseConfigured && !hasPreviewBrowserMarker(cookieHeader);
}
