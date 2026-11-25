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
  { key: "autorizadas", label: "Aprovadas, aguardando envio", status: "pending", statuses: ["pending"] },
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

export type AdvanceQueueRow = {
  id: string; store_id: string; sale_id: string; amount_cents: number; gross_cents: number; commission_cents: number; created_at: string;
  store_name: string | null; payout_method: string | null; application_id: string | null;
};
export const ADVANCE_PAGE = 6;

export async function loadAdvanceDestinations(client: SupabaseClient, rows: Pick<AdvanceQueueRow, "store_id" | "payout_method">[]) {
  const stores = new Set(rows.filter((row) => row.payout_method).map((row) => row.store_id));
  return new Map(await Promise.all([...stores].map(async (store) => {
    const { data, error } = await client.rpc("store_payout_account", { p_store_id: store });
    const destination = !error && typeof data?.[0]?.payout_destination === "string" ? data[0].payout_destination.trim() : "";
    return [store, destination ? `••••${destination.length > 4 ? destination.slice(-4) : ""}` : null] as const;
  })));
}

/** One page of the advances waiting for approval, with the real totals. An incomplete answer is an error, never an empty queue. */
export async function loadAdvanceQueue(client: SupabaseClient, page: number) {
  const empty = { rows: [] as AdvanceQueueRow[], count: 0, page: 1, amount_cents: 0, gross_cents: 0, commission_cents: 0, oldest_at: null as string | null };
  const { data, error } = await client.rpc("operator_advance_queue", { p_page: page, p_size: ADVANCE_PAGE });
  const value = data as Partial<typeof empty> | null;
  const whole = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0;
  if (error || !value || !Array.isArray(value.rows) || !whole(value.count) || !whole(value.page) || value.page! < 1 || !whole(value.amount_cents) || !whole(value.gross_cents)
    || !whole(value.commission_cents) || value.rows.length > ADVANCE_PAGE || value.rows.length > value.count!) return { ...empty, error: error ?? { message: "Resposta incompleta da fila de antecipações." } };
  return { ...(value as typeof empty), error: null };
}
