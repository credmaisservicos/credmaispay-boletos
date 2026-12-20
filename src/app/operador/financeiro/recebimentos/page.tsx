import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RECEIVABLE_VIEWS as VIEWS, receivablePeriod, receivableTotals, receivableView, type ReceivableSummaryRow } from "@/lib/operator/receivables";
import { loadSaleContexts } from "@/lib/queries/billing";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { PAID_METHOD_LABELS } from "@/lib/store/daily-cash";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

type Installment = { id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string; paid_method: string | null };

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** The current month (from today) and the next five, as [from, to, label] for the receivables forecast. */
function forecastMonths(today: string) {
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: 6 }, (_, index) => {
    const first = new Date(Date.UTC(year, month - 1 + index, 1));
    const last = new Date(Date.UTC(year, month + index, 0));
    const iso = (date: Date) => date.toISOString().slice(0, 10);
    return { from: index === 0 ? today : iso(first), to: iso(last), label: `${MONTHS[first.getUTCMonth()]}/${first.getUTCFullYear()}` };
  });
}


export default async function OperatorReceivablesPage({ searchParams }: { searchParams: Promise<{ ver?: string; loja?: string; de?: string; ate?: string; q?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canExport = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const view = receivableView(params.ver);
  const store = parseUnitId(params.loja) ?? "";
  const period = receivablePeriod(params.de, params.ate);
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const requestedPage = Math.max(1, Math.floor(Number(params.pagina)) || 1);
  const months = forecastMonths(today);
  const [{ data: summaryRows, error: summaryError }, { data: page, error: listError }, { data: stores }] = await Promise.all([
    client.rpc("operator_receivables_summary", { p_store_id: store || null, p_from: period.from || null, p_to: period.to || null }),
    client.rpc("operator_billing_installment_page", { p_today: today, p_store_id: store || null, p_day: null, p_filter: view.filter, p_query: search, p_page: requestedPage, p_from: period.from || null, p_to: period.to || null }),
    loadOperatorStoreOptions(client),
  ]);
  // Forecast: what falls due in each of the next months (whole store or network, independent of the period filter).
  const forecast = await Promise.all(months.map(async (month) => {
    const { data } = await client.rpc("operator_receivables_summary", { p_store_id: store || null, p_from: month.from, p_to: month.to });
    const upcoming = receivableTotals((data ?? []) as ReceivableSummaryRow[]).network.proximos;
    return { ...month, ...upcoming };
  }));
  const forecastMax = Math.max(1, ...forecast.map((month) => month.cents));
  const { network: totals, byStore: storeTotals } = receivableTotals((summaryRows ?? []) as ReceivableSummaryRow[]);
  const rows = (page?.rows ?? []) as Installment[];
  const count = Number(page?.total ?? 0);
  const current = Number(page?.page ?? requestedPage);
  const sales = await loadSaleContexts(client, rows.map((row) => row.sale_id));
  const storeName = new Map((stores ?? []).map((row) => [row.id, row.name as string]));
  const searchText = search;
  const query = (next: { ver?: string; loja?: string; pagina?: number }) => {
    const search = new URLSearchParams();
    const key = next.ver ?? view.key;
    if (key !== VIEWS[0].key) search.set("ver", key);
    const chosen = next.loja ?? store;
    if (chosen) search.set("loja", chosen);
    if (period.from) search.set("de", period.from);
    if (period.to) search.set("ate", period.to);
    if (searchText) search.set("q", searchText);
    if (next.pagina && next.pagina > 1) search.set("pagina", String(next.pagina));
    return search.toString();
  };
  const href = (next: { ver?: string; loja?: string; pagina?: number }) => { const value = query(next); return value ? `/operador/financeiro/recebimentos?${value}` : "/operador/financeiro/recebimentos"; };
  // Network view: the same three totals for every store, so the stores can be compared side by side.
  const byStore = store ? [] : [...storeTotals].map(([id, value]) => ({ id, name: storeName.get(id) ?? "Loja", totals: value }))
    .sort((a, b) => b.totals.atrasados.cents - a.totals.atrasados.cents || b.totals.proximos.cents - a.totals.proximos.cents || a.name.localeCompare(b.name, "pt-BR"));
  const exportHref = `/operador/financeiro/recebimentos/exportar?${new URLSearchParams({ ver: view.key, ...(store ? { loja: store } : {}), ...(period.from ? { de: period.from } : {}), ...(period.to ? { ate: period.to } : {}), ...(search ? { q: search } : {}) })}`;
  const periodLabel = period.from || period.to ? `${period.from ? formatDay(period.from) : "início"} a ${period.to ? formatDay(period.to) : "hoje em diante"}` : "";

  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro" title="Recebimentos" description="Parcelas dos clientes de toda a rede: o que vence, o que está em atraso e o que já foi pago." actions={canExport ? <a className="a2-button" href={exportHref}>Exportar {view.label.toLowerCase()} (CSV)</a> : undefined} />
    <AdminMetrics>
      {VIEWS.map((item) => <AdminMetric key={item.key} label={item.label} value={<Link href={href({ ver: item.key })}>{formatCents(totals[item.key].cents)}</Link>} hint={`${totals[item.key].count} parcela(s)`} />)}
    </AdminMetrics>
    <AdminPanel title={view.label} description={[store ? `Loja ${storeName.get(store) ?? ""}` : "Todas as lojas", periodLabel && `${view.key === "pagos" ? "pagas" : "vencimento"} de ${periodLabel}`].filter(Boolean).join(" · ")}>
      <form action="/operador/financeiro/recebimentos" method="get" className="a2-filter-box a2-receivables-filters">
        {view.key !== VIEWS[0].key && <input type="hidden" name="ver" value={view.key} />}
        <label className="a2-field">Loja<select name="loja" defaultValue={store}><option value="">Todas as lojas</option>{(stores ?? []).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label className="a2-field">Cliente ou protocolo<input type="search" name="q" defaultValue={search} maxLength={100} placeholder="Nome ou CMP-…" /></label>
        <label className="a2-field">{view.key === "pagos" ? "Pagas de" : "Vencimento de"}<input type="date" name="de" defaultValue={period.from} /></label>
        <label className="a2-field">até<input type="date" name="ate" defaultValue={period.to} /></label>
        <button type="submit" className="a2-button is-primary">Filtrar</button>
        {(store || period.from || period.to || search) && <Link className="a2-button is-secondary" href={view.key === VIEWS[0].key ? "/operador/financeiro/recebimentos" : `/operador/financeiro/recebimentos?ver=${view.key}`}>Limpar</Link>}
      </form>
      <nav className="a2-receivables-tabs" aria-label="Situação das parcelas">{VIEWS.map((item) => <Link key={item.key} href={href({ ver: item.key })} aria-current={item.key === view.key ? "page" : undefined}>{item.label} <span>{totals[item.key].count}</span></Link>)}</nav>
      {(summaryError || listError) && <AdminAlert tone="danger">Não foi possível carregar as parcelas. Atualize para tentar novamente.</AdminAlert>}
      {!listError && rows.length === 0 && <AdminEmpty title={view.empty} description={store ? "Mude a loja para ver as demais." : undefined} />}
      {rows.length > 0 && <AdminTable label={view.label}><thead><tr><th scope="col">Cliente</th><th scope="col">Loja</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th>{view.key === "pagos" && <th scope="col">Forma</th>}<th scope="col">Situação</th></tr></thead><tbody>
        {rows.map((row) => {
          const sale = sales.get(row.sale_id);
          const late = row.status !== "paid" && row.due_on < today;
          return <tr key={row.id}>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol ?? ""}</small></td>
            <td>{storeName.get(row.store_id) ?? "Loja"}</td>
            <td>{row.installment_number} / {sale?.installmentCount ?? "—"}</td>
            <td>{formatDay(row.due_on)}</td>
            <td>{formatCents(row.amount_cents)}</td>
            {view.key === "pagos" && <td>{PAID_METHOD_LABELS[(row.paid_method ?? "other") as keyof typeof PAID_METHOD_LABELS] ?? PAID_METHOD_LABELS.other}</td>}
            <td>{row.status === "paid" ? <AdminBadge tone="success">Paga</AdminBadge> : late ? <AdminBadge tone="danger">Em atraso</AdminBadge> : <AdminBadge tone="info">A vencer</AdminBadge>}</td>
          </tr>;
        })}
      </tbody></AdminTable>}
      <AdminPagination page={current} count={count} pageSize={50} href={(next) => href({ pagina: next })} label="Páginas de recebimentos" />
      {view.key === "atrasados" && rows.length > 0 && <p className="a2-helptext">Para cobrar, abra a <Link href="/operador/cobranca-hoje">Cobrança de hoje</Link> ou <Link href="/operador/vencidas">Em atraso e acordos</Link>.</p>}
    </AdminPanel>
    <AdminPanel title="Previsão por mês" description={`Parcelas a vencer em cada mês${store ? ` na loja ${storeName.get(store) ?? ""}` : " em toda a rede"}; o mês atual conta a partir de hoje.`}>
      <AdminTable label="Previsão de recebimentos por mês"><thead><tr><th scope="col">Mês</th><th scope="col">Parcelas</th><th scope="col">Valor</th><th scope="col"><span className="screen-reader-only">Proporção</span></th></tr></thead><tbody>
        {forecast.map((month) => <tr key={month.label}><td><Link href={`/operador/financeiro/recebimentos?${new URLSearchParams({ ...(store ? { loja: store } : {}), de: month.from, ate: month.to })}`}>{month.label}</Link></td><td>{month.count}</td><td>{formatCents(month.cents)}</td><td className="a2-forecast-bar"><span style={{ width: `${Math.round(month.cents / forecastMax * 100)}%` }} /></td></tr>)}
      </tbody></AdminTable>
    </AdminPanel>
    {byStore.length > 0 && <AdminPanel title="Por loja" description="Ordenado pelo valor em atraso. Escolha uma loja para ver as parcelas dela.">
      <AdminTable label="Recebimentos por loja"><thead><tr><th scope="col">Loja</th><th scope="col">Próximos pagamentos</th><th scope="col">Atrasados</th><th scope="col">Pagos</th></tr></thead><tbody>
        {byStore.map((row) => <tr key={row.id}><td><Link href={href({ loja: row.id })}>{row.name}</Link></td><td>{formatCents(row.totals.proximos.cents)}</td><td>{row.totals.atrasados.cents > 0 ? <AdminBadge tone="danger">{formatCents(row.totals.atrasados.cents)}</AdminBadge> : formatCents(0)}</td><td>{formatCents(row.totals.pagos.cents)}</td></tr>)}
      </tbody></AdminTable>
    </AdminPanel>}
  </AdminScreen>;
}
