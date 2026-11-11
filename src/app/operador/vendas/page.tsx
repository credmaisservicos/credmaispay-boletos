import Link from "next/link";
import { Download, Search } from "lucide-react";
import { DonutChart, LineChart } from "@/components/charts";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { loadSales, SALES_PAGE_SIZE, type SaleFilters } from "@/lib/queries/sales";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

/** Every sale, all stores: filters by store, status, period and customer/protocol, plus CSV export. */
export default async function OperatorSalesPage({ searchParams }: { searchParams: Promise<SaleFilters> }) {
  const { client } = await requireOperator();
  const filters = await searchParams;
  const today = todayInBrazil();
  const storeFilter = filters.loja && /^[0-9a-f-]{36}$/i.test(filters.loja) ? filters.loja : null;
  const [{ rows, error, total, page }, { data: stores }, { data: monthly }, { count: activeCount }, { count: cancelledCount }] = await Promise.all([
    loadSales(client, filters, today),
    client.from("stores").select("id, name").order("name").limit(500),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: storeFilter }),
    client.from("sales").select("id", { count: "exact", head: true }).eq("status", "active"),
    client.from("sales").select("id", { count: "exact", head: true }).eq("status", "cancelled"),
  ]);
  const months = ((monthly ?? []) as { month: string; sold_cents: number }[]).map((row) => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`)).replace(".", ""), value: Number(row.sold_cents), display: formatCents(Number(row.sold_cents)) }));
  const params = new URLSearchParams(Object.entries(filters).filter(([key, value]) => key !== "pagina" && typeof value === "string" && value) as [string, string][]);
  const pageHref = (target: number) => { const next = new URLSearchParams(params); next.set("pagina", String(target)); return `/operador/vendas?${next}`; };
  const pages = Math.max(1, Math.ceil(total / SALES_PAGE_SIZE));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Vendas</h1><p>Todas as vendas concluídas no crediário, de todas as lojas.</p></div>
      <a className="button-secondary" href={`/operador/vendas/exportar?${params}`}><Download size={14} /> Exportar CSV</a></div>
    <div className="closing-band">
      <section className="panel"><LineChart title="Vendido por mês" caption={storeFilter ? (stores ?? []).find((store) => store.id === storeFilter)?.name : "Todas as lojas · últimos 12 meses"} legend="Vendido" points={months} /></section>
      <section className="panel"><DonutChart title="Vendas por situação" center={String((activeCount ?? 0) + (cancelledCount ?? 0))} centerLabel="vendas" slices={[
        { label: "Ativas", value: activeCount ?? 0, display: String(activeCount ?? 0), color: "var(--chart-2)" },
        { label: "Canceladas", value: cancelledCount ?? 0, display: String(cancelledCount ?? 0), color: "var(--chart-4)" },
      ]} /></section>
    </div>
    <section className="panel">
      <form method="get" className="search-form pt-4" role="search">
        <label className="screen-reader-only" htmlFor="sales-q">Cliente, CPF ou protocolo</label>
        <input id="sales-q" name="q" type="search" defaultValue={filters.q ?? ""} placeholder="Cliente, CPF ou protocolo" />
        <label className="screen-reader-only" htmlFor="sales-store">Loja</label>
        <select id="sales-store" name="loja" defaultValue={filters.loja ?? ""}><option value="">Todas as lojas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="sales-status">Situação</label>
        <select id="sales-status" name="filtro" defaultValue={filters.filtro ?? ""}><option value="">Ativas e canceladas</option><option value="active">Ativas</option><option value="cancelled">Canceladas</option></select>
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
          <td>{row.paidCount}/{row.installment_count} pagas<span className="sale-progress" role="img" aria-label={`${row.paidCount} de ${row.installment_count} parcelas pagas`}><i style={{ width: `${row.installment_count ? row.paidCount / row.installment_count * 100 : 0}%` }} /></span><small>total {formatCents(Number(row.total_installments_cents))} · <Link className="table-link" href={`/crediario/carnes/${row.id}`}>carnê</Link></small></td>
          <td>{formatCents(row.openCents)}{row.overdueCount > 0 && <small className="!font-bold !text-[var(--bad)]">{row.overdueCount} vencida(s)</small>}</td>
          <td><span className={`status-pill ${row.status === "cancelled" ? "status-declined" : row.overdueCount ? "status-pending" : "status-approved"}`}>{row.status === "cancelled" ? "Cancelada" : row.overdueCount ? "Em atraso" : "Em dia"}</span></td>
          <td>{formatDateTime(row.created_at)}</td>
        </tr>)}</tbody>
      </table></div>}
      <ListPagination page={page} count={total} pageSize={SALES_PAGE_SIZE} href={pageHref} label="Páginas" />
    </section>
  </div>;
}
