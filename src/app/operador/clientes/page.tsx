import Link from "next/link";
import { Download, Search, UserRound } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { CUSTOMER_FILTERS, ON_TIME_MIN, filterOperatorCustomers, isGoodPayer, loadOperatorCustomers } from "@/lib/operator/customers";
import { formatCents, formatCpf } from "@/lib/ui/labels";

const PAGE = 50;

/** All customers of every store, one line per CPF, with open and overdue balances. */
export default async function OperatorCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canExport = operatorCan(membership.operator_role ?? "admin", "admin");
  const params = await searchParams;
  const raw = (params.q ?? "").trim().replace(/[%_,()]/g, " ").slice(0, 100);
  const filter = params.filtro && params.filtro in CUSTOMER_FILTERS ? params.filtro : "";
  const { rows: customers, storeName, error } = await loadOperatorCustomers(client, raw);
  const all = filterOperatorCustomers(customers, filter);
  const pages = Math.max(1, Math.ceil(all.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.pagina) || 1));
  const rows = all.slice((page - 1) * PAGE, page * PAGE);
  const link = (extra: Record<string, string>, base = "/operador/clientes") => { const search = new URLSearchParams(); if (raw) search.set("q", raw); if (filter) search.set("filtro", filter); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const text = search.toString(); return text ? `${base}?${text}` : base; };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Clientes</h1><p>Todos os clientes da rede, um por CPF, com compras, saldo em aberto e atraso.</p></div>
      {canExport && <a className="button-secondary" href={link({ pagina: "" }, "/operador/clientes/csv")}><Download size={14} /> Exportar CSV</a>}</div>
    <section className="panel">
      <form method="get" className="search-form pt-4" role="search">
        <label className="screen-reader-only" htmlFor="customers-q">Nome, CPF ou telefone</label>
        <input id="customers-q" name="q" type="search" defaultValue={raw} placeholder="Nome, CPF ou telefone" />
        {filter && <input type="hidden" name="filtro" value={filter} />}
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      </form>
      <nav className="chip-row" aria-label="Filtros">
        <Link className="filter-chip" href={link({ filtro: "", pagina: "" })} aria-current={!filter ? "true" : undefined}>Todos</Link>
        {Object.entries(CUSTOMER_FILTERS).map(([key, label]) => <Link key={key} className="filter-chip" href={link({ filtro: key, pagina: "" })} aria-current={filter === key ? "true" : undefined}>{label}</Link>)}
      </nav>
      {filter === "bons" && <p className="page-footnote px-4">Sem parcela vencida e com ao menos uma compra quitada ou {ON_TIME_MIN} parcelas pagas até o vencimento.</p>}
      {error && <ErrorNote>Não foi possível carregar os clientes.</ErrorNote>}
      {!error && rows.length === 0 && <p className="empty-state">Nenhum cliente neste filtro.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[820px]">
        <thead><tr><th>Cliente</th><th>Lojas</th><th>Compras ativas</th><th>Em aberto</th><th>Vencido</th><th><span className="screen-reader-only">Ficha</span></th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.cpf} className={row.overdue ? "is-priority" : ""}>
          <td><Link className="row-title" href={`/operador/cpf/${row.cpf}`}><UserRound size={12} className="mr-1 inline" />{row.name}</Link><small>CPF {formatCpf(row.cpf)} · {row.phone}{row.city ? ` · ${row.city}` : ""}{filter === "aniversariantes" && row.birthDate ? ` · aniversário ${row.birthDate.slice(8, 10)}/${row.birthDate.slice(5, 7)}` : ""}{isGoodPayer(row) ? ` · bom pagador (${row.paidOff} quitada(s), ${row.onTime} em dia)` : ""}</small></td>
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
