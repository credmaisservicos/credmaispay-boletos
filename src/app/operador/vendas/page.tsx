import { cpfHref, searchTerm } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import Link from "next/link";
import { Download, MessageCircle, Phone, Search } from "lucide-react";
import { LineChart } from "@/components/charts";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { loadSales, SALES_PAGE_SIZE, type SaleFilters } from "@/lib/queries/sales";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./vendas.css";

const UUID = /^[0-9a-f-]{36}$/i;
const INSTALLMENT_STATUS: Record<string, string> = { paid: "Paga", cancelled: "Cancelada", pending: "A vencer", overdue: "Vencida" };

/** Every sale, all stores, as a dense list with a side preview of the chosen sale; filters by store, status, period and customer/protocol, plus CSV export. */
export default async function OperatorSalesPage({ searchParams }: { searchParams: Promise<SaleFilters & { ver?: string }> }) {
  const { client } = await requireOperator();
  const filters = await searchParams;
  const today = todayInBrazil();
  const storeFilter = filters.loja && UUID.test(filters.loja) ? filters.loja : null;
  const [{ rows, error, total, page }, { data: stores }, { data: monthly }, { count: activeCount }, { count: cancelledCount }] = await Promise.all([
    loadSales(client, filters, today),
    client.from("stores").select("id, name").order("name").limit(500),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: storeFilter }),
    client.from("sales").select("id", { count: "exact", head: true }).eq("status", "active"),
    client.from("sales").select("id", { count: "exact", head: true }).eq("status", "cancelled"),
  ]);
  const months = ((monthly ?? []) as { month: string; sold_cents: number }[]).map((row) => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`)).replace(".", ""), value: Number(row.sold_cents), display: formatCents(Number(row.sold_cents)) }));
  const soldCents = months.reduce((sum, month) => sum + month.value, 0);
  const { ver, ...listFilters } = filters;
  const params = new URLSearchParams(Object.entries(listFilters).filter(([key, value]) => key !== "pagina" && typeof value === "string" && value) as [string, string][]);
  const pageHref = (target: number) => { const next = new URLSearchParams(params); next.set("pagina", String(target)); return `/operador/vendas?${next}`; };
  const rowHref = (id: string) => { const next = new URLSearchParams(params); if (listFilters.pagina) next.set("pagina", listFilters.pagina); next.set("ver", id); return `/operador/vendas?${next}`; };
  const pages = Math.max(1, Math.ceil(total / SALES_PAGE_SIZE));

  // Side preview: customer contact and installments of the chosen sale (only sales on this page can be chosen).
  const chosen = ver && UUID.test(ver) ? rows.find((row) => row.id === ver) : undefined;
  const [{ data: application }, { data: installments }] = chosen ? await Promise.all([
    client.from("applications").select("customer_id").eq("id", chosen.application_id).maybeSingle(),
    client.from("installments").select("installment_number, due_on, amount_cents, status").eq("sale_id", chosen.id).order("installment_number").limit(60),
  ]) : [{ data: null }, { data: null }];
  const { data: customer } = application ? await client.from("customers").select("cpf, phone").eq("id", application.customer_id).maybeSingle() : { data: null };
  const state = (row: { status: string; overdueCount: number }) => row.status === "cancelled" ? "Cancelada" : row.overdueCount ? "Em atraso" : "Em dia";

  return <div className="page-content ob-page vd-page">
    <header className="ob-hello">
      <div><p>Todas as vendas concluídas no crediário, de todas as lojas.</p><h1>Vendas</h1></div>
      <div className="ob-acts"><a className="ob-btn" href={`/operador/vendas/exportar?${params}`}><Download size={14} aria-hidden="true" /> Exportar CSV</a></div>
    </header>

    <section className="ob-card" aria-label="Lista de vendas">
      <SearchForm to="/operador/vendas" className="search-form" role="search">
        <label className="screen-reader-only" htmlFor="sales-q">Cliente, CPF ou protocolo</label>
        <input id="sales-q" name="q" type="search" defaultValue={searchTerm(filters).term} placeholder="Cliente, CPF ou protocolo" />
        <label className="screen-reader-only" htmlFor="sales-store">Loja</label>
        <select id="sales-store" name="loja" defaultValue={filters.loja ?? ""}><option value="">Todas as lojas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="sales-status">Situação</label>
        <select id="sales-status" name="filtro" defaultValue={filters.filtro ?? ""}><option value="">Ativas e canceladas</option><option value="active">Ativas</option><option value="cancelled">Canceladas</option></select>
        <label className="date-field"><span>De</span><input id="sales-from" name="de" type="date" defaultValue={filters.de ?? ""} /></label>
        <label className="date-field"><span>Até</span><input id="sales-to" name="ate" type="date" defaultValue={filters.ate ?? ""} /></label>
        <button className="button-secondary" type="submit"><Search size={14} aria-hidden="true" /> Filtrar</button>
        {params.toString() && <Link className="table-link action-control" href="/operador/vendas">Limpar</Link>}
      </SearchForm>
      <p className="ob-quiet">{total} venda(s) · página {page} de {pages}</p>
      {error && <ErrorNote retry>Não foi possível carregar as vendas.</ErrorNote>}
      <div className="vd-split">
        <div className="vd-list">
          {!error && rows.length === 0 && <div className="vd-empty"><strong>{params.toString() ? "Nenhuma venda com estes filtros." : "Nenhuma venda concluída ainda."}</strong><span>{params.toString() ? "Tire um filtro ou mude o período para ver mais vendas." : "Quando uma loja fechar a primeira venda no crediário, ela aparece aqui com parcelas e situação."}</span>{params.toString() ? <Link className="ob-btn is-dark" href="/operador/vendas">Limpar filtros</Link> : <Link className="ob-btn is-dark" href="/operador/solicitacoes">Ver solicitações</Link>}</div>}
          {rows.length > 0 && <div className="vd-scroll"><table className="vd-table">
            <thead><tr><th>Cliente</th><th>Loja</th><th>Venda</th><th>Parcelas</th><th>Em aberto</th><th>Situação</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.id} className={`${row.overdueCount ? "is-late" : ""}${chosen?.id === row.id ? " is-chosen" : ""}`}>
              <td><Link className="row-title" href={rowHref(row.id)} aria-current={chosen?.id === row.id ? "true" : undefined}>{row.customerName}</Link><small>{row.protocol} · {formatDateTime(row.created_at)}</small></td>
              <td>{row.storeName}</td>
              <td className="vd-money">{formatCents(Number(row.sale_amount_cents))}</td>
              <td>{row.paidCount}/{row.installment_count}<span className="sale-progress" role="img" aria-label={`${row.paidCount} de ${row.installment_count} parcelas pagas`}><i style={{ width: `${row.installment_count ? row.paidCount / row.installment_count * 100 : 0}%` }} /></span></td>
              <td>{formatCents(row.openCents)}{row.overdueCount > 0 && <small className="vd-bad">{row.overdueCount} vencida(s)</small>}</td>
              <td><span className={`status-pill ${row.status === "cancelled" ? "status-declined" : row.overdueCount ? "status-pending" : "status-approved"}`}>{state(row)}</span></td>
            </tr>)}</tbody>
          </table></div>}
        </div>
        <aside className="vd-preview" aria-label="Prévia da venda">
          {!chosen ? <div className="vd-pick"><strong>Escolha uma venda</strong><span>Toque no nome de um cliente para ver parcelas, contato e atalhos aqui, sem sair da lista.</span></div> : <>
            <div className="ob-head"><div><h2>{chosen.customerName}</h2><p>{chosen.protocol} · {chosen.storeName}</p></div><span className={`status-pill ${chosen.status === "cancelled" ? "status-declined" : chosen.overdueCount ? "status-pending" : "status-approved"}`}>{state(chosen)}</span></div>
            <dl className="vd-facts">
              <div><dt>Venda</dt><dd>{formatCents(Number(chosen.sale_amount_cents))}</dd></div>
              <div><dt>Entrada</dt><dd>{formatCents(Number(chosen.entry_cents))}{Number(chosen.entry_cents) > 0 ? ` · ${chosen.entry_status === "paid" ? "paga" : "pendente"}` : ""}</dd></div>
              <div><dt>Em aberto</dt><dd className={chosen.overdueCount ? "vd-bad" : undefined}>{formatCents(chosen.openCents)}</dd></div>
              <div><dt>Parcelado</dt><dd>{formatCents(Number(chosen.total_installments_cents))}</dd></div>
            </dl>
            {customer && <p className="ob-quiet">CPF {formatCpf(customer.cpf)} · {customer.phone}</p>}
            <ol className="vd-parcels" aria-label="Parcelas">{(installments ?? []).map((item) => {
              const late = item.status !== "paid" && item.status !== "cancelled" && item.due_on < today;
              return <li key={item.installment_number} className={late ? "is-late" : item.status === "paid" ? "is-paid" : undefined}><b>{item.installment_number}</b><span>{formatDay(item.due_on)}</span><span>{formatCents(Number(item.amount_cents))}</span><em>{late ? INSTALLMENT_STATUS.overdue : INSTALLMENT_STATUS[item.status] ?? item.status}</em></li>;
            })}</ol>
            <div className="ob-acts">
              <Link className="ob-btn is-dark" href={`/operador/solicitacoes/${chosen.application_id}`}>Abrir venda</Link>
              <Link className="ob-btn" href={`/crediario/carnes/${chosen.id}`}>Carnê</Link>
              {customer && <Link className="ob-btn" href={cpfHref(customer.cpf)}>Ficha do cliente</Link>}
              {telHref(customer?.phone) && <a className="ob-btn" href={telHref(customer?.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
              {whatsappHref(customer?.phone) && <a className="ob-btn" href={whatsappHref(customer?.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
            </div>
          </>}
        </aside>
      </div>
      <ListPagination page={page} count={total} pageSize={SALES_PAGE_SIZE} href={pageHref} label="Páginas" />
    </section>
    <div className="vd-top">
      <section className="ob-card ob-dark" aria-label="Resumo das vendas">
        <div className="ob-head"><div><h2>Vendido em 12 meses</h2><p>{storeFilter ? (stores ?? []).find((store) => store.id === storeFilter)?.name : "Todas as lojas"}</p></div></div>
        <strong className="ob-big"><CountUp value={soldCents} format="brl" /></strong>
        <div className="ob-chips">
          <Link className="ob-chip" href="/operador/vendas?filtro=active" aria-current={filters.filtro === "active" ? "page" : undefined}><i className="ob-dot" aria-hidden="true" /> {activeCount ?? 0} ativas</Link>
          <Link className="ob-chip" href="/operador/vendas?filtro=cancelled" aria-current={filters.filtro === "cancelled" ? "page" : undefined}>{cancelledCount ?? 0} canceladas</Link>
        </div>
      </section>
      <section className="ob-card" aria-label="Vendido por mês"><LineChart title="Vendido por mês" caption={storeFilter ? (stores ?? []).find((store) => store.id === storeFilter)?.name : "Todas as lojas · últimos 12 meses"} legend="Vendido" points={months} /></section>
    </div>

  </div>;
}
