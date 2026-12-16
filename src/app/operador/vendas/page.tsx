import { cpfHref, searchTerm, sealQuery } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { loadSales, SALES_PAGE_SIZE, type SaleFilters } from "@/lib/queries/sales";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { SearchForm } from "@/components/search-form";
import { AdminBadge, AdminEmpty, AdminHeading, AdminPagination, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import "./operator-sales.css";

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

  return <AdminScreen>
    <div className="osa-page">
      <AdminHeading eyebrow="Carteira" title="Vendas" description="Acompanhe pagamentos, parcelas e situação das vendas concluídas."
        actions={operatorCan(membership.operator_role, "finance") ? <a className="a2-button is-secondary" href={`/operador/vendas/exportar?${params}`}>Exportar CSV</a> : undefined} />
      <div id="lista-vendas" className="osa-list-anchor">
        <AdminPanel title="Vendas registradas" description={`${total} ${total === 1 ? "venda" : "vendas"} · página ${page} de ${pages}`} className="osa-list-panel">
          <nav className="osa-status-tabs" aria-label="Filtrar vendas por situação">{[["", "Todas"], ["active", "Ativas"], ["cancelled", "Canceladas"]].map(([value, label]) => <Link key={value} href={hrefWith("filtro", value)} aria-current={(filters.filtro ?? "") === value ? "page" : undefined}>{label}</Link>)}</nav>
          <SearchForm to="/operador/vendas" className="osa-filter-form" role="search" aria-label="Filtrar vendas">
            {filters.filtro && <input type="hidden" name="filtro" value={filters.filtro} />}
            <label className="osa-search"><span className="screen-reader-only">Buscar cliente, CPF ou protocolo</span><input type="search" name="q" maxLength={100} defaultValue={canReadCpf || (!ref && !sealedSearch) ? term : ""} placeholder={canReadCpf ? "Cliente, CPF ou protocolo" : "Cliente ou protocolo"} /></label>
            <details className="osa-filters"><summary className="a2-button is-secondary">Mais filtros</summary>
              <div className="osa-filter-grid">
                <label htmlFor="sales-store">Loja<select id="sales-store" name="loja" defaultValue={storeFilter ?? ""}><option value="">Todas as lojas</option>{(stores ?? []).map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>
                <label htmlFor="sales-from">Vendidas a partir de<input id="sales-from" name="de" type="date" defaultValue={filters.de ?? ""} /></label>
                <label htmlFor="sales-to">Vendidas até<input id="sales-to" name="ate" type="date" defaultValue={filters.ate ?? ""} /></label>
              </div><button className="a2-button is-primary" type="submit">Aplicar filtros</button>
            </details>
            <button className="a2-button is-primary" type="submit">Buscar</button>
            {params.size > 0 && <Link className="osa-clear" href="/operador/vendas">Limpar filtros</Link>}
          </SearchForm>
          <div className="osa-active-filters">
            {(term || ref) && <Link href={hrefWithout("q")}>{canReadCpf || (!ref && !sealedSearch) ? `Busca: ${term}` : "Busca informada"} ×</Link>}
            {storeFilter && <Link href={hrefWithout("loja")}>Loja: {(stores ?? []).find((store) => store.id === storeFilter)?.name ?? "selecionada"} ×</Link>}
            {filters.de && <Link href={hrefWithout("de")}>Desde {filters.de.split("-").reverse().join("/")} ×</Link>}
            {filters.ate && <Link href={hrefWithout("ate")}>Até {filters.ate.split("-").reverse().join("/")} ×</Link>}
          </div>
          {error && <ErrorNote retry>Não foi possível carregar as vendas.</ErrorNote>}
          {storesError && <ErrorNote retry>Não foi possível carregar as opções de loja.</ErrorNote>}
          {!error && rows.length === 0 ? <AdminEmpty title={params.toString() ? "Nenhuma venda com estes filtros" : "Nenhuma venda concluída ainda"} description={params.toString() ? "Remova um filtro ou ajuste o período." : "Quando uma loja fechar a primeira venda, ela aparecerá aqui."} action={params.toString() ? <Link className="a2-button is-secondary" href="/operador/vendas">Limpar filtros</Link> : <Link className="a2-button is-primary" href="/operador/solicitacoes">Ver solicitações</Link>} /> : <div className={chosen ? "osa-split has-preview" : "osa-split"}>
            <div className="osa-table-frame"><AdminTable label="Vendas encontradas"><thead><tr><th>Cliente</th><th>Loja</th><th>Venda</th><th>Parcelas pagas</th><th>Em aberto</th><th>Situação</th></tr></thead>
              <tbody>{rows.map((row) => <tr key={row.id} className={row.overdueCount ? "is-late" : undefined}>
                <td data-label="Cliente"><Link className="osa-customer" href={rowHref(row.id)} aria-current={chosen?.id === row.id ? "true" : undefined}><strong>{row.customerName}</strong><small>{row.protocol} · {formatDateTime(row.created_at)}</small></Link></td>
                <td data-label="Loja">{row.storeName}</td>
                <td data-label="Venda"><strong>{formatCents(Number(row.sale_amount_cents))}</strong></td>
                <td data-label="Parcelas pagas">{row.paidCount}/{row.installment_count}<span className="osa-progress" role="img" aria-label={`${row.paidCount} de ${row.installment_count} parcelas pagas`}><i style={{ width: `${row.installment_count ? row.paidCount / row.installment_count * 100 : 0}%` }} /></span></td>
                <td data-label="Em aberto">{formatCents(row.openCents)}{row.overdueCount > 0 && <small className="osa-late">{row.overdueCount} vencida(s)</small>}</td>
                <td data-label="Situação"><AdminBadge tone={row.status === "cancelled" ? "danger" : row.overdueCount ? "warning" : "success"}>{state(row)}</AdminBadge></td>
              </tr>)}</tbody>
            </AdminTable></div>
            {chosen && <aside id="venda-selecionada" className="osa-preview" aria-label="Detalhes da venda">
              <Link className="osa-close" href={pageHref(page) + "#lista-vendas"}>Fechar detalhes</Link>
              <header><div><h2>{chosen.customerName}</h2><p>{chosen.protocol} · {chosen.storeName}</p></div><AdminBadge tone={chosen.status === "cancelled" ? "danger" : chosen.overdueCount ? "warning" : "success"}>{state(chosen)}</AdminBadge></header>
              <dl className="osa-facts">
                <div><dt>Venda</dt><dd>{formatCents(Number(chosen.sale_amount_cents))}</dd></div><div><dt>Entrada</dt><dd>{formatCents(Number(chosen.entry_cents))}{Number(chosen.entry_cents) > 0 ? ` · ${chosen.entry_status === "paid" ? "paga" : "pendente"}` : ""}</dd></div>
                <div><dt>Em aberto</dt><dd>{formatCents(chosen.openCents)}</dd></div><div><dt>Total parcelado</dt><dd>{formatCents(Number(chosen.total_installments_cents))}</dd></div>
              </dl>
              {customerInfo && <p className="osa-customer-info">{customerInfo}</p>}
              <ol className="osa-installments" aria-label="Parcelas">{(installments ?? []).map((item) => {
                const late = item.status !== "paid" && item.status !== "cancelled" && item.due_on < today;
                return <li key={item.installment_number} className={late ? "is-late" : item.status === "paid" ? "is-paid" : undefined}><b>{item.installment_number}</b><span>{formatDay(item.due_on)}</span><span>{formatCents(Number(item.amount_cents))}</span><em>{late ? INSTALLMENT_STATUS.overdue : INSTALLMENT_STATUS[item.status] ?? item.status}</em></li>;
              })}</ol>
              <div className="osa-preview-actions"><Link className="a2-button is-primary" href={`/operador/solicitacoes/${chosen.application_id}`}>Abrir venda</Link><details><summary className="a2-button is-secondary">Mais ações</summary><div>
                <Link href={`/crediario/carnes/${chosen.id}`}>Carnê</Link>{customerHref && <Link href={customerHref}>Ficha do cliente</Link>}{telHref(customer?.phone) && <a href={telHref(customer?.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}{whatsappHref(customer?.phone) && <a href={whatsappHref(customer?.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
              </div></details></div>
            </aside>}
          </div>}
          <AdminPagination page={page} count={total} pageSize={SALES_PAGE_SIZE} href={pageHref} label="Páginas de vendas" />
        </AdminPanel>
      </div>
      <details className="a2-panel osa-monthly"><summary>Vendas dos últimos 12 meses</summary>
        {monthlyError ? <ErrorNote retry>Não foi possível carregar os valores mensais.</ErrorNote> : <>
          <p className="osa-monthly-total">{formatCents(soldCents)} vendidos em 12 meses{storeFilter ? ` · ${(stores ?? []).find((store) => store.id === storeFilter)?.name ?? "loja selecionada"}` : " · todas as lojas"}</p>
          <AdminTable label="Vendas mensais"><thead><tr><th>Mês</th><th>Valor vendido</th><th>Distribuição</th></tr></thead><tbody>{months.map((month) => <tr key={month.key}><th scope="row">{month.label}</th><td>{month.display}</td><td><span className="osa-month-bar"><i style={{ width: `${soldCents ? month.value / Math.max(1, ...months.map((item) => item.value)) * 100 : 0}%` }} /></span></td></tr>)}</tbody></AdminTable>
        </>}
      </details>
    </div>
  </AdminScreen>;
}
