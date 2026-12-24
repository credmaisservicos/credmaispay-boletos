/**
 * Pure calendar helpers on `YYYY-MM-DD` strings. Safe on server and client: they never read
 * the runtime clock or time zone, so a date computed on the server (in Brazil time) and
 * passed to a client form hydrates to the same value.
 */
const parts = (day: string) => day.split("-").map(Number) as [number, number, number];
const pad = (value: number) => String(value).padStart(2, "0");

export function addDays(day: string, offset: number) {
  const [year, month, date] = parts(day);
  const result = new Date(Date.UTC(year, month - 1, date + offset));
  return `${result.getUTCFullYear()}-${pad(result.getUTCMonth() + 1)}-${pad(result.getUTCDate())}`;
}

/** `YYYY-MM` for the month `offset` months before the month of `day`. */
export function monthBefore(day: string, offset: number) {
  const [year, month] = parts(day);
  const result = new Date(Date.UTC(year, month - 1 - offset, 1));
  return `${result.getUTCFullYear()}-${pad(result.getUTCMonth() + 1)}`;
}

/** A custom start date (YYYY-MM-DD, 1 to 730 days back) as a number of days from today, or null when missing or out of range. */
export function daysSince(since: string | null | undefined, today: string) {
  if (!since || !/^\d{4}-\d{2}-\d{2}$/.test(since)) return null;
  const days = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${since}T12:00:00Z`)) / 86_400_000);
  return Number.isFinite(days) && days >= 1 && days <= 730 && addDays(today, -days) === since ? days : null;
}