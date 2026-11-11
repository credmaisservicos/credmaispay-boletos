import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** Standard Webhooks signature (the format Supabase Auth hooks use): HMAC-SHA256 of "id.timestamp.body", 5 min window. */
export function validAuthHookSignature(secret: string | undefined, headers: Headers, body: string, now = Date.now()) {
  const key = secret?.replace(/^v1,whsec_/, "");
  const id = headers.get("webhook-id"), timestamp = headers.get("webhook-timestamp"), signatures = headers.get("webhook-signature");
  if (!key || !id || !timestamp || !signatures) return false;
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(now / 1000 - Number(timestamp)) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", Buffer.from(key, "base64")).update(`${id}.${timestamp}.${body}`).digest("base64"));
  return signatures.split(" ").some((item) => {
    const given = Buffer.from(item.replace(/^v1,/, ""));
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
