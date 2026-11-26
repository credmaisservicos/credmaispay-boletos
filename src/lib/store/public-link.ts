/** Public links require both a registered store slug and a configured absolute origin. */
export function publicStoreLink(route: "ficha" | "simular" | "cliente/cadastro", slug?: string | null) {
  const origin = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL;
  if (!slug?.trim() || !origin) return null;
  try {
    const url = new URL(origin);
    if (url.username || url.password || (url.protocol !== "https:" && !(process.env.NODE_ENV === "development" && url.protocol === "http:"))) return null;
    url.pathname = `/${route}/${encodeURIComponent(slug)}`;
    url.search = ""; url.hash = "";
    return url.href;
  } catch { return null; }
}
