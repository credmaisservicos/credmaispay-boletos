/** Parses a calendar-valid datetime-local minute in Brazil time (-03:00). */
export function parseTaskDateTime(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || value.startsWith("0000")) return null;
  const date = new Date(`${value}:00-03:00`);
  if (!Number.isFinite(date.getTime())) return null;
  const local = new Date(date.getTime() - 3 * 60 * 60 * 1000);
  return local.toISOString().slice(0, 16) === value ? date : null;
}
