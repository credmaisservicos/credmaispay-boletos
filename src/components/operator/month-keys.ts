/** The last `count` months in Brazil time, oldest first: key "2026-11" and short label "nov". */
export function lastMonths(count: number, now: number) {
  const zone = { timeZone: "America/Sao_Paulo" } as const;
  const [year, month] = new Intl.DateTimeFormat("en-CA", { ...zone, year: "numeric", month: "2-digit" }).format(new Date(now)).split("-").map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 - (count - 1 - index), 15));
    return { key: date.toISOString().slice(0, 7), label: new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "short" }).format(date).replace(".", "") };
  });
}

/** "2026-11" of an ISO timestamp, in Brazil time. */
export const monthOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" }).format(new Date(iso)).slice(0, 7);
