import Link from "next/link";
import { Icon } from "@/components/op/icon";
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
function forecastMonths(today: string) {
  const [year, month] = today.split("-").map(Number);
  return Array.from({ length: 6 }, (_, index) => { const first = new Date(Date.UTC(year, month - 1 + index, 1)); const last = new Date(Date.UTC(year, month + index, 0)); const iso = (date: Date) => date.toISOString().slice(0, 10); return { from: index === 0 ? today : iso(first), to: iso(last), label: `${MONTHS[first.getUTCMonth()]}/${first.getUTCFullYear()}` }; });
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
  const forecast = await Promise.all(months.map(async (month) => { const { data } = await client.rpc("operator_receivables_summary", { p_store_id: store || null, p_from: month.from, p_to: month.to }); const upcoming = receivableTotals((data ?? []) as ReceivableSummaryRow[]).network.proximos; return { ...month, ...upcoming }; }));
  const forecastMax = Math.max(1, ...forecast.map((month) => month.cents));
  const { network: totals, byStore: storeTotals } = receivableTotals((summaryRows ?? []) as ReceivableSummaryRow[]);
  const rows = (page?.rows ?? []) as Installment[];
  const total = Number(page?.total ?? 0);
  const current = Number(page?.page ?? requestedPage);
  const sales = await loadSaleContexts(client, rows.map((row) => row.sale_id));
  const storeName = new Map((stores ?? []).map((row) => [row.id, row.name as string]));
  const query = (next: { ver?: string; loja?: string; pagina?: number }) => { const params = new URLSearchParams(); const key = next.ver ?? view.key; if (key !== VIEWS[0].key) params.set("ver", key); const chosen = next.loja ?? store; if (chosen) params.set("loja", chosen); if (period.from) params.set("de", period.from); if (period.to) params.set("ate", period.to); if (search) params.set("q", search); if (next.pagina && next.pagina > 1) params.set("pagina", String(next.pagina)); return params.toString(); };
  const href = (next: { ver?: string; loja?: string; pagina?: number }) => { const value = query(next); return value ? `/operador/financeiro/recebimentos?${value}` : "/operador/financeiro/recebimentos"; };
  const byStore = store ? [] : [...storeTotals].map(([id, value]) => ({ id, name: storeName.get(id) ?? "Loja", totals: value })).sort((a, b) => b.totals.atrasados.cents - a.totals.atrasados.cents || b.totals.proximos.cents - a.totals.proximos.cents || a.name.localeCompare(b.name, "pt-BR"));
  const exportHref = `/operador/financeiro/recebimentos/exportar?${new URLSearchParams({ ver: view.key, ...(store ? { loja: store } : {}), ...(period.from ? { de: period.from } : {}), ...(period.to ? { ate: period.to } : {}), ...(search ? { q: search } : {}) })}`;
  return <>
    <div className="screen-head"><div className="titles"><div className="eyebrow">Financeiro</div><h1>Recebimentos</h1><p className="lede">Parcelas dos clientes: o que vence, o que está em atraso e o que já foi pago.</p></div><div className="head-actions">{canExport && <a className="btn" href={exportHref}><Icon name="download" size={15} />Exportar CSV</a>}</div></div>
    <div className="metrics">{VIEWS.map((item) => <Link key={item.key} href={href({ ver: item.key })}><div className="metric"><div className="m-label">{item.label}</div><div className="m-value">{formatCents(totals[item.key].cents)}</div><div className="m-note">{totals[item.key].count} parcela(s)</div></div></Link>)}</div>
    <div className="card"><div className="toolbar"><nav className="tabs" aria-label="Situação das parcelas">{VIEWS.map((item) => <Link className={`tab${item.key === view.key ? " active" : ""}`} key={item.key} href={href({ ver: item.key })}>{item.label} <span className="t-count">{totals[item.key].count}</span></Link>)}</nav></div>
      <form action="/operador/financeiro/recebimentos" method="get" className="toolbar"><input type="hidden" name="ver" value={view.key} /><label className="field">Loja<select className="select" name="loja" defaultValue={store}><option value="">Todas as lojas</option>{(stores ?? []).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label className="field">Cliente ou protocolo<input className="input" type="search" name="q" defaultValue={search} maxLength={100} /></label><label className="field">De<input className="input" type="date" name="de" defaultValue={period.from} /></label><label className="field">Até<input className="input" type="date" name="ate" defaultValue={period.to} /></label><button type="submit" className="btn btn-primary">Filtrar</button>{(store || period.from || period.to || search) && <Link className="btn" href={view.key === VIEWS[0].key ? "/operador/financeiro/recebimentos" : `/operador/financeiro/recebimentos?ver=${view.key}`}>Limpar</Link>}</form>
      {(summaryError || listError) && <div className="card-pad"><p className="muted">Não foi possível carregar as parcelas. Atualize para tentar novamente.</p></div>}
      {rows.length === 0 && !listError ? <div className="empty"><h3>{view.empty}</h3><p>{store ? "Mude a loja para ver as demais." : "Não há parcelas neste recorte."}</p></div> : rows.length > 0 && <div className="table-wrap"><table className="tbl"><thead><tr><th>Cliente</th><th>Loja</th><th>Parcela</th><th>Vencimento</th><th className="r">Valor</th>{view.key === "pagos" && <th>Forma</th>}<th>Situação</th></tr></thead><tbody>{rows.map((row) => { const sale = sales.get(row.sale_id); const late = row.status !== "paid" && row.due_on < today; return <tr key={row.id}><td><div className="cell-main">{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : "Cliente"}</div><div className="cell-sub">{sale?.protocol ?? ""}</div></td><td>{storeName.get(row.store_id) ?? "Loja"}</td><td>{row.installment_number} / {sale?.installmentCount ?? "—"}</td><td>{formatDay(row.due_on)}</td><td className="r money">{formatCents(row.amount_cents)}</td>{view.key === "pagos" && <td>{PAID_METHOD_LABELS[(row.paid_method ?? "other") as keyof typeof PAID_METHOD_LABELS] ?? PAID_METHOD_LABELS.other}</td>}<td><span className={`badge ${row.status === "paid" ? "b-green" : late ? "b-red" : "b-blue"}`}>{row.status === "paid" ? "Paga" : late ? "Em atraso" : "A vencer"}</span></td></tr>; })}</tbody></table><div className="card-pad small muted">Mostrando {rows.length} parcelas com os filtros atuais.</div></div>}
    </div>
    <div className="grid-main-side"><div className="card"><div className="card-pad"><h2 className="section-title">Previsão por mês</h2><div className="section-sub">Parcelas a vencer; o mês atual conta a partir de hoje.</div></div><div className="table-wrap"><table className="tbl"><thead><tr><th>Mês</th><th>Parcelas</th><th className="r">Valor</th><th /></tr></thead><tbody>{forecast.map((month) => <tr key={month.label}><td><Link href={`/operador/financeiro/recebimentos?${new URLSearchParams({ ...(store ? { loja: store } : {}), de: month.from, ate: month.to })}`}>{month.label}</Link></td><td>{month.count}</td><td className="r money">{formatCents(month.cents)}</td><td><span className="bar-track"><span className="bar-fill" style={{ width: `${Math.round(month.cents / forecastMax * 100)}%` }} /></span></td></tr>)}</tbody></table></div></div><div className="card card-pad"><h2 className="section-title">Resumo por loja</h2><div className="section-sub">Ordenado pelo valor em atraso</div>{byStore.length ? <div className="table-wrap"><table className="tbl"><tbody>{byStore.map((row) => <tr key={row.id}><td><Link href={href({ loja: row.id })}>{row.name}</Link></td><td className="r money">{formatCents(row.totals.proximos.cents)}</td><td className="r">{row.totals.atrasados.cents ? <span className="badge b-red">{formatCents(row.totals.atrasados.cents)}</span> : formatCents(0)}</td></tr>)}</tbody></table></div> : <p className="muted">Escolha uma loja ou carregue o resumo da rede.</p>}</div></div>
    <div className="toolbar"><span className="muted">Página {current} · {total} parcela(s)</span><span style={{ flex: 1 }} />{current > 1 && <Link className="btn btn-sm" href={href({ pagina: current - 1 })}>Anterior</Link>}{rows.length === 50 && <Link className="btn btn-sm" href={href({ pagina: current + 1 })}>Próxima</Link>}</div>
  </>;
}
