import { searchTerm } from "@/lib/security/document-ref.mjs";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectByIds } from "@/lib/queries/batch";

export type SaleFilters = { loja?: string; filtro?: string; de?: string; ate?: string; q?: string; ref?: string; pagina?: string };
export type SaleRow = {
  id: string; store_id: string; application_id: string; status: string; sale_amount_cents: number; entry_cents: number;
  installment_count: number; total_installments_cents: number; entry_status: string; created_at: string;
  customerName: string; protocol: string; storeName: string; paidCount: number; overdueCount: number; openCents: number;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const SALES_PAGE_SIZE = 50;

/** Sales of every store (operator RLS) with filters, enriched with customer, store and installment totals. */
export async function loadSales(client: SupabaseClient, filters: SaleFilters, today: string, limit = SALES_PAGE_SIZE) {
  const page = Math.max(1, Number(filters.pagina) || 1);
  let query = client.from("sales").select("id, store_id, application_id, status, sale_amount_cents, entry_cents, installment_count, total_installments_cents, entry_status, created_at", { count: "exact" })
    .order("created_at", { ascending: false });
  if (filters.loja && /^[0-9a-f-]{36}$/i.test(filters.loja)) query = query.eq("store_id", filters.loja);
  if (filters.filtro === "active" || filters.filtro === "cancelled") query = query.eq("status", filters.filtro);
  if (filters.de && DAY.test(filters.de)) query = query.gte("created_at", `${filters.de}T00:00:00-03:00`);
  if (filters.ate && DAY.test(filters.ate)) query = query.lte("created_at", `${filters.ate}T23:59:59-03:00`);
  // A sealed `ref` (CPF/CNPJ typed in the search) wins over the plain `q`.
  const q = searchTerm(filters).term.replace(/[%_,()]/g, " ").slice(0, 100);
  if (q.length >= 2) {
    const digits = q.replace(/\D/g, "");
    const [{ data: customers }, { data: apps }] = await Promise.all([
      client.from("customers").select("id").or(digits.length >= 3 ? `full_name.ilike.%${q}%,cpf.like.%${digits}%` : `full_name.ilike.%${q}%`).limit(200),
      client.from("applications").select("id").ilike("protocol", `%${q}%`).limit(50),
    ]);
    const { data: byCustomer } = await selectByIds<{ id: string }>(client, "applications", "id", (customers ?? []).map((row) => row.id), "customer_id");
    const ids = [...new Set([...(apps ?? []).map((row) => row.id), ...byCustomer.map((row) => row.id)])].slice(0, 300);
    query = query.in("application_id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"]);
  }
  const { data, error, count } = await query.range((page - 1) * limit, page * limit - 1);
  const sales = (data ?? []) as Omit<SaleRow, "customerName" | "protocol" | "storeName" | "paidCount" | "overdueCount" | "openCents">[];
  const [{ data: apps }, { data: stores }, { data: installments }] = await Promise.all([
    selectByIds<{ id: string; protocol: string; customer_id: string }>(client, "applications", "id, protocol, customer_id", sales.map((row) => row.application_id)),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", sales.map((row) => row.store_id)),
    selectByIds<{ sale_id: string; status: string; due_on: string; amount_cents: number }>(client, "installments", "sale_id, status, due_on, amount_cents", sales.map((row) => row.id), "sale_id"),
  ]);
  const { data: customers } = await selectByIds<{ id: string; full_name: string }>(client, "customers", "id, full_name", apps.map((row) => row.customer_id));
  const app = new Map(apps.map((row) => [row.id, row]));
  const customer = new Map(customers.map((row) => [row.id, row.full_name]));
  const store = new Map(stores.map((row) => [row.id, row.name]));
  const rows: SaleRow[] = sales.map((sale) => {
    const own = installments.filter((item) => item.sale_id === sale.id);
    const open = own.filter((item) => item.status !== "paid" && item.status !== "cancelled");
    const application = app.get(sale.application_id);
    return {
      ...sale,
      customerName: customer.get(application?.customer_id ?? "") ?? "Cliente",
      protocol: application?.protocol ?? "",
      storeName: store.get(sale.store_id) ?? "Loja",
      paidCount: own.filter((item) => item.status === "paid").length,
      overdueCount: open.filter((item) => item.due_on < today).length,
      openCents: open.reduce((sum, item) => sum + Number(item.amount_cents), 0),
    };
  });
  return { rows, error, total: count ?? rows.length, page };
}
