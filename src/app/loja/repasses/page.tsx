import { queryText } from "@/lib/ui/search-params.mjs";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import Link from "next/link";
import "./repasses.css";
import { CheckCircle2, Clock3, Download, Landmark, Search } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { PAYOUT_FILTERS, loadStorePayoutPage, readPayoutFilters, type PayoutFilterParams } from "@/lib/queries/payouts";
import { requireStoreCan } from "@/lib/store/context";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime, payoutSourceLabel } from "@/lib/ui/labels";

export default async function StorePayoutsPage({ searchParams }: { searchParams: Promise<PayoutFilterParams & { q?: string; pagina?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const params = await searchParams;
  const filters = readPayoutFilters(params);
  const rawQuery = queryText(params.q);
  const [{ data: store, error: storeError }, { data: summaryRows, error: summaryError }, payoutPage] = await Promise.all([
    client.from("stores").select("payout_method, payout_destination").eq("id", storeId).maybeSingle(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    loadStorePayoutPage(client, filters, storeListPage(params.pagina), rawQuery),
  ]);
  const { rows: payouts, count: resultCount, page } = payoutPage;
  const error = Boolean(payoutPage.error), customerError = error;
  const exportSearch = new URLSearchParams();
  if (filters.status.key !== "todos") exportSearch.set("filtro", filters.status.key);
  if (filters.source.key !== "todas") exportSearch.set("origem", filters.source.key);
  if (filters.from) exportSearch.set("de", filters.from);
  if (filters.to) exportSearch.set("ate", filters.to);
  if (rawQuery) exportSearch.set("q", rawQuery);
  const link = (overrides: Record<string, string>) => {
    const query = new URLSearchParams(exportSearch);
    for (const [key, value] of Object.entries(overrides)) { if (value) query.set(key, value); else query.delete(key); }
    return query.size ? `/loja/repasses?${query}` : "/loja/repasses";
  };
  const activeFilters = [
    ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, href: link({ q: "" }) }] : []),
    ...(filters.status.key !== "todos" ? [{ label: filters.status.label, href: link({ filtro: "" }) }] : []),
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
  const sales = new Map(payouts.filter(row => row.application_id).map(row => [row.sale_id, { applicationId: row.application_id!, customerName: row.customer_name ?? "Cliente", protocol: row.protocol ?? "" }]));
  const byCustomer = payoutPage.by_customer;
  const filterCents = payoutPage.amount_cents, filterCount = resultCount;
  const perCustomer = byCustomer.map((row) => ({ name: row.customer_name, applicationId: row.application_id, cents: Number(row.amount_cents), count: Number(row.payout_count) }));
  return <div className="page-content store-list-page store-payouts ob-page rp-page">
    <header className="ob-hello"><div><p>Antecipações das vendas</p><h1>Recebimentos</h1></div>
      <div className="ob-acts"><a className="ob-btn" href="/loja/repasses/ofx"><Download size={15} aria-hidden /> Extrato OFX</a><a className="ob-btn is-dark" href={`/loja/repasses/exportar${exportSearch.size ? `?${exportSearch}` : ""}`}><span className="ob-btn-icon"><Download size={14} aria-hidden /></span> Exportar CSV</a></div></header>
    {!storeError && !store?.payout_method && <div className="info-banner" role="status"><strong>Falta a conta de recebimento da loja.</strong> A CredMaisPay só envia as antecipações depois de cadastrar a conta (chave Pix da loja). Envie a chave pelo suporte. <Link className="font-bold underline" href="/loja/suporte">Falar com a CredMaisPay</Link></div>}
    <section className="rp-hero ob-card" aria-label="Resumo de todas as antecipações">
      <div className="rp-money"><h2><Clock3 size={14} aria-hidden /> Quanto vou receber</h2><strong className="rp-big">{summaryError ? "—" : formatCents(total(["awaiting_approval", "pending", "processing"]))}</strong><p>{summaryError ? "Consulta indisponível" : `${count(["awaiting_approval"]) ? `${count(["awaiting_approval"])} aguardando aprovação · ` : ""}${count(["pending", "processing"])} liberada(s), Pix em até 24 h${count(["failed"]) ? ` · ${count(["failed"])} em revisão` : ""}`}</p></div>
      <dl className="rp-facts">
        <div><dt><CheckCircle2 size={14} aria-hidden /> Já antecipado</dt><dd>{summaryError ? "—" : formatCents(total(["completed"]))}</dd><small>{summaryError ? "" : `${count(["completed"])} concluída(s)`}</small></div>
        <div><dt><Landmark size={14} aria-hidden /> Conta de recebimento</dt><dd>{storeError ? "—" : store?.payout_method === "pix" ? "Pix" : store?.payout_method === "transfer" ? "Conta CredMaisPay" : "Pendente"}</dd><small>{storeError ? "Conta indisponível" : store?.payout_destination ? `${maskDestination(store.payout_destination)} · trocar com a CredMaisPay` : "Cadastro feito pela CredMaisPay"}</small><small><Link className="font-bold underline" href="/loja/suporte">Falar com a CredMaisPay</Link></small></div>
      </dl>
      {!error && payouts.length > 0 && <ol className="rp-timeline om-stagger" aria-label="Últimas antecipações">{payouts.slice(0, 5).map((payout) => {
        const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
        return <li key={payout.id} className={payout.status === "completed" ? "is-done" : payout.status === "failed" ? "is-bad" : "is-wait"}><i aria-hidden /><span><strong>{formatCents(payout.amount_cents)}</strong><small>{payout.status === "failed" ? "Em revisão" : status.label} · {formatDateTime(payout.completed_at ?? payout.created_at)}</small></span></li>;
      })}</ol>}
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Histórico de antecipações</h2><p>{customerError ? "Total do filtro indisponível" : `${filterCount} antecipação(ões) no filtro · ${formatCents(filterCents)}`} · 50 por página</p></div><a className="button-secondary" href={`/loja/repasses/exportar${exportSearch.size ? `?${exportSearch}` : ""}`}><Download size={14} /> Exportar CSV</a></div>
      <nav className="chip-row px-4" aria-label="Períodos">
        <Link className="filter-chip" href="/loja/repasses" aria-current={!filtering ? "true" : undefined}>Todos</Link>
        <Link className="filter-chip" href={link({ de: monthStart, ate: today })} aria-current={filters.from === monthStart && filters.to === today ? "true" : undefined}>Este mês</Link>
        <Link className="filter-chip" href={link({ de: lastMonthStart, ate: lastMonthEnd })} aria-current={filters.from === lastMonthStart && filters.to === lastMonthEnd ? "true" : undefined}>Mês passado</Link>
        <Link className="filter-chip" href={link({ filtro: "receber" })} aria-current={filters.status.key === "receber" ? "true" : undefined}>Aguardando envio</Link>
      </nav>
      <form method="get" className="search-form payout-filters" role="search"><div className="store-filter-grid w-full">
        <label className="store-filter-field" htmlFor="payout-search">Cliente, CPF ou protocolo<input id="payout-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF ou protocolo…" /></label>
        <label className="store-filter-field" htmlFor="payout-status">Situação<select id="payout-status" name="filtro" defaultValue={filters.status.key}>{PAYOUT_FILTERS.status.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <label className="store-filter-field" htmlFor="payout-source">Origem<select id="payout-source" name="origem" defaultValue={filters.source.key}>{PAYOUT_FILTERS.source.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <label className="store-filter-field" htmlFor="payout-from">Gerado a partir de<input id="payout-from" name="de" type="date" defaultValue={filters.from ?? ""} max={filters.to} /></label>
        <label className="store-filter-field" htmlFor="payout-to">Gerado até<input id="payout-to" name="ate" type="date" defaultValue={filters.to ?? ""} min={filters.from} /></label>
        <button className="button-secondary" type="submit"><Search size={16} aria-hidden /> Filtrar</button>
      </div></form>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/repasses" />
      {filters.from && filters.to && filters.from > filters.to && <ErrorNote>A data inicial é maior que a final. Ajuste o período ou limpe os filtros.</ErrorNote>}
      {!error && <StoreResultSummary page={page} count={payouts.length} total={resultCount} />}
      <p className="payout-export-context">CSV: {filters.from || filters.to ? `gerados de ${filters.from ?? "qualquer data"} até ${filters.to ?? "qualquer data"}` : "todos os períodos"} · {filters.status.label} · {filters.source.label}{rawQuery ? ` · busca: “${rawQuery}”` : ""}. Até 10.000 registros.</p>
      {(error || summaryError || storeError) && <ErrorNote retry>{"Alguns dados das antecipações não puderam ser consultados. Tente novamente."}</ErrorNote>}
      {!error && payouts.length === 0 && (filtering
        ? <div className="empty-state"><p>Nenhuma antecipação neste filtro.</p><Link className="button-secondary mt-3" href="/loja/repasses">Ver todas as antecipações</Link></div>
        : <div className="empty-state"><p>Nenhuma antecipação ainda. Ela aparece quando a venda é concluída (contrato aceito e entrada paga), e a CredMaisPay envia o valor para a conta da loja.</p><Link className="button-secondary mt-3" href="/loja/ajuda">Como funciona a antecipação</Link></div>)}
      {payouts.length > 0 && <ul className="store-financial-cards" aria-label="Antecipações no filtro">{payouts.map((payout) => {
        const sale = sales.get(payout.sale_id);
        const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
        return <li key={payout.id}>
          <div className="store-financial-card-heading"><div>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{payoutSourceLabel(payout.source, payout.installment_number)}</small></div><strong className="store-financial-amount">{formatCents(payout.amount_cents)}</strong></div>
          <span className={`status-pill ${payout.status === "failed" ? "status-review" : status.tone}`}>{payout.status === "failed" ? "Em revisão" : status.label}</span>
          {payout.status === "failed" && <p>A CredMaisPay está verificando o envio.</p>}
          {payout.status === "awaiting_approval" && !store?.payout_method && <p>Aguardando a conta de recebimento da loja. <Link className="font-bold underline" href="/loja/suporte">Enviar chave Pix</Link></p>}
          <p>Gerado em {formatDateTime(payout.created_at)}</p>
          <details><summary className="disclosure-button">Detalhes da antecipação</summary><dl>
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
            <td>{payoutSourceLabel(payout.source, payout.installment_number)}</td>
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
    {!error && <ListPagination page={page} count={resultCount} pageSize={50} href={next => link({ pagina: String(next) })} label="Páginas das antecipações" />}
    <div className="settings-columns mt-3">
      <section className="panel">
        <div className="panel-header"><div><h2>Por cliente</h2><p>Os 10 clientes que mais geraram antecipação no filtro acima</p></div></div>
        {customerError ? <ErrorNote retry>Não foi possível consultar os totais por cliente.</ErrorNote> : perCustomer.length === 0 ? <p className="empty-state">Nenhuma antecipação.</p> : <ul className="ranking-list px-3 pb-3">{perCustomer.map((row, index) => <li key={`${row.name}-${row.applicationId ?? index}`}><span>{index + 1}</span>{row.applicationId ? <Link href={`/loja/solicitacoes/${row.applicationId}`}>{row.name}</Link> : <span>{row.name}</span>}<strong>{formatCents(row.cents)} · {row.count}</strong></li>)}</ul>}
      </section>
    </div>
    <p className="page-footnote">A CredMaisPay fica com o acréscimo das parcelas e com a comissão sobre o valor do produto. A cada venda concluída, a loja recebe o valor da venda menos a comissão, de uma vez, por Pix, em até 24 horas; a cobrança das parcelas fica com a CredMaisPay. “Liberado, aguardando envio” é o que já foi aprovado e a CredMaisPay ainda vai enviar para a sua conta.</p>
  </div>;
}

function maskDestination(value: string) {
  return value.length <= 6 ? value : `${value.slice(0, 3)}…${value.slice(-3)}`;
}
