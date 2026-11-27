import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { searchTerm } from "@/lib/security/document-ref.mjs";
import { storeFilterDay, storeListPage } from "@/lib/store/list-filters";

export type SaleFilters = { loja?: string; filtro?: string; de?: string; ate?: string; q?: string; ref?: string; pagina?: string };
export type SaleRow = {
  id: string; store_id: string; application_id: string; status: string; sale_amount_cents: number; entry_cents: number;
  installment_count: number; total_installments_cents: number; entry_status: string; created_at: string;
  customerName: string; protocol: string; storeName: string; paidCount: number; overdueCount: number; openCents: number;
};
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const SALES_PAGE_SIZE = 50;
const EXPORT_BATCH = 500;

function salesFilterArgs(filters: SaleFilters, today: string) {
  const query = searchTerm(filters).term.replace(/[%_,()]/g, " ").trim();
  return {
    p_today: today,
    p_store_id: typeof filters.loja === "string" && UUID.test(filters.loja) ? filters.loja : null,
    p_status: filters.filtro === "active" || filters.filtro === "cancelled" ? filters.filtro : null,
    p_from: typeof filters.de === "string" ? storeFilterDay(filters.de) || null : null,
    p_until: typeof filters.ate === "string" ? storeFilterDay(filters.ate) || null : null,
    p_query: query.length >= 2 ? query : null,
  };
}

export async function loadSales(client: SupabaseClient, filters: SaleFilters, today: string) {
  const page = storeListPage(typeof filters.pagina === "string" ? filters.pagina : undefined);
  const { data, error } = await client.rpc("operator_sales_page", { ...salesFilterArgs(filters, today), p_page: page });
  const result = data as { rows: SaleRow[]; total: number } | null;
  if (error || !Array.isArray(result?.rows) || !Number.isSafeInteger(result.total)) {
    return { rows: [], total: 0, page, error: error ?? new Error("Invalid sales page") };
  }
  return { rows: result.rows, total: result.total, page, error: null };
}

/** Assemble all batches before auditing and releasing the CSV, allowing a failed batch to fail the download. */
export async function loadSalesExport(client: SupabaseClient, filters: SaleFilters, today: string) {
  const args = { ...salesFilterArgs(filters, today), p_export: true };
  const rows: SaleRow[] = [];
  let after: Pick<SaleRow, "id" | "created_at"> | undefined;
  for (;;) {
    const { data, error } = await client.rpc("operator_sales_page", {
      ...args, p_after_id: after?.id ?? null, p_after_created_at: after?.created_at ?? null,
    });
    const batch = (data as { rows?: SaleRow[] } | null)?.rows;
    if (error || !Array.isArray(batch) || batch.length > EXPORT_BATCH) {
      return { rows: [], error: error ?? new Error("Invalid sales batch") };
    }
    rows.push(...batch);
    if (batch.length < EXPORT_BATCH) return { rows, error: null };
    const last = batch[batch.length - 1];
    if (typeof last?.id !== "string" || typeof last.created_at !== "string" || last.id === after?.id) {
      return { rows: [], error: new Error("Invalid sales cursor") };
    }
    after = last;
  }
}
