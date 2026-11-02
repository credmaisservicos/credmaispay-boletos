import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { selectByIds } from "@/lib/queries/batch";
import { todayInBrazil } from "@/lib/ui/labels";

/** Minimum installments paid on or before the due date for a customer to count as a good payer. */
export const ON_TIME_MIN = 3;

export type OperatorCustomer = { cpf: string; name: string; phone: string; city: string; birthDate: string | null; stores: Set<string>; purchases: number; paidOff: number; onTime: number; open: number; overdue: number };

export const CUSTOMER_FILTERS: Record<string, string> = { ativos: "Com saldo em aberto", atraso: "Em atraso", aniversariantes: "Aniversariantes do mês", bons: "Bons pagadores" };

const brazilDay = (value: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(value));

export const isGoodPayer = (row: OperatorCustomer) => row.overdue === 0 && (row.paidOff >= 1 || row.onTime >= ON_TIME_MIN);

/** All customers visible to the operator (RLS), one per CPF, with balances and payment history. `raw` is an already sanitized search. */
export async function loadOperatorCustomers(client: SupabaseClient, raw: string) {
  const today = todayInBrazil();
  const digits = raw.replace(/\D/g, "");
  let query = client.from("customers").select("id, store_id, full_name, cpf, phone, city, state, birth_date, created_at").order("full_name").limit(3000);
  if (raw.length >= 2) query = query.or(digits.length >= 3 ? `full_name.ilike.%${raw}%,cpf.like.%${digits}%,phone.like.%${digits}%` : `full_name.ilike.%${raw}%`);
  const { data: customers, error } = await query;
  const { data: apps } = await selectByIds<{ id: string; customer_id: string; status: string }>(client, "applications", "id, customer_id, status", (customers ?? []).map((row) => row.id), "customer_id");
  const { data: sales } = await selectByIds<{ id: string; application_id: string; status: string }>(client, "sales", "id, application_id, status", apps.filter((row) => row.status === "sale_completed").map((row) => row.id), "application_id");
  const { data: installments } = await selectByIds<{ sale_id: string; amount_cents: number; due_on: string; status: string; paid_at: string | null }>(client, "installments", "sale_id, amount_cents, due_on, status, paid_at", sales.filter((row) => row.status === "active" || row.status === "paid").map((row) => row.id), "sale_id");
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (customers ?? []).map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const cpfOfCustomer = new Map((customers ?? []).map((row) => [row.id, row.cpf]));
  const cpfOfApp = new Map(apps.map((row) => [row.id, cpfOfCustomer.get(row.customer_id)]));
  const cpfOfSale = new Map(sales.map((row) => [row.id, cpfOfApp.get(row.application_id)]));
  const byCpf = new Map<string, OperatorCustomer>();
  for (const customer of customers ?? []) {
    const row = byCpf.get(customer.cpf) ?? { cpf: customer.cpf, name: customer.full_name, phone: customer.phone, city: [customer.city, customer.state].filter(Boolean).join("/"), birthDate: null, stores: new Set<string>(), purchases: 0, paidOff: 0, onTime: 0, open: 0, overdue: 0 };
    row.stores.add(customer.store_id);
    row.birthDate ??= customer.birth_date ?? null;
    byCpf.set(customer.cpf, row);
  }
  for (const sale of sales) {
    const row = byCpf.get(cpfOfSale.get(sale.id) ?? "");
    if (row && sale.status === "active") row.purchases += 1;
    if (row && sale.status === "paid") row.paidOff += 1;
  }
  for (const item of installments) {
    const row = byCpf.get(cpfOfSale.get(item.sale_id) ?? "");
    if (!row || item.status === "cancelled") continue;
    if (item.status === "paid") { if (item.paid_at && brazilDay(item.paid_at) <= item.due_on) row.onTime += 1; continue; }
    row.open += Number(item.amount_cents);
    if (item.due_on < today) row.overdue += Number(item.amount_cents);
  }
  return { rows: [...byCpf.values()], storeName, error };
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

/** Applies one of CUSTOMER_FILTERS; birthdays are sorted by day of the month. */
export function filterOperatorCustomers(rows: OperatorCustomer[], filter: string | undefined) {
  if (filter === "atraso") return rows.filter((row) => row.overdue > 0);
  if (filter === "ativos") return rows.filter((row) => row.open > 0);
  if (filter === "bons") return rows.filter(isGoodPayer);
  if (filter === "aniversariantes") {
    const month = todayInBrazil().slice(5, 7);
    return rows.filter((row) => row.birthDate?.slice(5, 7) === month).sort((a, b) => a.birthDate!.slice(8, 10).localeCompare(b.birthDate!.slice(8, 10)));
  }
  return rows;
}
