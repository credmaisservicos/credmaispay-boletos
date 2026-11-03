import { createHmac, timingSafeEqual } from "node:crypto";

/** Cookie that carries a signed demo link: it turns on the read-only store preview for that browser only. */
export const DEMO_PASS_COOKIE = "cmp_demo_pass";
export const DEMO_LINK_DAYS = [1, 3, 7] as const;

function key() {
  const base = process.env.DEMO_LINK_SECRET || process.env.SUPABASE_SECRET_KEY;
  return base ? createHmac("sha256", base).update("credmaispay-demo-link-v1").digest() : null;
}

const sign = (expires: number, secret: Buffer) => createHmac("sha256", secret).update(String(expires)).digest("base64url");

/** Token "<expires unix seconds>.<signature>". Null without a server secret. */
export function createDemoToken(days: number, now = Date.now()) {
  const secret = key();
  if (!secret) return null;
  const expires = Math.floor(now / 1000) + days * 86400;
  return `${expires}.${sign(expires, secret)}`;
}

/** Seconds left for a valid token, or 0. */
// shortcut: links cannot be revoked one by one; rotating DEMO_LINK_SECRET revokes all of them.
export function demoTokenSecondsLeft(token: string | null | undefined, now = Date.now()) {
  const secret = key();
  const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token ?? "");
  if (!secret || !match) return 0;
  const expected = Buffer.from(sign(Number(match[1]), secret));
  const given = Buffer.from(match[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 0;
  return Math.max(0, Number(match[1]) - Math.floor(now / 1000));
}
