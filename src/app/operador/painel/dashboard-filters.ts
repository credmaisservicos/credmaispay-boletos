import { daysSince } from "@/lib/ui/dates";

export type StoreRow = {
  store_id: string;
  store_name: string;
  store_active: boolean;
  applications: number;
  approved: number;
  rejected: number;
  cancelled: number;
  avg_review_minutes: number | null;
  sales: number;
  sold_cents: number;
  received_cents: number;
  credmais_share_cents: number;
  open_cents: number;
  overdue_cents: number;
  payout_pending_cents: number;
  payout_completed_cents: number;
};

export const PERIODS = [
  { key: "30", label: "30 dias", days: 30 },
  { key: "90", label: "90 dias", days: 90 },
  { key: "365", label: "12 meses", days: 365 },
] as const;

export function dashboardPeriod(periodo: string | null | undefined, desde: string | null | undefined, today: string) {
  const customStart = (!periodo || periodo === "custom") && typeof desde === "string" ? desde : "";
  const customDays = daysSince(customStart, today);
  const preset = PERIODS.find((item) => item.key === periodo) ?? PERIODS[0];
  return { customStart, customDays, preset, days: customDays ? customDays + 1 : preset.days };
}

export function dashboardStores(data: unknown, params: { q?: string; ordem?: string; direcao?: string }) {
  const rows = ((data ?? []) as StoreRow[]).map(
    (row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          typeof value === "string" && /_cents$|^(applications|approved|rejected|cancelled|sales)$/.test(key) ? Number(value) : value,
        ]),
      ) as StoreRow,
  );
  const normalized = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const sorts: Record<string, (row: StoreRow) => number> = {
    vendido: (row) => row.sold_cents,
    recebido: (row) => row.received_cents,
    aberto: (row) => row.open_cents,
    vencido: (row) => row.overdue_cents,
    aprovacao: (row) => (row.approved + row.rejected ? row.approved / (row.approved + row.rejected) : -1),
  };
  const order = typeof params.ordem === "string" && Object.hasOwn(sorts, params.ordem) ? params.ordem : "";
  const direction = params.direcao === "asc" ? "asc" : "desc";
  const needle = normalized(search);
  const matched = rows.filter((row) => normalized(row.store_name).includes(needle));
  const filtered = order ? [...matched].sort((a, b) => (direction === "asc" ? 1 : -1) * (sorts[order](a) - sorts[order](b))) : matched;
  return { rows, filtered, search, order, direction };
}
