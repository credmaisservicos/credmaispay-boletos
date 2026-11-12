import { queryText } from "@/lib/ui/search-params.mjs";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { payoutPageResult, type PayoutRow } from "@/lib/queries/payouts";
import { storeFilterDay } from "@/lib/store/list-filters";

export const OPERATOR_PAYOUT_FILTERS = [
  { key: "falhas", label: "Falhas", status: "failed", statuses: ["failed"] },
  // Advances waiting for approval are pending too: the page header counts them.
  { key: "pendentes", label: "Pendentes", status: "pending", statuses: ["awaiting_approval", "pending"] },
  { key: "processando", label: "Em processamento", status: "processing", statuses: ["processing"] },
  { key: "concluidos", label: "Concluídos", status: "completed", statuses: ["completed"] },
  { key: "todos", label: "Todos", status: null, statuses: null },
] as const;

export type OperatorPayoutParams = { filtro?: string; loja?: string; de?: string; ate?: string; q?: string };

/** Payout filters from the URL. `fallback` is the status tab used when none is chosen. */
export function readOperatorPayoutFilters(params: OperatorPayoutParams, fallback: (typeof OPERATOR_PAYOUT_FILTERS)[number] = OPERATOR_PAYOUT_FILTERS[4]) {
  return {
    filter: OPERATOR_PAYOUT_FILTERS.find((item) => item.key === params.filtro) ?? fallback,
    store: params.loja && /^[0-9a-f-]{36}$/i.test(params.loja) ? params.loja : "",
    from: storeFilterDay(params.de),
    to: storeFilterDay(params.ate),
    q: queryText(params.q, 40),
  };
}

export type OperatorPayoutRow = PayoutRow & {
  attempts: number; last_error_code: string | null; provider_transfer_id: string | null; processing_started_at: string | null;
  store_name: string | null; payout_method: string | null;
};

export async function loadOperatorPayoutPage(client: SupabaseClient, filters: Omit<ReturnType<typeof readOperatorPayoutFilters>, "filter"> & { filter: { statuses: readonly string[] | null } }, page: number, exportMode = false) {
  const { data, error } = await client.rpc("operator_payout_page", {
    p_page: page, p_query: filters.q.length < 3 ? "" : filters.q.replace(/[%_,()]/g, ""),
    p_statuses: filters.filter.statuses ? [...filters.filter.statuses] : null, p_store_id: filters.store || null,
    p_from: filters.from || null, p_to: filters.to || null, p_export: exportMode,
  });
  return payoutPageResult<OperatorPayoutRow>(data, error, exportMode, exportMode ? 20000 : 100);
}
