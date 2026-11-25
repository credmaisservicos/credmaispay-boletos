import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const FIELD_RECEIPT_TTL_SECONDS = 30 * 60;
export const fieldReceiptName = (reference) => `cmp_field_receipt_${reference}`;

const processKey = randomBytes(32);

const signature = (body, agentId, reference, secret) => createHmac("sha256", secret || processKey)
  .update(`credmaispay-field-receipt-v1:${agentId}:${reference}:${body}`)
  .digest("base64url");

/** The receipt carries the photo link only in a short-lived, HttpOnly cookie. */
export function issueFieldReceipt(agentId, reference, token, { now = Date.now(), secret = process.env.SUPABASE_SECRET_KEY } = {}) {
  const expires = Math.floor(now / 1000) + FIELD_RECEIPT_TTL_SECONDS;
  const body = `${expires}.${token}`;
  return `${body}.${signature(body, agentId, reference, secret)}`;
}

export function fieldReceiptCookie(agentId, reference, token) {
  return /** @type {const} */ ({
    name: fieldReceiptName(reference),
    value: issueFieldReceipt(agentId, reference, token),
    path: "/rua/nova",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: FIELD_RECEIPT_TTL_SECONDS,
  });
}

export function readFieldReceipt(value, agentId, reference, { now = Date.now(), secret = process.env.SUPABASE_SECRET_KEY } = {}) {
  const parts = /^(\d{10})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/.exec(value ?? "");
  if (!parts || Number(parts[1]) <= Math.floor(now / 1000)) return null;
  const expected = signature(`${parts[1]}.${parts[2]}`, agentId, reference, secret);
  return timingSafeEqual(Buffer.from(parts[3]), Buffer.from(expected)) ? parts[2] : null;
}
