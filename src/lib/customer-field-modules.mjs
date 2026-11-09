/** Exact-cent proposal only. Financial approval remains with the operator. */
export function renegotiationPlan(total, entry, count, capacity) {
  if (![total, entry, count, capacity].every(Number.isSafeInteger) || total < 1 || total > 99999999999 || entry < 0 || entry >= total || count < 0 || count > 48 || capacity < 0) return null;
  const remaining = total - entry;
  const term = count || (capacity > 0 ? Math.ceil(remaining / capacity) : 0);
  if (term < 1 || term > 48 || term > remaining) return null;
  const base = Math.floor(remaining / term), extra = remaining % term;
  if (capacity && base + Number(extra > 0) > capacity) return null;
  return { total_cents: total, entry_cents: entry, installments: Array.from({ length: term }, (_, i) => base + Number(i < extra)) };
}
export function validMonth(value) { return /^20\d{2}-(0[1-9]|1[0-2])$/.test(value); }
export function boundedInteger(value, min, max) {
  if (!/^\d+$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
}
