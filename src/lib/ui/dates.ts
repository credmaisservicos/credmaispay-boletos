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
