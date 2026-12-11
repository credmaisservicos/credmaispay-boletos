import "server-only";
import { publicAppHosts } from "@/lib/public-app-hosts";

/**
 * Public origin of the request. Behind the proxy, request.url carries the container address
 * (0.0.0.0:3000), so redirects must use the forwarded host — accepted only when it is one of the
 * configured panel hosts (never an arbitrary header value).
 */
export function publicOrigin(request: Request) {
  const allowed = publicAppHosts();
  const forwarded = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
  if (allowed.includes(forwarded)) return `https://${forwarded}`;
  if (allowed.length) return `https://${allowed[0]}`;
  // Single-host environments (staging) set only APP_URL.
  if (process.env.APP_URL) return new URL(process.env.APP_URL).origin;
  return new URL(request.url).origin;
}
