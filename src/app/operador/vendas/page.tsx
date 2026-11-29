import { TableScroll } from "@/components/ui/data-table";
import { cpfHref, searchTerm, sealQuery } from "@/lib/security/document-ref.mjs";
import { ListToolbar } from "@/components/ui/list-toolbar";
import Link from "next/link";
import { Download, MessageCircle, Phone } from "lucide-react";
import { LineChart } from "@/components/charts";
import { ActionMenu } from "@/components/action-menu";
import { ErrorNote } from "@/components/ui";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { loadSales, SALES_PAGE_SIZE, type SaleFilters } from "@/lib/queries/sales";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./vendas.css";

const UUID = /^[0-9a-f-]{36}$/i;
const MASKED_CPF = /^\*\*\*\.\*\*\*\.\*\*\*-\d{2}$/;
const INSTALLMENT_STATUS: Record<string, string> = { paid: "Paga", cancelled: "Cancelada", pending: "A vencer", overdue: "Vencida" };
type SalesMonthlyTotals = Database["public"]["Functions"]["operator_sales_monthly_totals"]["Returns"];

/** Every sale, all stores, as a dense list with a side preview of the chosen sale; filters by store, status, period and customer/protocol, plus CSV export. */
export default async function OperatorSalesPage({ searchParams }: { searchParams: Promise<SaleFilters & { ver?: string }> }) {
  const { client, membership } = await requireOperator();
  const canReadCpf = operatorCan(membership.operator_role, "credit");
  const filters = await searchParams;
  const { term, ref } = searchTerm(filters);
  const today = todayInBrazil();
  const storeFilter = filters.loja && UUID.test(filters.loja) ? filters.loja : null;
  const [{ rows, error, total, page }, { data: stores, error: storesError }, { data: monthly, error: monthlyError }] = await Promise.all([
    loadSales(client, filters, today),
    loadOperatorStoreOptions(client),
    client.rpc("operator_sales_monthly_totals", { p_months: 12, p_store_id: storeFilter }),
  ]);
  const months = ((monthly ?? []) as SalesMonthlyTotals).map((row) => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`)).replace(".", ""), value: Number(row.sold_cents), display: formatCents(Number(row.sold_cents)) }));
  const soldCents = months.reduce((sum, month) => sum + month.value, 0);
  const { ver, ...listFilters } = filters;
  const rawParams = new URLSearchParams();
  for (const key of ["loja", "filtro", "de", "ate"] as const) {
    const value = filters[key];
    if (typeof value === "string" && value) rawParams.set(key, value);
  }
  if (ref) rawParams.set("ref", ref);
  else if (term) rawParams.set("q", term);
  const sealedSearch = sealQuery("/operador/vendas", rawParams);
  const params = sealedSearch === null ? rawParams : new URLSearchParams(sealedSearch);
  // Links that change one filter keep the CPF sealed, like the search form itself.
  const hrefWith = (key: string, value: string) => {
    const next = new URLSearchParams(rawParams);
    if (value) next.set(key, value); else next.delete(key);
    if (key === "q") next.delete("ref");
    const sealed = sealQuery("/operador/vendas", next);
    const query = sealed === null ? next.toString() : new URLSearchParams(sealed).toString();
    return query ? `/operador/vendas?${query}` : "/operador/vendas";
  };
  const hrefWithout = (key: string) => hrefWith(key, "");
  const pageHref = (target: number) => { const next = new URLSearchParams(params); next.set("pagina", String(target)); return `/operador/vendas?${next}`; };
  const rowHref = (id: string) => { const next = new URLSearchParams(params); if (listFilters.pagina) next.set("pagina", listFilters.pagina); next.set("ver", id); return `/operador/vendas?${next}#venda-selecionada`; };
  const pages = Math.max(1, Math.ceil(total / SALES_PAGE_SIZE));

  // Side preview: customer contact and installments of the chosen sale (only sales on this page can be chosen).
  const chosen = ver && UUID.test(ver) ? rows.find((row) => row.id === ver) : undefined;
  const [{ data: application }, { data: installments }] = chosen ? await Promise.all([
    client.from("applications").select("customer_id").eq("id", chosen.application_id).maybeSingle(),
    client.from("installments").select("installment_number, due_on, amount_cents, status").eq("sale_id", chosen.id).order("installment_number").limit(60),
  ]) : [{ data: null }, { data: null }];
  const { data: contact } = application ? canReadCpf
    ? await client.from("customers").select("cpf, phone").eq("id", application.customer_id).maybeSingle()
    : await client.rpc("operator_finance_customer", { p_customer_id: application.customer_id })
    : { data: null };
  const customer = contact as { cpf: string; phone: string } | null;
  const cpfLabel = customer?.cpf && (canReadCpf ? formatCpf(customer.cpf) : MASKED_CPF.test(customer.cpf) ? customer.cpf : null);
  const customerInfo = [cpfLabel && `CPF ${cpfLabel}`, customer?.phone].filter(Boolean).join(" · ");
  const customerHref = canReadCpf ? (customer?.cpf ? cpfHref(customer.cpf) : null)
    : application ? `/operador/cpf/r/${application.customer_id}` : null;
  const state = (row: { status: string; overdueCount: number }) => row.status === "cancelled" ? "Cancelada" : row.overdueCount ? "Em atraso" : "Em dia";

  return <div className="page-content ob-page vd-page">
    <header className="ob-hello">
      <h1>Vendas</h1>
      {operatorCan(membership.operator_role, "finance") && <div className="ob-acts"><a className="ob-btn" href={`/operador/vendas/exportar?${params}`}><Download size={14} aria-hidden="true" /> Exportar CSV</a></div>}
    </header>

    <section id="lista-vendas" className="ob-card" aria-label="Lista de vendas">
      <ListToolbar action="/operador/vendas" label="Filtrar vendas" sealedSearch hidden={{ filtro: filters.filtro }}
        search={{ name: "q", value: canReadCpf || (!ref && !sealedSearch) ? term : "", maxLength: 100, placeholder: canReadCpf ? "Cliente, CPF ou protocolo" : "Cliente ou protocolo" }}
        filterCount={[storeFilter, filters.de, filters.ate].filter(Boolean).length}
        filters={<>
          <label htmlFor="sales-store">Loja<select id="sales-store" name="loja" defaultValue={storeFilter ?? ""}><option value="">Todas as lojas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
          <label htmlFor="sales-from">Vendidas a partir de<input id="sales-from" name="de" type="date" defaultValue={filters.de ?? ""} /></label>
          <label htmlFor="sales-to">Vendidas até<input id="sales-to" name="ate" type="date" defaultValue={filters.ate ?? ""} /></label>
        </>}
        active={[
          // Same rule as the search field: a CPF/CNPJ search is never echoed to a profile that cannot read the document.
          ...(term || ref ? [{ label: canReadCpf || (!ref && !sealedSearch) ? `Busca: ${term}` : "Busca informada", removeHref: hrefWithout("q") }] : []),
          ...(storeFilter ? [{ label: `Loja: ${(stores ?? []).find((store) => store.id === storeFilter)?.name ?? "selecionada"}`, removeHref: hrefWithout("loja") }] : []),
          ...(filters.de ? [{ label: `Desde ${filters.de.split("-").reverse().join("/")}`, removeHref: hrefWithout("de") }] : []),
          ...(filters.ate ? [{ label: `Até ${filters.ate.split("-").reverse().join("/")}`, removeHref: hrefWithout("ate") }] : []),
        ]}
        clearHref={params.size > 0 ? "/operador/vendas" : undefined}
        tabs={[["", "Todas"], ["active", "Ativas"], ["cancelled", "Canceladas"]].map(([value, label]) => ({ label, href: hrefWith("filtro", value), current: (filters.filtro ?? "") === value }))} tabsLabel="Situação" />
      <p className="ob-quiet">{total} venda(s) · página {page} de {pages}</p>
      {error && <ErrorNote retry>Não foi possível carregar as vendas.</ErrorNote>}
      {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
      <div className={chosen ? "vd-split has-preview" : "vd-split"}>
        <div className="vd-list">
          {!error && rows.length === 0 && <div className="vd-empty"><strong>{params.toString() ? "Nenhuma venda com estes filtros." : "Nenhuma venda concluída ainda."}</strong><span>{params.toString() ? "Tire um filtro ou mude o período para ver mais vendas." : "Quando uma loja fechar a primeira venda no crediário, ela aparece aqui com parcelas e situação."}</span>{params.toString() ? <Link className="ob-btn is-dark" href="/operador/vendas">Limpar filtros</Link> : <Link className="ob-btn is-dark" href="/operador/solicitacoes">Ver solicitações</Link>}</div>}
          {rows.length > 0 && <TableScroll label="Vendas encontradas" className="vd-scroll"><table className="vd-table" aria-label="Vendas encontradas" role="table">
            <thead className="vd-columns"><tr><th scope="col">Cliente</th><th scope="col">Loja</th><th scope="col">Venda</th><th scope="col">Parcelas</th><th scope="col">Em aberto</th><th scope="col">Situação</th></tr></thead>
            <tbody>{rows.map((row) => <tr key={row.id} className={`${row.overdueCount ? "is-late" : ""}${chosen?.id === row.id ? " is-chosen" : ""}`}>
              <td><Link className="row-title" href={rowHref(row.id)} aria-current={chosen?.id === row.id ? "true" : undefined}>{row.customerName}</Link><small>{row.protocol} · {formatDateTime(row.created_at)}</small></td>
              <td className="vd-store">{row.storeName}</td>
              <td className="vd-money"><span className="vd-mobile-label" aria-hidden>Venda</span>{formatCents(Number(row.sale_amount_cents))}</td>
              <td><span className="vd-mobile-label" aria-hidden>Parcelas pagas</span>{row.paidCount}/{row.installment_count}<span className="sale-progress" role="img" aria-label={`${row.paidCount} de ${row.installment_count} parcelas pagas`}><i style={{ width: `${row.installment_count ? row.paidCount / row.installment_count * 100 : 0}%` }} /></span></td>
              <td><span className="vd-mobile-label" aria-hidden>Em aberto</span>{formatCents(row.openCents)}{row.overdueCount > 0 && <small className="vd-bad">{row.overdueCount} vencida(s)</small>}</td>
              <td><span className={`status-pill ${row.status === "cancelled" ? "status-declined" : row.overdueCount ? "status-pending" : "status-approved"}`}>{state(row)}</span></td>
            </tr>)}</tbody>
          </table></TableScroll>}
        </div>
        {chosen && <aside id="venda-selecionada" className="vd-preview" aria-label="Prévia da venda">
          <Link className="table-link action-control" href={pageHref(page) + "#lista-vendas"}>Fechar prévia</Link>
          <div className="ob-head"><div><h2>{chosen.customerName}</h2><p>{chosen.protocol} · {chosen.storeName}</p></div><span className={`status-pill ${chosen.status === "cancelled" ? "status-declined" : chosen.overdueCount ? "status-pending" : "status-approved"}`}>{state(chosen)}</span></div>
          <dl className="vd-facts">
            <div><dt>Venda</dt><dd>{formatCents(Number(chosen.sale_amount_cents))}</dd></div>
            <div><dt>Entrada</dt><dd>{formatCents(Number(chosen.entry_cents))}{Number(chosen.entry_cents) > 0 ? ` · ${chosen.entry_status === "paid" ? "paga" : "pendente"}` : ""}</dd></div>
            <div><dt>Em aberto</dt><dd className={chosen.overdueCount ? "vd-bad" : undefined}>{formatCents(chosen.openCents)}</dd></div>
            <div><dt>Parcelado</dt><dd>{formatCents(Number(chosen.total_installments_cents))}</dd></div>
          </dl>
          {customerInfo && <p className="ob-quiet">{customerInfo}</p>}
          <ol className="vd-parcels" aria-label="Parcelas">{(installments ?? []).map((item) => {
            const late = item.status !== "paid" && item.status !== "cancelled" && item.due_on < today;
            return <li key={item.installment_number} className={late ? "is-late" : item.status === "paid" ? "is-paid" : undefined}><b>{item.installment_number}</b><span>{formatDay(item.due_on)}</span><span>{formatCents(Number(item.amount_cents))}</span><em>{late ? INSTALLMENT_STATUS.overdue : INSTALLMENT_STATUS[item.status] ?? item.status}</em></li>;
          })}</ol>
          <div className="ob-acts">
            <Link className="ob-btn is-dark" href={`/operador/solicitacoes/${chosen.application_id}`}>Abrir venda</Link>
            <ActionMenu label="Mais ações" title="Opções da venda">
              <Link className="button-secondary" href={`/crediario/carnes/${chosen.id}`}>Carnê</Link>
              {customerHref && <Link className="button-secondary" href={customerHref}>Ficha do cliente</Link>}
              {telHref(customer?.phone) && <a className="button-secondary" href={telHref(customer?.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
              {whatsappHref(customer?.phone) && <a className="button-secondary" href={whatsappHref(customer?.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
            </ActionMenu>
          </div>
        </aside>}
      </div>
      <ListPagination page={page} count={total} pageSize={SALES_PAGE_SIZE} href={pageHref} label="Páginas" />
    </section>
    <details className="ob-card ob-fold">
      <summary className="disclosure-button">Vendas dos últimos 12 meses</summary>
      <div className="ob-fold-content">
        {monthlyError ? <ErrorNote retry>Não foi possível carregar os valores mensais.</ErrorNote> :
          <LineChart title={formatCents(soldCents) + " vendidos"} caption={storeFilter ? (stores ?? []).find((store) => store.id === storeFilter)?.name ?? "Loja selecionada" : "Todas as lojas"} legend="Vendido" points={months} />}
      </div>
    </details>
  </div>;
}
