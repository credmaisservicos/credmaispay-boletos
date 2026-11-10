import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { searchTerm } from "@/lib/queries/applications";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { storeFilterDay } from "@/lib/store/list-filters";

export const PAYOUT_FILTERS = {
  status: [
    { key: "todos", label: "Todos", statuses: null },
    { key: "receber", label: "A receber", statuses: ["pending", "processing"] },
    { key: "revisao", label: "Em revisão", statuses: ["failed"] },
    { key: "concluidos", label: "Concluídos", statuses: ["completed"] },
  ],
  source: [
    { key: "todas", label: "Entrada e parcelas", source: null },
    { key: "entrada", label: "Só entradas", source: "entry" },
    { key: "parcela", label: "Só parcelas", source: "installment" },
    { key: "acordo", label: "Parcelas de acordo", source: "agreement" },
  ],
} as const;

export type PayoutFilterParams = { status?: string; origem?: string; de?: string; ate?: string };

const isoDay = (value: string | undefined) => storeFilterDay(value) || undefined;

/** Normalizes the payout filters from the URL (unknown values fall back to "all"). */
export function readPayoutFilters(params: PayoutFilterParams) {
  const status = PAYOUT_FILTERS.status.find((item) => item.key === params.status) ?? PAYOUT_FILTERS.status[0];
  const source = PAYOUT_FILTERS.source.find((item) => item.key === params.origem) ?? PAYOUT_FILTERS.source[0];
  return { status, source, from: isoDay(params.de), to: isoDay(params.ate) };
}

export type PayoutRow = { id: string; sale_id: string; source: "installment" | "entry" | "agreement"; installment_id: string | null; amount_cents: number; gross_cents: number; commission_cents: number; status: string; created_at: string; completed_at: string | null };

/**
 * Sales of the customers or protocols matching a search (name, CPF digits or protocol), so the payout
 * search runs over every payout and not only the loaded page. Session client: row-level security applies.
 */
export async function findPayoutSaleIds(client: SupabaseClient, storeId: string, raw: string) {
  const term = searchTerm(raw);
  if (!term) return { saleIds: null, error: null };
  const [customers, protocols] = await Promise.all([
    selectAllPages<{ id: string }>((from, to) => client.from("customers").select("id").eq("store_id", storeId)
      .or(term.digits.length >= 3 ? `full_name.ilike.*${term.text}*,cpf.like.*${term.digits}*` : `full_name.ilike.*${term.text}*`)
      .order("id").range(from, to), Infinity),
    selectAllPages<{ id: string }>((from, to) => client.from("applications").select("id").eq("store_id", storeId).eq("status", "sale_completed")
      .ilike("protocol", `%${term.text}%`).order("id").range(from, to), Infinity),
  ]);
  if (customers.error || protocols.error) return { saleIds: null, error: customers.error || protocols.error };
  const applicationIds = new Set(protocols.data.map(row => row.id));
  // Keep UUID filters short enough for PostgREST/proxy URL limits, and read all matching pages.
  for (let offset = 0; offset < customers.data.length; offset += 100) {
    const ids = customers.data.slice(offset, offset + 100).map(row => row.id);
    const applications = await selectAllPages<{ id: string }>((from, to) => client.from("applications").select("id")
      .eq("store_id", storeId).eq("status", "sale_completed").in("customer_id", ids).order("id").range(from, to), Infinity);
    if (applications.error) return { saleIds: null, error: applications.error };
    for (const row of applications.data) applicationIds.add(row.id);
  }
  const sales = await selectByIds<{ id: string }>(client, "sales", "id", [...applicationIds], "application_id", { store_id: storeId });
  return sales.error ? { saleIds: null, error: sales.error } : { saleIds: sales.data.map(row => row.id), error: null };
}

function payoutQuery(client: SupabaseClient, storeId: string, filters: ReturnType<typeof readPayoutFilters>, saleIds: string[] | null, count?: "exact") {
  let query = client.from("store_payouts")
    .select("id, sale_id, source, installment_id, amount_cents, gross_cents, commission_cents, status, created_at, completed_at", { count })
    .eq("store_id", storeId);
  if (filters.status.statuses) query = query.in("status", [...filters.status.statuses]);
  if (filters.source.source) query = query.eq("source", filters.source.source);
  // shortcut: very broad searches can exceed the proxy URL limit; surface the error until a search RPC replaces these UUID filters.
  if (saleIds) query = query.in("sale_id", saleIds);
  if (filters.from) query = query.gte("created_at", `${filters.from}T00:00:00-03:00`);
  if (filters.to) query = query.lte("created_at", `${filters.to}T23:59:59.999-03:00`);
  return query.order("created_at", { ascending: false }).order("id", { ascending: false });
}

/** One real database page; reload the last page if filtering or deletion made the requested page empty. */
export async function loadStorePayoutPage(client: SupabaseClient, storeId: string, filters: ReturnType<typeof readPayoutFilters>, requestedPage: number, saleIds: string[] | null = null) {
  const pageSize = 50;
  if (saleIds && !saleIds.length) return { rows: [] as PayoutRow[], count: 0, page: 1, error: null };
  const load = (page: number) => payoutQuery(client, storeId, filters, saleIds, "exact").range((page - 1) * pageSize, page * pageSize - 1);
  let page = requestedPage;
  let result = await load(page);
  if (page > 1 && (result.error?.code === "PGRST103" || (!result.error && page > Math.max(1, Math.ceil((result.count ?? 0) / pageSize))))) {
    page = result.error ? 1 : Math.max(1, Math.ceil((result.count ?? 0) / pageSize));
    result = await load(page);
  }
  return { rows: (result.data ?? []) as PayoutRow[], count: result.count ?? 0, page, error: result.error };
}

/** Store payouts with the filters applied in the database; pages of 1000 (max_rows) up to `limit`. */
export async function loadStorePayouts(client: SupabaseClient, storeId: string, filters: ReturnType<typeof readPayoutFilters>, limit: number, saleIds: string[] | null = null) {
  const rows: PayoutRow[] = [];
  if (saleIds && !saleIds.length) return { rows, error: null };
  for (let offset = 0; offset < limit; offset += 1000) {
    const { data, error } = await payoutQuery(client, storeId, filters, saleIds).range(offset, Math.min(offset + 1000, limit) - 1);
    if (error) return { rows, error };
    rows.push(...((data ?? []) as PayoutRow[]));
    if (!data || data.length < 1000) break;
  }
  return { rows, error: null };
}
