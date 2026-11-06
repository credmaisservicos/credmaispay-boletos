import Link from "next/link";
import { Download, Search } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { loadSales, SALES_PAGE_SIZE, type SaleFilters } from "@/lib/queries/sales";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

/** Every sale, all stores: filters by store, status, period and customer/protocol, plus CSV export. */
export default async function OperatorSalesPage({ searchParams }: { searchParams: Promise<SaleFilters> }) {
  const { client } = await requireOperator();
  const filters = await searchParams;
  const today = todayInBrazil();
  const [{ rows, error, total, page }, { data: stores }] = await Promise.all([
    loadSales(client, filters, today),
    client.from("stores").select("id, name").order("name").limit(500),
  ]);
  const params = new URLSearchParams(Object.entries(filters).filter(([key, value]) => key !== "pagina" && typeof value === "string" && value) as [string, string][]);
  const pageHref = (target: number) => { const next = new URLSearchParams(params); next.set("pagina", String(target)); return `/operador/vendas?${next}`; };
  const pages = Math.max(1, Math.ceil(total / SALES_PAGE_SIZE));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Vendas</h1><p>Todas as vendas concluídas no crediário, de todas as lojas.</p></div>
      <a className="button-secondary" href={`/operador/vendas/exportar?${params}`}><Download size={14} /> Exportar CSV</a></div>
    <section className="panel">
      <form method="get" className="search-form pt-4" role="search">
        <label className="screen-reader-only" htmlFor="sales-q">Cliente, CPF ou protocolo</label>
        <input id="sales-q" name="q" type="search" defaultValue={filters.q ?? ""} placeholder="Cliente, CPF ou protocolo" />
        <label className="screen-reader-only" htmlFor="sales-store">Loja</label>
        <select id="sales-store" name="loja" defaultValue={filters.loja ?? ""}><option value="">Todas as lojas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="sales-status">Situação</label>
        <select id="sales-status" name="status" defaultValue={filters.status ?? ""}><option value="">Ativas e canceladas</option><option value="active">Ativas</option><option value="cancelled">Canceladas</option></select>
        <label className="date-field"><span>De</span><input id="sales-from" name="de" type="date" defaultValue={filters.de ?? ""} /></label>
        <label className="date-field"><span>Até</span><input id="sales-to" name="ate" type="date" defaultValue={filters.ate ?? ""} /></label>
        <button className="button-secondary" type="submit"><Search size={14} /> Filtrar</button>
        {params.toString() && <Link className="table-link action-control" href="/operador/vendas">Limpar</Link>}
      </form>
      <div className="panel-header !pt-0"><div><p>{total} venda(s) · página {page} de {pages}</p></div></div>
      {error && <ErrorNote retry>Não foi possível carregar as vendas.</ErrorNote>}
      {!error && rows.length === 0 && <p className="empty-state">{params.toString() ? <>Nenhuma venda com estes filtros. <Link className="table-link action-control" href="/operador/vendas">Limpar filtros</Link></> : "Nenhuma venda concluída ainda."}</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[980px]">
        <thead><tr><th>Cliente / protocolo</th><th>Loja</th><th>Venda</th><th>Parcelas</th><th>Em aberto</th><th>Situação</th><th>Data</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id} className={row.overdueCount ? "is-priority" : ""}>
          <td><Link className="row-title" href={`/operador/solicitacoes/${row.application_id}`}>{row.customerName}</Link><small>{row.protocol}</small>
            <small className="md:!hidden">{row.storeName} · <strong>{formatCents(Number(row.sale_amount_cents))}</strong> · {row.paidCount}/{row.installment_count} pagas · {row.status === "cancelled" ? "Cancelada" : row.overdueCount ? "Em atraso" : "Em dia"}</small>
            <Link className="button-secondary !min-h-8 !px-3 !mt-1.5 md:!hidden" href={`/operador/solicitacoes/${row.application_id}`}>Abrir venda</Link></td>
          <td>{row.storeName}</td>
          <td className="font-bold">{formatCents(Number(row.sale_amount_cents))}<small>entrada {formatCents(Number(row.entry_cents))}{Number(row.entry_cents) > 0 ? ` · ${row.entry_status === "paid" ? "paga" : "pendente"}` : ""}</small></td>
          <td>{row.paidCount}/{row.installment_count} pagas<small>total {formatCents(Number(row.total_installments_cents))}</small></td>
          <td>{formatCents(row.openCents)}{row.overdueCount > 0 && <small className="!font-bold !text-[var(--bad)]">{row.overdueCount} vencida(s)</small>}</td>
          <td><span className={`status-pill ${row.status === "cancelled" ? "status-declined" : row.overdueCount ? "status-pending" : "status-approved"}`}>{row.status === "cancelled" ? "Cancelada" : row.overdueCount ? "Em atraso" : "Em dia"}</span></td>
          <td>{formatDateTime(row.created_at)}</td>
        </tr>)}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={pageHref(page - 1)}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={pageHref(page + 1)}>Próxima</Link> : <span />}</nav>}
    </section>
  </div>;
}
