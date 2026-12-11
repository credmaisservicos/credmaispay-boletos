import { configuredHosts } from "@/lib/public-app-hosts";

export function panelForHost(headers: Headers) {
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  if (host && configuredHosts("ADMIN_HOST", "ADMIN_HOST_ALIASES").includes(host)) return "operator";
  if (host && configuredHosts("STORE_HOST", "STORE_HOST_ALIASES").includes(host)) return "store";
  return null;
}
