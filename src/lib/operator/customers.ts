import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectByIds } from "@/lib/queries/batch";
import { todayInBrazil } from "@/lib/ui/labels";

/** Minimum installments paid on or before the due date for a customer to count as a good payer. */
export const ON_TIME_MIN = 3;

export type OperatorCustomer = { cpf: string; customerId?: string | null; name: string; phone: string; city: string; birthDate: string | null; stores: Set<string>; purchases: number; paidOff: number; onTime: number; open: number; overdue: number };

export const CUSTOMER_FILTERS: Record<string, string> = { ativos: "Com saldo em aberto", atraso: "Em atraso", aniversariantes: "Aniversariantes do mês", bons: "Bons pagadores" };

export const isGoodPayer = (row: OperatorCustomer) => row.overdue === 0 && (row.paidOff >= 1 || row.onTime >= ON_TIME_MIN);

type CustomerRow = { cpf: string; customer_id?: string | null; name: string; phone: string; city: string | null; birth_date: string | null; store_ids: string[]; purchases: number; paid_off: number; on_time: number; open_cents: number; overdue_cents: number };

/**
 * One page of customers (one per CPF) with balances and payment history, searched, filtered and paged in the
 * database (operator_customer_list), so the list is complete however many customers there are.
 * `raw` is an already sanitized search.
 */
export async function loadOperatorCustomers(client: SupabaseClient, raw: string, filter: string, limit: number, offset: number, storeId: string | null = null) {
  const { data, error } = await client.rpc("operator_customer_list", { p_search: raw.length >= 2 ? raw : null, p_filter: filter || null, p_limit: limit, p_offset: offset, ...(storeId ? { p_store_id: storeId } : {}) });
  const result = (data ?? { total: 0, rows: [] }) as { total: number; rows: CustomerRow[] };
  const rows: OperatorCustomer[] = result.rows.map((row) => ({
    cpf: row.cpf, customerId: row.customer_id, name: row.name, phone: row.phone, city: row.city ?? "", birthDate: row.birth_date, stores: new Set(row.store_ids),
    purchases: Number(row.purchases), paidOff: Number(row.paid_off), onTime: Number(row.on_time), open: Number(row.open_cents), overdue: Number(row.overdue_cents),
  }));
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...new Set(result.rows.flatMap((row) => row.store_ids))]);
  return { rows, total: Number(result.total), storeName: new Map(stores.map((row) => [row.id, row.name])), error };
}

export type CpfLink = { id: string; cpf_a: string; cpf_b: string; reason: string; created_at: string; other: string; open: number; overdue: number };

/**
 * CPF identity links of one CPF (same person, another CPF) with the other CPF's open and overdue
 * balances, computed with the same rules as loadOperatorCustomers (operator session, RLS).
 */
export async function loadCpfLinks(client: SupabaseClient, cpf: string): Promise<CpfLink[]> {
  if (!/^\d{11}$/.test(cpf)) return [];
  const today = todayInBrazil();
  const { data: links } = await client.from("cpf_identity_links").select("id, cpf_a, cpf_b, reason, created_at").or(`cpf_a.eq.${cpf},cpf_b.eq.${cpf}`).order("created_at", { ascending: false }).limit(50);
  const rows = (links ?? []).map((link) => ({ ...link, other: link.cpf_a === cpf ? link.cpf_b : link.cpf_a, open: 0, overdue: 0 }) as CpfLink);
  if (!rows.length) return rows;
  const { data: customers } = await selectByIds<{ id: string; cpf: string }>(client, "customers", "id, cpf", rows.map((row) => row.other), "cpf");
  const { data: apps } = await selectByIds<{ id: string; customer_id: string; status: string }>(client, "applications", "id, customer_id, status", customers.map((row) => row.id), "customer_id");
  const { data: sales } = await selectByIds<{ id: string; application_id: string; status: string }>(client, "sales", "id, application_id, status", apps.filter((row) => row.status === "sale_completed").map((row) => row.id), "application_id");
  const { data: installments } = await selectByIds<{ sale_id: string; amount_cents: number; due_on: string; status: string }>(client, "installments", "sale_id, amount_cents, due_on, status", sales.filter((row) => row.status === "active" || row.status === "paid").map((row) => row.id), "sale_id");
  const cpfOfCustomer = new Map(customers.map((row) => [row.id, row.cpf]));
  const cpfOfApp = new Map(apps.map((row) => [row.id, cpfOfCustomer.get(row.customer_id)]));
  const cpfOfSale = new Map(sales.map((row) => [row.id, cpfOfApp.get(row.application_id)]));
  for (const item of installments) {
    if (item.status === "paid" || item.status === "cancelled") continue;
    for (const row of rows) if (row.other === cpfOfSale.get(item.sale_id)) {
      row.open += Number(item.amount_cents);
      if (item.due_on < today) row.overdue += Number(item.amount_cents);
    }
  }
  return rows;
}

