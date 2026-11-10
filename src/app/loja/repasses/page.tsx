import { queryText } from "@/lib/ui/search-params.mjs";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import Link from "next/link";
import { CheckCircle2, Clock3, Download, Landmark, Search } from "lucide-react";
import { ErrorNote, Metric } from "@/components/ui";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { PAYOUT_FILTERS, findPayoutSaleIds, loadStorePayouts, readPayoutFilters, type PayoutFilterParams } from "@/lib/queries/payouts";
import { requireStoreCan } from "@/lib/store/context";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime } from "@/lib/ui/labels";

export default async function StorePayoutsPage({ searchParams }: { searchParams: Promise<PayoutFilterParams & { q?: string; pagina?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const params = await searchParams;
  const filters = readPayoutFilters(params);
  const rawQuery = queryText(params.q);
  // Customer/protocol search resolved to sale ids in the database, so it covers every payout.
  const saleIds = rawQuery ? await findPayoutSaleIds(client, storeId, rawQuery) : null;
  const [{ data: store, error: storeError }, { data: summaryRows, error: summaryError }, { rows: allPayouts, error }, { data: customerRows, error: customerError }] = await Promise.all([
    client.from("stores").select("payout_method, payout_destination").eq("id", storeId).maybeSingle(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    loadStorePayouts(client, storeId, filters, 500, saleIds),
    // Totals of the whole filter and the top customers, summed in the database.
    saleIds && !saleIds.length ? Promise.resolve({ data: [], error: null }) : client.rpc("store_payout_by_customer", {
      p_store_id: storeId, p_statuses: filters.status.statuses ? [...filters.status.statuses] : null, p_source: filters.source.source,
      p_from: filters.from ?? null, p_to: filters.to ?? null, p_sale_ids: saleIds,
    }),
  ]);
  const exportSearch = new URLSearchParams();
  if (filters.status.key !== "todos") exportSearch.set("status", filters.status.key);
  if (filters.source.key !== "todas") exportSearch.set("origem", filters.source.key);
  if (filters.from) exportSearch.set("de", filters.from);
  if (filters.to) exportSearch.set("ate", filters.to);
  if (rawQuery) exportSearch.set("q", rawQuery);
  const link = (overrides: Record<string, string>) => {
    const query = new URLSearchParams(exportSearch);
    for (const [key, value] of Object.entries(overrides)) { if (value) query.set(key, value); else query.delete(key); }
    return query.size ? `/loja/repasses?${query}` : "/loja/repasses";
  };
  const PAGE = 50;
  const pages = Math.max(1, Math.ceil(allPayouts.length / PAGE));
  const page = Math.min(pages, storeListPage(params.pagina));
  const payouts = allPayouts.slice((page - 1) * PAGE, page * PAGE);
  const activeFilters = [
    ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, href: link({ q: "" }) }] : []),
    ...(filters.status.key !== "todos" ? [{ label: filters.status.label, href: link({ status: "" }) }] : []),
    ...(filters.source.key !== "todas" ? [{ label: filters.source.label, href: link({ origem: "" }) }] : []),
    ...(filters.from ? [{ label: `Desde ${filters.from}`, href: link({ de: "" }) }] : []),
    ...(filters.to ? [{ label: `Até ${filters.to}`, href: link({ ate: "" }) }] : []),
  ];
  const filtering = exportSearch.size > 0 || Boolean(rawQuery);
  // Quick periods for the most common questions ("quanto recebi este mês?").
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = new Date(Date.parse(`${monthStart}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const lastMonthStart = `${lastMonthEnd.slice(0, 7)}-01`;
  // Aggregated in the database: responses are capped at max_rows.
  const summary = (summaryRows ?? []) as { status: string; payout_count: number; amount_cents: number }[];
  const total = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const count = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.payout_count), 0);
  const [sales, { data: installments }] = await Promise.all([
    loadSaleContexts(client, payouts.map((payout) => payout.sale_id)),
    selectByIds<{ id: string; installment_number: number }>(client, "installments", "id, installment_number", payouts.flatMap((payout) => payout.installment_id ? [payout.installment_id] : [])),
  ]);
  const byCustomer = (customerRows ?? []) as { customer_name: string; application_id: string | null; amount_cents: number; payout_count: number; filter_cents: number; filter_count: number }[];
  const filterCents = Number(byCustomer[0]?.filter_cents ?? 0), filterCount = Number(byCustomer[0]?.filter_count ?? 0);
  const installmentNumber = new Map(installments.map((item) => [item.id, item.installment_number]));
  const perCustomer = byCustomer.map((row) => ({ name: row.customer_name, applicationId: row.application_id, cents: Number(row.amount_cents), count: Number(row.payout_count) }));
  return <div className="page-content store-list-page store-payouts">
    <div className="page-heading"><div><p className="eyebrow">Financeiro</p><h1>Repassado</h1><p>Valores que a CredMaisPay repassa à loja conforme os clientes pagam a entrada e as parcelas.</p></div></div>
    {!storeError && !store?.payout_method && <div className="info-banner" role="status">A conta de recebimento da loja ainda não foi cadastrada pela CredMaisPay. Os repasses ficam aguardando até o cadastro.</div>}

    <p className="page-footnote !mt-0">Resumo de todos os repasses da loja. Os filtros abaixo se aplicam ao histórico e ao CSV.</p>
    <section className="metric-grid" aria-label="Resumo de todos os repasses">
      <Metric label="Liberado, aguardando envio" value={summaryError ? "—" : formatCents(total(["pending", "processing"]))} note={summaryError ? "Consulta indisponível" : `${count(["pending", "processing"])} repasse(s) a receber (filtro “A receber”)${count(["failed"]) ? ` · ${count(["failed"])} em revisão` : ""}`} icon={<Clock3 size={16} />} />
      <Metric label="Já repassado" value={summaryError ? "—" : formatCents(total(["completed"]))} note={summaryError ? "Consulta indisponível" : `${count(["completed"])} repasse(s) concluído(s)`} icon={<CheckCircle2 size={16} />} />
      <Metric label="Conta de recebimento" value={storeError ? "—" : store?.payout_method === "pix" ? "Pix" : store?.payout_method === "transfer" ? "Conta CredMaisPay" : "Pendente"} note={storeError ? "Conta indisponível para consulta" : store?.payout_destination ? `${maskDestination(store.payout_destination)} · para trocar, fale com a CredMaisPay` : "cadastro feito pela CredMaisPay"} icon={<Landmark size={16} />} href="/loja/suporte" />
    </section>
    <p className="mb-3"><Link className="button-secondary" href="/loja/recebiveis">Ver quanto vou receber nos próximos meses</Link></p>

    <section className="panel">
      <div className="panel-header"><div><h2>Histórico de repasses</h2><p>{customerError ? "Total do filtro indisponível" : `${filterCount} repasse(s) no filtro · ${formatCents(filterCents)}`} · até 500 registros carregados para consulta</p></div><a className="button-secondary" href={`/loja/repasses/exportar${exportSearch.size ? `?${exportSearch}` : ""}`}><Download size={14} /> Exportar CSV</a></div>
      <nav className="chip-row px-4" aria-label="Períodos">
        <Link className="filter-chip" href="/loja/repasses" aria-current={!filtering ? "true" : undefined}>Todos</Link>
        <Link className="filter-chip" href={link({ de: monthStart, ate: today })} aria-current={filters.from === monthStart && filters.to === today ? "true" : undefined}>Este mês</Link>
        <Link className="filter-chip" href={link({ de: lastMonthStart, ate: lastMonthEnd })} aria-current={filters.from === lastMonthStart && filters.to === lastMonthEnd ? "true" : undefined}>Mês passado</Link>
        <Link className="filter-chip" href={link({ status: "receber" })} aria-current={filters.status.key === "receber" ? "true" : undefined}>Aguardando envio</Link>
      </nav>
      <form method="get" className="search-form payout-filters" role="search"><div className="store-filter-grid w-full">
        <label className="store-filter-field" htmlFor="payout-search">Cliente, CPF ou protocolo<input id="payout-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF ou protocolo…" /></label>
        <label className="store-filter-field" htmlFor="payout-status">Situação<select id="payout-status" name="status" defaultValue={filters.status.key}>{PAYOUT_FILTERS.status.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <label className="store-filter-field" htmlFor="payout-source">Origem<select id="payout-source" name="origem" defaultValue={filters.source.key}>{PAYOUT_FILTERS.source.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <label className="store-filter-field" htmlFor="payout-from">Gerado a partir de<input id="payout-from" name="de" type="date" defaultValue={filters.from ?? ""} max={filters.to} /></label>
        <label className="store-filter-field" htmlFor="payout-to">Gerado até<input id="payout-to" name="ate" type="date" defaultValue={filters.to ?? ""} min={filters.from} /></label>
        <button className="button-secondary" type="submit"><Search size={16} aria-hidden /> Filtrar</button>
      </div></form>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/repasses" />
      {filters.from && filters.to && filters.from > filters.to && <ErrorNote>A data inicial é maior que a final. Ajuste o período ou limpe os filtros.</ErrorNote>}
      {!error && <StoreResultSummary page={page} count={payouts.length} total={allPayouts.length} />}
      {allPayouts.length === 500 && <p className="payout-export-context">Limite de 500 registros carregados. Refine o período para consultar outros repasses; o CSV exporta até 10.000.</p>}
      <p className="payout-export-context">CSV: {filters.from || filters.to ? `gerados de ${filters.from ?? "qualquer data"} até ${filters.to ?? "qualquer data"}` : "todos os períodos"} · {filters.status.label} · {filters.source.label}{rawQuery ? ` · busca: “${rawQuery}”` : ""}. Até 10.000 registros.</p>
      {(error || summaryError || storeError) && <ErrorNote retry>Alguns dados dos repasses não puderam ser consultados. Tente novamente.</ErrorNote>}
      {!error && payouts.length === 0 && (filtering
        ? <div className="empty-state"><p>Nenhum repasse neste filtro.</p><Link className="button-secondary mt-3" href="/loja/repasses">Ver todos os repasses</Link></div>
        : <div className="empty-state"><p>Nenhum repasse ainda. Eles aparecem quando o cliente paga a entrada ou uma parcela, e a CredMaisPay envia o valor para a conta da loja.</p><Link className="button-secondary mt-3" href="/loja/ajuda">Como funciona o repasse</Link></div>)}
      {payouts.length > 0 && <ul className="store-financial-cards" aria-label="Repasses no filtro">{payouts.map((payout) => {
        const sale = sales.get(payout.sale_id);
        const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
        return <li key={payout.id}>
          <div className="store-financial-card-heading"><div>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{payout.source === "entry" ? "Entrada" : payout.source === "agreement" ? "Parcela de acordo" : `Parcela ${installmentNumber.get(payout.installment_id ?? "") ?? ""}`}</small></div><strong className="store-financial-amount">{formatCents(payout.amount_cents)}</strong></div>
          <span className={`status-pill ${payout.status === "failed" ? "status-review" : status.tone}`}>{payout.status === "failed" ? "Em revisão" : status.label}</span>
          {payout.status === "failed" && <p>A CredMaisPay está verificando o envio.</p>}
          <p>Gerado em {formatDateTime(payout.created_at)}</p>
          <details><summary className="disclosure-button">Detalhes do repasse</summary><dl>
            <div><dt>Protocolo</dt><dd>{sale?.protocol ?? "—"}</dd></div>
            <div><dt>Valor pago pelo cliente</dt><dd>{formatCents(Number(payout.gross_cents))}</dd></div>
            <div><dt>Comissão CredMaisPay</dt><dd>− {formatCents(Number(payout.commission_cents))}</dd></div>
            <div><dt>Valor líquido da loja</dt><dd>{formatCents(payout.amount_cents)}</dd></div>
            <div><dt>Concluído em</dt><dd>{payout.completed_at ? formatDateTime(payout.completed_at) : "Ainda não concluído"}</dd></div>
          </dl></details>
          <div className="inline-actions">{sale && <Link className="button-secondary" href={`/loja/solicitacoes/${sale.applicationId}`}>Ver solicitação</Link>}{payout.status === "failed" && <Link className="button-secondary" href="/loja/suporte">Falar com a CredMaisPay</Link>}</div>
        </li>;
      })}</ul>}
      {payouts.length > 0 && <div className="store-financial-table overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]">
        <thead><tr><th>Cliente / protocolo</th><th>Origem</th><th>Valor pago pelo cliente</th><th>Comissão CredMaisPay</th><th>Valor repassado</th><th>Situação</th><th>Gerado em</th><th>Concluído em</th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          return <tr key={payout.id}>
            <td>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong className="block">Cliente</strong>}<small>{sale?.protocol}</small><small className="md:!hidden"><strong>{formatCents(payout.amount_cents)}</strong> · {payout.status === "failed" ? "Em revisão" : status.label}</small></td>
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
    {pages > 1 && <nav className="audit-pager" aria-label="Páginas dos repasses">{page > 1 ? <Link className="button-secondary" href={link({ pagina: String(page - 1) })}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={link({ pagina: String(page + 1) })}>Próxima</Link> : <span />}</nav>}
    <div className="settings-columns mt-3">
      <section className="panel">
        <div className="panel-header"><div><h2>Por cliente</h2><p>Os 10 clientes que mais geraram repasse no filtro acima</p></div></div>
        {customerError ? <ErrorNote retry>Não foi possível consultar os totais por cliente.</ErrorNote> : perCustomer.length === 0 ? <p className="empty-state">Nenhum repasse.</p> : <ul className="ranking-list px-3 pb-3">{perCustomer.map((row, index) => <li key={`${row.name}-${row.applicationId ?? index}`}><span>{index + 1}</span>{row.applicationId ? <Link href={`/loja/solicitacoes/${row.applicationId}`}>{row.name}</Link> : <span>{row.name}</span>}<strong>{formatCents(row.cents)} · {row.count}</strong></li>)}</ul>}
      </section>
    </div>
    <p className="page-footnote">A CredMaisPay fica com o acréscimo das parcelas e com a comissão sobre o valor do produto, descontada proporcionalmente em cada repasse. A loja recebe a entrada e o valor da venda sem acréscimo, menos a comissão, conforme o cliente paga. “Liberado, aguardando envio” é o que o cliente já pagou e a CredMaisPay ainda vai enviar para a sua conta.</p>
  </div>;
}

function maskDestination(value: string) {
  return value.length <= 6 ? value : `${value.slice(0, 3)}…${value.slice(-3)}`;
}
