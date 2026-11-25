import { cpfHref } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { selectByIds } from "@/lib/queries/batch";
import { operatorStoreHref } from "@/lib/operator/store-directory.mjs";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

const PAGE = 25;
type Customer = { id: string; full_name: string; cpf: string; phone: string | null; city: string | null; state: string | null; created_at: string; archived_at: string | null };

/** Customers registered by one store, with purchases and balances counted only for this store's sales. `search`: typed text or the opened sealed CPF/CNPJ (`ref`). */
export async function StoreCustomers({ client, storeId, search, page, voltar }: { client: SupabaseClient; storeId: string; search: { term: string; ref: string }; page: number; voltar?: string }) {
  const query = search.term;
  const digits = query.replace(/\D/g, "");
  const name = query.replace(/[%_\\,()]/g, "").trim();
  let request = client.from("customers").select("id, full_name, cpf, phone, city, state, created_at, archived_at", { count: "exact" }).eq("store_id", storeId);
  if (digits.length === 11) request = request.eq("cpf", digits);
  else if (name.length >= 2) request = request.ilike("full_name", `%${name}%`);
  const { data, count, error } = await request.order("full_name", { ascending: true }).range((page - 1) * PAGE, page * PAGE - 1);
  const customers = (data ?? []) as Customer[];

  const { data: apps } = await selectByIds<{ id: string; customer_id: string; status: string }>(client, "applications", "id, customer_id, status", customers.map((row) => row.id), "customer_id");
  const { data: sales } = await selectByIds<{ id: string; application_id: string; status: string }>(client, "sales", "id, application_id, status", apps.filter((row) => row.status === "sale_completed").map((row) => row.id), "application_id", { store_id: storeId });
  const live = sales.filter((row) => row.status === "active" || row.status === "paid");
  const { data: installments } = await selectByIds<{ sale_id: string; amount_cents: number; due_on: string; status: string }>(client, "installments", "sale_id, amount_cents, due_on, status", live.map((row) => row.id), "sale_id");

  const today = todayInBrazil();
  const customerOfApp = new Map(apps.map((row) => [row.id, row.customer_id]));
  const customerOfSale = new Map(live.map((row) => [row.id, customerOfApp.get(row.application_id)]));
  const totals = new Map<string, { purchases: number; open: number; overdue: number }>();
  const totalOf = (id: string) => totals.get(id) ?? totals.set(id, { purchases: 0, open: 0, overdue: 0 }).get(id)!;
  for (const sale of live) { const id = customerOfSale.get(sale.id); if (id) totalOf(id).purchases++; }
  for (const item of installments) {
    const id = customerOfSale.get(item.sale_id);
    if (!id || item.status === "paid" || item.status === "cancelled") continue;
    totalOf(id).open += Number(item.amount_cents);
    if (item.due_on < today) totalOf(id).overdue += Number(item.amount_cents);
  }

  return <section aria-label="Clientes da loja">
    <SearchForm to={`/operador/lojas/${storeId}`} className="search-form mb-3" role="search">
      <input type="hidden" name="aba" value="clientes" />
      {voltar !== undefined && <input type="hidden" name="voltar" value={voltar} />}
      <label className="sr-only" htmlFor="store-customer-search">Nome ou CPF</label>
      <input id="store-customer-search" name="q" type="search" defaultValue={query} maxLength={80} placeholder="Nome ou CPF" />
      <button type="submit" className="button-secondary">Buscar</button>
    </SearchForm>
    <p className="form-microcopy mb-2">{count ?? 0} cliente(s) cadastrados por esta loja. Compras e saldos contam só as vendas desta loja.</p>
    {error && <ErrorNote retry>Não foi possível carregar os clientes desta loja.</ErrorNote>}
    {!error && customers.length === 0 && <p className="empty-state">{query ? "Nenhum cliente encontrado com essa busca." : "Esta loja ainda não cadastrou clientes."}</p>}
    {customers.length > 0 && <div className="overflow-x-auto"><table className="data-table">
      <thead><tr><th>Cliente</th><th>Compras</th><th>Em aberto</th><th>Vencido</th><th>Cliente desde</th></tr></thead>
      <tbody>{customers.map((customer) => { const total = totals.get(customer.id); return <tr key={customer.id}>
        <td data-label="Cliente"><Link className="row-title" href={cpfHref(customer.cpf)}>{customer.full_name}</Link><small className="block text-muted">{[customer.phone, customer.city && `${customer.city}/${customer.state ?? ""}`, customer.archived_at && "arquivado na loja"].filter(Boolean).join(" · ")}</small></td>
        <td data-label="Compras">{total?.purchases ?? 0}</td>
        <td data-label="Em aberto">{formatCents(total?.open ?? 0)}</td>
        <td data-label="Vencido" className={total?.overdue ? "text-bad font-semibold" : undefined}>{formatCents(total?.overdue ?? 0)}</td>
        <td data-label="Cliente desde">{formatDay(customer.created_at.slice(0, 10))}</td>
      </tr>; })}</tbody>
    </table></div>}
    <ListPagination page={page} count={count ?? 0} pageSize={PAGE} href={(next) => operatorStoreHref(storeId, { aba: "clientes", ...(search.ref ? { ref: search.ref } : query ? { q: query } : {}), pagina: String(next), voltar })} label="Páginas de clientes da loja" />
  </section>;
}
