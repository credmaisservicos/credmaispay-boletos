import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { searchTerm } from "@/lib/queries/applications";
import { searchTerm as sealedSearchTerm } from "@/lib/security/document-ref.mjs";
import { storeFilterDay } from "@/lib/store/list-filters";

export const PAYOUT_FILTERS = {
  status: [
    { key: "todos", label: "Todos", statuses: null },
    { key: "aprovacao", label: "Em aprovação", statuses: ["awaiting_approval"] },
    { key: "receber", label: "A receber", statuses: ["pending", "processing"] },
    { key: "revisao", label: "Em revisão", statuses: ["failed"] },
    { key: "concluidos", label: "Concluídos", statuses: ["completed"] },
    { key: "atrasadas", label: "Atrasadas", statuses: null },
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

export type PayoutFilterParams = { filtro?: string; origem?: string; de?: string; ate?: string; base?: string; q?: string; ref?: string };

const isoDay = (value: unknown) => typeof value === "string" ? storeFilterDay(value) || undefined : undefined;

/** Normalizes the payout filters from the URL (unknown values fall back to "all"). */
export function readPayoutFilters(params: PayoutFilterParams) {
  const status = PAYOUT_FILTERS.status.find((item) => item.key === params.filtro) ?? PAYOUT_FILTERS.status[0];
  const source = PAYOUT_FILTERS.source.find((item) => item.key === params.origem) ?? PAYOUT_FILTERS.source[0];
  const from = isoDay(params.de);
  const to = isoDay(params.ate);
  const { term, ref } = sealedSearchTerm(params);
  return { status, source, from, to, term, ref, basis: params.base === "credito" ? "credito" as const : "geracao" as const,
    valid: (!params.de || Boolean(from)) && (!params.ate || Boolean(to)) && (!from || !to || from <= to)
      && (params.ref === undefined || Boolean(ref)) };
}

export type PayoutRow = {
  id: string; store_id: string; sale_id: string; source: "installment" | "entry" | "agreement" | "advance"; installment_id: string | null;
  amount_cents: number; gross_cents: number; commission_cents: number; status: string; created_at: string; completed_at: string | null;
  expected_at?: string | null; is_late?: boolean;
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
export async function loadStorePayoutPage(client: SupabaseClient, filters: ReturnType<typeof readPayoutFilters>, page: number, query = filters.term, exportMode = false) {
  if (exportMode) return loadStorePayouts(client, filters, query);
  if (!filters.valid) return payoutPageResult(null, { code: "22023", message: "Confira o período e refaça a busca, se necessário." }, false, 50);
  const { data, error } = await client.rpc("store_payout_statement", { p_page: page, ...statementFilters(filters, query) });
  return payoutPageResult(data, error, false, 50);
}

function statementFilters(filters: ReturnType<typeof readPayoutFilters>, query: string, completedOnly = false) {
  const statuses: string[] | null = filters.status.statuses ? [...filters.status.statuses] : null;
  return {
    p_query: searchTerm(query)?.text ?? "", p_statuses: completedOnly ? statuses?.filter(status => status === "completed") ?? ["completed"] : statuses,
    p_source: filters.source.source, p_from: filters.from ?? null, p_to: filters.to ?? null,
    p_basis: filters.basis, p_late: filters.status.key === "atrasadas",
  };
}

/** Follow the immutable sort key. Verify the complete rows against the database before serving the export. */
export async function loadStorePayouts(client: SupabaseClient, filters: ReturnType<typeof readPayoutFilters>, query = filters.term, completedOnly = false) {
  const invalid = { code: "INVALID_RESPONSE", message: "Não foi possível confirmar todos os repasses da consulta." };
  const failed = (error: { code?: string; message: string }) => payoutPageResult(null, error, true, Infinity);
  if (!filters.valid) return failed({ code: "22023", message: "Confira o período e refaça a busca, se necessário." });
  const args = statementFilters(filters, query, completedOnly);
  const rows: PayoutRow[] = [];
  const seen = new Set<string>();
  const digest = createHash("sha256");
  let at: string | null = null;
  let cursor: PayoutRow | undefined;
  try {
    for (;;) {
      const { data, error }: { data: { at: string; rows: { row: PayoutRow; digest: string }[] } | null; error: { code?: string; message: string } | null } = await client.rpc("store_payout_statement_export", {
        ...args, p_at: at, p_before_at: cursor?.created_at ?? null, p_before_id: cursor?.id ?? null, p_manifest: false,
      });
      if (error) return failed(error);
      if (!data || typeof data.at !== "string" || !Number.isFinite(Date.parse(data.at)) || (at !== null && data.at !== at)
        || !Array.isArray(data.rows) || data.rows.length > 1000) return failed(invalid);
      at ??= data.at;
      for (const item of data.rows) {
        const row = item?.row as PayoutRow | undefined;
        if (!row || typeof row.id !== "string" || seen.has(row.id) || !Number.isFinite(Date.parse(row.created_at))
          || typeof item.digest !== "string" || !/^[0-9a-f]{64}$/.test(item.digest)) return failed(invalid);
        seen.add(row.id);
        digest.update(item.digest);
        rows.push(row);
      }
      if (data.rows.length < 1000) break;
      cursor = rows.at(-1);
    }
    const { data, error } = await client.rpc("store_payout_statement_export", {
      ...args, p_at: at, p_before_at: null, p_before_id: null, p_manifest: true,
    });
    if (error) return failed(error);
    if (data?.at !== at || data?.digest !== digest.digest("hex")) return failed(invalid);
    return payoutPageResult({ rows, count: data.count, amount_cents: data.amount_cents, page: 1, by_customer: [] }, null, true, Infinity);
  } catch {
    return failed(invalid);
  }
}
