export function previousFieldMonth(month) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - 1);
  return date.toISOString().slice(0, 7);
}

export function monthlyChange(current, previous) {
  return { difference: current - previous, percent: previous > 0 ? Math.round((current - previous) * 100 / previous) : null };
}

export function compareFieldResults(current, previous) {
  const rows = new Map(previous.map(row => [row.seller_id, { seller_id: row.seller_id, name: row.name, current: null, previous: row }]));
  for (const row of current) rows.set(row.seller_id, { ...rows.get(row.seller_id), seller_id: row.seller_id, name: row.name, current: row, previous: rows.get(row.seller_id)?.previous ?? null });
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}
