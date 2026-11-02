import Link from "next/link";
import { CalendarClock, CheckCircle2, Clock3, Download, Landmark, Search } from "lucide-react";
import { ErrorNote, Metric } from "@/components/ui";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { PAYOUT_FILTERS, loadStorePayouts, readPayoutFilters, type PayoutFilterParams } from "@/lib/queries/payouts";
import { requireStoreCan } from "@/lib/store/context";
import { PAYOUT_STATUS, formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

export default async function StorePayoutsPage({ searchParams }: { searchParams: Promise<PayoutFilterParams & { q?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const params = await searchParams;
  const filters = readPayoutFilters(params);
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const [{ data: store }, { data: summaryRows, error: summaryError }, { rows: filtered, error }, { data: forecastRows }] = await Promise.all([
    client.from("stores").select("payout_method, payout_destination").eq("id", storeId).maybeSingle(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    loadStorePayouts(client, storeId, filters, 500),
    client.rpc("store_expected_payout", { p_store_id: storeId }),
  ]);
  const forecast = ((forecastRows ?? []) as { expected_cents: number; open_installments: number; next_due_on: string | null }[])[0];
  const exportSearch = new URLSearchParams();
  if (filters.status.key !== "todos") exportSearch.set("status", filters.status.key);
  if (filters.source.key !== "todas") exportSearch.set("origem", filters.source.key);
  if (filters.from) exportSearch.set("de", filters.from);
  if (filters.to) exportSearch.set("ate", filters.to);
  const filtering = exportSearch.size > 0 || Boolean(rawQuery);
  // Aggregated in the database: responses are capped at max_rows.
  const summary = (summaryRows ?? []) as { status: string; payout_count: number; amount_cents: number }[];
  const total = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const count = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.payout_count), 0);
  const [sales, { data: installments }] = await Promise.all([
    loadSaleContexts(client, filtered.map((payout) => payout.sale_id)),
    selectByIds<{ id: string; installment_number: number }>(client, "installments", "id, installment_number", filtered.flatMap((payout) => payout.installment_id ? [payout.installment_id] : [])),
  ]);
  // Customer/protocol search over the filtered rows (up to 500); the CSV export has no such limit.
  const payouts = q ? filtered.filter((payout) => {
    const sale = sales.get(payout.sale_id);
    return [sale?.customerName, sale?.protocol].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q));
  }) : filtered;
  const listedTotal = payouts.reduce((sum, payout) => sum + Number(payout.amount_cents), 0);
  const installmentNumber = new Map(installments.map((item) => [item.id, item.installment_number]));
  // Totals per customer in the listed payouts.
  const perCustomer = [...payouts.reduce((map, payout) => {
    const sale = sales.get(payout.sale_id);
    const key = sale?.customerName ?? "Cliente";
    const current = map.get(key) ?? { name: key, applicationId: sale?.applicationId, cents: 0, count: 0 };
    current.cents += Number(payout.amount_cents); current.count += 1;
    return map.set(key, current);
  }, new Map<string, { name: string; applicationId?: string; cents: number; count: number }>()).values()].sort((a, b) => b.cents - a.cents).slice(0, 10);
  // Monthly forecast: the expected amount split by the due month of the open installments (estimate).
  const { data: openInstallments } = await client.from("installments").select("amount_cents, due_on").eq("store_id", storeId).not("status", "in", "(paid,cancelled)").order("due_on").limit(5000);
  const openTotal = (openInstallments ?? []).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const expected = Number(forecast?.expected_cents ?? 0);
  const byMonth = [...(openInstallments ?? []).reduce((map, row) => map.set(row.due_on.slice(0, 7), (map.get(row.due_on.slice(0, 7)) ?? 0) + Number(row.amount_cents)), new Map<string, number>()).entries()].slice(0, 12)
    .map(([month, cents]) => ({ month, cents: openTotal ? Math.round(expected * cents / openTotal) : 0 }));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Repasses</h1><p>Valores que a CredMaisPay repassa à loja conforme os clientes pagam a entrada e as parcelas.</p></div></div>
    {!store?.payout_method && <div className="info-banner" role="status">A conta de recebimento da loja ainda não foi cadastrada pela CredMaisPay. Os repasses ficam aguardando até o cadastro.</div>}

    <section className="metric-grid" aria-label="Resumo dos repasses">
      <Metric label="A receber" value={formatCents(total(["pending", "processing", "failed"]))} note={`${count(["pending", "processing", "failed"])} repasse(s) em andamento`} icon={<Clock3 size={16} />} accent />
      <Metric label="Já repassado" value={formatCents(total(["completed"]))} note={`${count(["completed"])} repasse(s) concluído(s)`} icon={<CheckCircle2 size={16} />} />
      <Metric label="Previsto" value={formatCents(Number(forecast?.expected_cents ?? 0))} note={Number(forecast?.open_installments ?? 0) > 0 ? `${forecast!.open_installments} parcela(s) a pagar${forecast?.next_due_on ? ` · próxima em ${formatDay(forecast.next_due_on)}` : ""}` : "nenhuma parcela em aberto"} icon={<CalendarClock size={16} />} />
      <Metric label="Conta de recebimento" value={store?.payout_method === "pix" ? "Pix" : store?.payout_method === "transfer" ? "Conta CredMaisPay" : "Pendente"} note={store?.payout_destination ? maskDestination(store.payout_destination) : "cadastro feito pela CredMaisPay"} icon={<Landmark size={16} />} />
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Histórico de repasses</h2><p>{filtering ? `${payouts.length} repasse(s) no filtro · ${formatCents(listedTotal)}` : "Até 500 repasses mais recentes"}</p></div><a className="button-secondary" href={`/loja/repasses/exportar${exportSearch.size ? `?${exportSearch}` : ""}`}><Download size={14} /> Exportar CSV</a></div>
      <form method="get" className="search-form payout-filters" role="search">
        <label className="screen-reader-only" htmlFor="payout-search">Buscar cliente ou protocolo</label>
        <input id="payout-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente ou protocolo" />
        <label className="screen-reader-only" htmlFor="payout-status">Situação</label>
        <select id="payout-status" name="status" defaultValue={filters.status.key}>{PAYOUT_FILTERS.status.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
        <label className="screen-reader-only" htmlFor="payout-source">Origem</label>
        <select id="payout-source" name="origem" defaultValue={filters.source.key}>{PAYOUT_FILTERS.source.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
        <label className="screen-reader-only" htmlFor="payout-from">Gerado a partir de</label>
        <input id="payout-from" name="de" type="date" defaultValue={filters.from ?? ""} title="Gerado a partir de" />
        <label className="screen-reader-only" htmlFor="payout-to">Gerado até</label>
        <input id="payout-to" name="ate" type="date" defaultValue={filters.to ?? ""} title="Gerado até" />
        <button className="button-secondary" type="submit"><Search size={14} /> Filtrar</button>
        {filtering && <Link className="button-secondary" href="/loja/repasses">Limpar</Link>}
      </form>
      {(error || summaryError) && <ErrorNote>Não foi possível carregar os repasses.</ErrorNote>}
      {!error && payouts.length === 0 && <p className="empty-state">{filtering ? "Nenhum repasse neste filtro." : "Nenhum repasse ainda. Eles aparecem quando o cliente paga a entrada ou uma parcela."}</p>}
      {payouts.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]">
        <thead><tr><th>Cliente / protocolo</th><th>Origem</th><th>Valor bruto</th><th>Comissão CredMaisPay</th><th>Valor repassado</th><th>Situação</th><th>Gerado em</th><th>Concluído em</th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          return <tr key={payout.id}>
            <td>{sale ? <a href={`/loja/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</a> : <strong className="block">Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Parcela de acordo" : `Parcela ${installmentNumber.get(payout.installment_id ?? "") ?? ""}`}</td>
            <td>{formatCents(Number(payout.gross_cents))}</td>
            <td className="text-muted">− {formatCents(Number(payout.commission_cents))}</td>
            <td className="font-bold">{formatCents(payout.amount_cents)}</td>
            <td>{payout.status === "failed" ? <><span className="status-pill status-review">Em revisão</span><small>a CredMaisPay está verificando o envio</small></> : <span className={`status-pill ${status.tone}`}>{status.label}</span>}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td className="text-muted">{payout.completed_at ? formatDateTime(payout.completed_at) : "—"}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
    <div className="settings-columns mt-3">
      <section className="panel">
        <div className="panel-header"><div><h2>Previsão por mês</h2><p>Estimativa do que a loja recebe se os clientes pagarem em dia</p></div></div>
        {byMonth.length === 0 ? <p className="empty-state">Nenhuma parcela em aberto.</p> : <ul className="due-list">{byMonth.map((row) => <li key={row.month}><span className="due-date">{new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month}-15T12:00:00Z`)).replace(".", "")}</span><span className="min-w-0"><strong>{new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${row.month}-15T12:00:00Z`))}</strong></span><strong>{formatCents(row.cents)}</strong></li>)}</ul>}
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>Por cliente</h2><p>Repassado nos registros listados acima</p></div></div>
        {perCustomer.length === 0 ? <p className="empty-state">Nenhum repasse.</p> : <ul className="ranking-list px-3 pb-3">{perCustomer.map((row, index) => <li key={row.name}><span>{index + 1}</span>{row.applicationId ? <a href={`/loja/solicitacoes/${row.applicationId}`}>{row.name}</a> : <a>{row.name}</a>}<strong>{formatCents(row.cents)} · {row.count}</strong></li>)}</ul>}
      </section>
    </div>
    <p className="page-footnote">A CredMaisPay fica com o acréscimo das parcelas e com a comissão sobre o valor do produto, descontada proporcionalmente em cada repasse. A loja recebe a entrada e o valor da venda sem acréscimo, menos a comissão, conforme o cliente paga. “Previsto” é o que falta receber das parcelas e entradas ainda não pagas; só vira repasse quando o cliente paga.</p>
  </div>;
}

function maskDestination(value: string) {
  return value.length <= 6 ? value : `${value.slice(0, 3)}…${value.slice(-3)}`;
}
