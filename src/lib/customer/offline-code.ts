export const CUSTOMER_OFFLINE_COOKIE = "__Host-cmp_cliente_offline";
export const CUSTOMER_OFFLINE_COOKIE_OPTIONS = { httpOnly: false, secure: true, sameSite: "lax", path: "/" } as const;

export function readOfflineCodeMarker(cookies: string) {
  const prefix = CUSTOMER_OFFLINE_COOKIE + "=";
  return cookies.split(";").map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(prefix))?.slice(prefix.length);
}
