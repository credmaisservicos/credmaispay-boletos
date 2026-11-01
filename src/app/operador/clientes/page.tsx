import Link from "next/link";
import { Search, UserRound } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, todayInBrazil } from "@/lib/ui/labels";

const PAGE = 50;

/** All customers of every store, one line per CPF, with open and overdue balances. */
export default async function OperatorCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const today = todayInBrazil();
  const raw = (params.q ?? "").trim().replace(/[%_,()]/g, " ").slice(0, 100);
  const digits = raw.replace(/\D/g, "");
  let query = client.from("customers").select("id, store_id, full_name, cpf, phone, city, state, created_at").order("full_name").limit(3000);
  if (raw.length >= 2) query = query.or(digits.length >= 3 ? `full_name.ilike.%${raw}%,cpf.like.%${digits}%,phone.like.%${digits}%` : `full_name.ilike.%${raw}%`);
  const { data: customers, error } = await query;
  const { data: apps } = await selectByIds<{ id: string; customer_id: string; status: string }>(client, "applications", "id, customer_id, status", (customers ?? []).map((row) => row.id), "customer_id");
  const { data: sales } = await selectByIds<{ id: string; application_id: string; status: string }>(client, "sales", "id, application_id, status", apps.filter((row) => row.status === "sale_completed").map((row) => row.id), "application_id");
  const { data: installments } = await selectByIds<{ sale_id: string; amount_cents: number; due_on: string; status: string }>(client, "installments", "sale_id, amount_cents, due_on, status", sales.filter((row) => row.status === "active").map((row) => row.id), "sale_id");
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (customers ?? []).map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const cpfOfCustomer = new Map((customers ?? []).map((row) => [row.id, row.cpf]));
  const cpfOfApp = new Map(apps.map((row) => [row.id, cpfOfCustomer.get(row.customer_id)]));
  const cpfOfSale = new Map(sales.map((row) => [row.id, cpfOfApp.get(row.application_id)]));
  type Row = { cpf: string; name: string; phone: string; city: string; stores: Set<string>; purchases: number; open: number; overdue: number };
  const byCpf = new Map<string, Row>();
  for (const customer of customers ?? []) {
    const row = byCpf.get(customer.cpf) ?? { cpf: customer.cpf, name: customer.full_name, phone: customer.phone, city: [customer.city, customer.state].filter(Boolean).join("/"), stores: new Set<string>(), purchases: 0, open: 0, overdue: 0 };
    row.stores.add(customer.store_id);
    byCpf.set(customer.cpf, row);
  }
  for (const sale of sales) { const row = byCpf.get(cpfOfSale.get(sale.id) ?? ""); if (row && sale.status === "active") row.purchases += 1; }
  for (const item of installments) {
    if (item.status === "paid" || item.status === "cancelled") continue;
    const row = byCpf.get(cpfOfSale.get(item.sale_id) ?? "");
    if (!row) continue;
    row.open += Number(item.amount_cents);
    if (item.due_on < today) row.overdue += Number(item.amount_cents);
  }
  const all = [...byCpf.values()].filter((row) => params.filtro === "atraso" ? row.overdue > 0 : params.filtro === "ativos" ? row.open > 0 : true);
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.pagina) || 1));
  const rows = all.slice((page - 1) * PAGE, page * PAGE);
  const link = (extra: Record<string, string>) => { const search = new URLSearchParams(); if (raw) search.set("q", raw); if (params.filtro) search.set("filtro", params.filtro); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const text = search.toString(); return text ? `/operador/clientes?${text}` : "/operador/clientes"; };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Clientes</h1><p>Todos os clientes da rede, um por CPF, com compras, saldo em aberto e atraso.</p></div></div>
    <section className="panel">
      <form method="get" className="search-form pt-4" role="search">
        <label className="screen-reader-only" htmlFor="customers-q">Nome, CPF ou telefone</label>
        <input id="customers-q" name="q" type="search" defaultValue={raw} placeholder="Nome, CPF ou telefone" />
        {params.filtro && <input type="hidden" name="filtro" value={params.filtro} />}
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      </form>
      <nav className="chip-row" aria-label="Filtros">
        <Link className="filter-chip" href={link({ filtro: "", pagina: "" })} aria-current={!params.filtro ? "true" : undefined}>Todos</Link>
        <Link className="filter-chip" href={link({ filtro: "ativos", pagina: "" })} aria-current={params.filtro === "ativos" ? "true" : undefined}>Com saldo em aberto</Link>
        <Link className="filter-chip" href={link({ filtro: "atraso", pagina: "" })} aria-current={params.filtro === "atraso" ? "true" : undefined}>Em atraso</Link>
      </nav>
      {error && <ErrorNote>Não foi possível carregar os clientes.</ErrorNote>}
      {!error && rows.length === 0 && <p className="empty-state">Nenhum cliente neste filtro.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[820px]">
        <thead><tr><th>Cliente</th><th>Lojas</th><th>Compras ativas</th><th>Em aberto</th><th>Vencido</th><th><span className="screen-reader-only">Ficha</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.cpf} className={row.overdue ? "is-priority" : ""}>
          <td><Link className="row-title" href={`/operador/cpf/${row.cpf}`}><UserRound size={12} className="mr-1 inline" />{row.name}</Link><small>CPF {formatCpf(row.cpf)} · {row.phone}{row.city ? ` · ${row.city}` : ""}</small></td>
          <td>{[...row.stores].map((id) => storeName.get(id) ?? "Loja").join(", ")}</td>
          <td>{row.purchases}</td>
          <td>{formatCents(row.open)}</td>
          <td className={row.overdue ? "font-bold text-[var(--bad)]" : ""}>{formatCents(row.overdue)}</td>
          <td className="text-right"><Link className="table-link" href={`/operador/cpf/${row.cpf}`}>Abrir ficha</Link></td>
        </tr>)}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={link({ pagina: String(page - 1) })}>Anterior</Link> : <span />}<span>Página {page} de {pages} · {all.length} cliente(s)</span>{page < pages ? <Link className="button-secondary" href={link({ pagina: String(page + 1) })}>Próxima</Link> : <span />}</nav>}
    </section>
  </div>;
}
