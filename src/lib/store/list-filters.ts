/** Repeated or malformed URL text never reaches string methods in list filters. */
export function storeQueryText(value: unknown, maxLength = 100) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

/** Bound URL input before it reaches database paging or array slicing. */
export function storeListPage(value?: string) {
  const page = Number(value);
  return Number.isFinite(page) ? Math.min(100_000, Math.max(1, Math.floor(page))) : 1;
}

export function storeFilterDay(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return "";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

/** Accept national Brazilian numbers or an explicit +55, without duplicating the country. */
export function storeContactPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  const local = /^55\d{10,11}$/.test(digits) ? digits.slice(2) : digits;
  return /^[1-9]\d{9,10}$/.test(local) ? `55${local}` : null;
}
