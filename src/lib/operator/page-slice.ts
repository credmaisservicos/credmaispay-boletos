/** One page of a list: the page is clamped to the existing ones, so every row stays reachable. */
export function pageSlice<T>(rows: T[], rawPage: unknown, size: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(Math.max(1, Math.floor(Number(rawPage) || 1)), pages);
  return { page, rows: rows.slice((page - 1) * size, page * size) };
}
