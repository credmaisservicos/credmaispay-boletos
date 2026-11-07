import { queryText } from "@/lib/ui/search-params.mjs";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export const OPERATOR_PAYOUT_FILTERS = [
  { key: "falhas", label: "Falhas", status: "failed" },
  { key: "pendentes", label: "Pendentes", status: "pending" },
  { key: "processando", label: "Em processamento", status: "processing" },
  { key: "concluidos", label: "Concluídos", status: "completed" },
  { key: "todos", label: "Todos", status: null },
] as const;

export type OperatorPayoutParams = { filtro?: string; loja?: string; de?: string; ate?: string; q?: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Payout filters from the URL. `fallback` is the status tab used when none is chosen. */
export function readOperatorPayoutFilters(params: OperatorPayoutParams, fallback: (typeof OPERATOR_PAYOUT_FILTERS)[number] = OPERATOR_PAYOUT_FILTERS[4]) {
  return {
    filter: OPERATOR_PAYOUT_FILTERS.find((item) => item.key === params.filtro) ?? fallback,
    store: params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "",
    from: params.de && DAY.test(params.de) ? params.de : "",
    to: params.ate && DAY.test(params.ate) ? params.ate : "",
    q: queryText(params.q, 40),
  };
}

/** Sales whose protocol or customer name matches the search (at most 100), or null when there is no search. */
export async function payoutSearchSaleIds(client: SupabaseClient, q: string) {
  if (q.length < 3) return null;
  const like = `%${q.replace(/[%_,()]/g, "")}%`;
  const [{ data: byProtocol }, { data: byName }] = await Promise.all([
    client.from("applications").select("id").ilike("protocol", like).limit(50),
    client.from("customers").select("id").ilike("full_name", like).limit(50),
  ]);
  const { data: apps } = byName?.length ? await client.from("applications").select("id").in("customer_id", byName.map((row) => row.id)).limit(100) : { data: [] };
  const applicationIds = [...new Set([...(byProtocol ?? []), ...(apps ?? [])].map((row) => row.id))];
  if (!applicationIds.length) return [];
  const { data: sales } = await client.from("sales").select("id").in("application_id", applicationIds.slice(0, 100)).limit(100);
  return (sales ?? []).map((row) => row.id as string);
}

/** The same filters as PostgREST conditions, applied by each caller to its own store_payouts query. */
export function operatorPayoutConditions(filters: ReturnType<typeof readOperatorPayoutFilters>, saleIds: string[] | null) {
  return {
    eq: [...(filters.filter.status ? [["status", filters.filter.status]] : []), ...(filters.store ? [["store_id", filters.store]] : [])] as [string, string][],
    // Dates are days in Brazil time.
    from: filters.from ? `${filters.from}T00:00:00-03:00` : null,
    to: filters.to ? `${filters.to}T23:59:59.999-03:00` : null,
    saleIds: saleIds ? (saleIds.length ? saleIds : ["00000000-0000-0000-0000-000000000000"]) : null,
  };
}
