export const MAX_CUSTOMER_TAGS = 8;

/** Same rule as public.store_customer_tag(): trimmed, single spaces, lower case, 1 to 24 characters, no control characters. */
export function normalizeCustomerTag(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const tag = raw.trim().replace(/\s+/g, " ").toLowerCase();
  return tag.length >= 1 && tag.length <= 24 && !/[\u0000-\u001f\u007f]/.test(tag) ? tag : null;
}
