export type ReceivableRow = { month: string; late: boolean; cents: number; items: number };

export function readReceivableFilters(params: { meses?: string; situacao?: string }) {
  const months = ["3", "6", "12", "todos"].includes(params.meses ?? "") ? params.meses! : "12";
  const status = ["avencer", "atraso", "todas"].includes(params.situacao ?? "") ? params.situacao! : "avencer";
  return { months, status };
}

/** Horizon applies to future amounts; overdue amounts remain visible when selected. */
export function filterReceivables(rows: ReceivableRow[], filters: ReturnType<typeof readReceivableFilters>, today: string) {
  const start = today.slice(0, 7);
  const end = new Date(`${start}-01T12:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + (filters.months === "todos" ? 0 : Number(filters.months)));
  return rows.filter((row) => row.late ? filters.status !== "avencer" : filters.status !== "atraso"
    && (filters.months === "todos" || (row.month.slice(0, 7) >= start && row.month.slice(0, 7) < end.toISOString().slice(0, 7))))
    .sort((a, b) => a.month.localeCompare(b.month) || Number(b.late) - Number(a.late));
}
