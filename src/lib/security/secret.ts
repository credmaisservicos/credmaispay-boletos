import "server-only";
import { timingSafeEqual } from "node:crypto";

/** Constant-time comparison of a bearer secret (e.g. CRON_SECRET). */
export function bearerMatches(header: string | null, expected: string | undefined) {
  if (!expected || !header) return false;
  const received = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const wanted = Buffer.from(expected);
  return received.length === wanted.length && timingSafeEqual(received, wanted);
}
