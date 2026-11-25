import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { searchTerm } from "@/lib/queries/applications";
import { storeFilterDay } from "@/lib/store/list-filters";

export const PAYOUT_FILTERS = {
  status: [
    { key: "todos", label: "Todos", statuses: null },
    { key: "aprovacao", label: "Em aprovação", statuses: ["awaiting_approval"] },
    { key: "receber", label: "A receber", statuses: ["pending", "processing"] },
    { key: "revisao", label: "Em revisão", statuses: ["failed"] },
    { key: "concluidos", label: "Concluídos", statuses: ["completed"] },
    { key: "cancelados", label: "Cancelados", statuses: ["cancelled"] },
  ],
  source: [
    { key: "todas", label: "Todas as origens", source: null },
    { key: "antecipacao", label: "Antecipações da venda", source: "advance" },
    { key: "entrada", label: "Só entradas", source: "entry" },
    { key: "parcela", label: "Só parcelas", source: "installment" },
    { key: "acordo", label: "Parcelas de acordo", source: "agreement" },
  ],
} as const;

export type PayoutFilterParams = { filtro?: string; origem?: string; de?: string; ate?: string };

const isoDay = (value: string | undefined) => storeFilterDay(value) || undefined;

/** Normalizes the payout filters from the URL (unknown values fall back to "all"). */
export function readPayoutFilters(params: PayoutFilterParams) {
  const status = PAYOUT_FILTERS.status.find((item) => item.key === params.filtro) ?? PAYOUT_FILTERS.status[0];
  const source = PAYOUT_FILTERS.source.find((item) => item.key === params.origem) ?? PAYOUT_FILTERS.source[0];
  return { status, source, from: isoDay(params.de), to: isoDay(params.ate) };
}

export type PayoutRow = {
  id: string; store_id: string; sale_id: string; source: "installment" | "entry" | "agreement" | "advance"; installment_id: string | null;
  amount_cents: number; gross_cents: number; commission_cents: number; status: string; created_at: string; completed_at: string | null;
  application_id: string | null; customer_name: string | null; protocol: string | null; installment_number: number | null;
};
export type PayoutCustomerTotal = { customer_name: string; application_id: string | null; amount_cents: number; payout_count: number };
export type PayoutPage<Row = PayoutRow> = { rows: Row[]; count: number; page: number; amount_cents: number; by_customer: PayoutCustomerTotal[] };

/** A missing or incomplete RPC response must never become a successful empty list/partial CSV. */
export function payoutPageResult<Row = PayoutRow>(data: unknown, error: { code?: string; message: string } | null, exportMode: boolean, limit: number) {
  const empty: PayoutPage<Row> = { rows: [], count: 0, page: 1, amount_cents: 0, by_customer: [] };
  if (error) return { ...empty, error };
  const value = data as Partial<PayoutPage<Row>> | null;
  if (!value || !Array.isArray(value.rows) || !Number.isSafeInteger(value.count) || value.count! < 0
    || !Number.isSafeInteger(value.page) || value.page! < 1 || !Number.isSafeInteger(value.amount_cents)
    || !Array.isArray(value.by_customer) || value.rows.length > limit || value.rows.length > value.count!
    || (exportMode && value.rows.length !== value.count)) {
    return { ...empty, error: { code: "INVALID_RESPONSE", message: "Não foi possível confirmar todos os repasses da consulta." } };
  }
  return { ...value as PayoutPage<Row>, error: null };
}

/** Store identity and financial permission are derived again inside the RPC under the native session. */
export async function loadStorePayoutPage(client: SupabaseClient, filters: ReturnType<typeof readPayoutFilters>, page: number, query = "", exportMode = false) {
  const { data, error } = await client.rpc("store_payout_page", {
    p_page: page, p_query: searchTerm(query)?.text ?? "", p_statuses: filters.status.statuses ? [...filters.status.statuses] : null,
    p_source: filters.source.source, p_from: filters.from ?? null, p_to: filters.to ?? null, p_export: exportMode,
  });
  return payoutPageResult(data, error, exportMode, exportMode ? 10000 : 50);
}

export function loadStorePayouts(client: SupabaseClient, filters: ReturnType<typeof readPayoutFilters>, query = "") {
  return loadStorePayoutPage(client, filters, 1, query, true);
}
