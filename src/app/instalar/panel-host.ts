export function panelForHost(headers: Headers) {
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  if (host && host === process.env.ADMIN_HOST?.toLowerCase()) return "operator";
  if (host && host === process.env.STORE_HOST?.toLowerCase()) return "store";
  return null;
}
