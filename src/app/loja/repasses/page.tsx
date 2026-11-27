import { TableScroll } from "@/components/ui/data-table";
import { SearchForm } from "@/components/search-form";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeFilterDay, storeListPage } from "@/lib/store/list-filters";
import Link from "next/link";
import "./repasses.css";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { FinanceHeading, FinanceSummary } from "@/components/finance-workspace";
import { ActionMenu } from "@/components/action-menu";
import { PayoutSteps } from "@/components/store/payout-steps";
import { INSTALLMENTS_NOTE, advanceProgress } from "@/lib/store/advance-progress.mjs";
import { PullRefresh } from "@/components/store/pull-refresh";
import "@/components/store/store-extras.css";
import { ErrorNote } from "@/components/ui";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { selectAllPages } from "@/lib/queries/batch";
import { PAYOUT_FILTERS, loadStorePayoutPage, readPayoutFilters, type PayoutFilterParams, type PayoutRow } from "@/lib/queries/payouts";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime, formatDay, payoutSourceLabel } from "@/lib/ui/labels";

const DAY_MS = 86_400_000;
const planningColumns = "amount_cents, created_at, sales!store_payouts_sale_same_store(application_id)";

type PlanningRow = { amount_cents: number; created_at: string; sales?: { application_id: string } | { application_id: string }[] | null };
type LandedRow = { amount_cents: number; completed_at: string | null };
type PlanningBucket = { cents: number; count: number; firstGenerated: string; lastGenerated: string; applicationId?: string };
const brDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
const localDay = (iso: string) => brDay.format(new Date(iso));
function shiftMonth(month: string, step: number) {
  const date = new Date(`${month}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 7);
}
function planningApplicationId(row: PlanningRow) {
  return (Array.isArray(row.sales) ? row.sales[0] : row.sales)?.application_id;
}
function trackPlanningRow(byDay: Map<string, PlanningBucket>, day: string, row: PlanningRow) {
  const generated = localDay(row.created_at);
  const group = byDay.get(day);
  if (group) {
    group.count += 1;
    group.cents += Number(row.amount_cents);
    if (generated < group.firstGenerated) group.firstGenerated = generated;
    if (generated > group.lastGenerated) group.lastGenerated = generated;
  } else {
    byDay.set(day, { cents: Number(row.amount_cents), count: 1, firstGenerated: generated, lastGenerated: generated, applicationId: planningApplicationId(row) });
  }
}

export default async function StorePayoutsPage({ searchParams }: { searchParams: Promise<PayoutFilterParams & { pagina?: string; mes?: string; visao?: string; credito?: string; creditoPagina?: string; voltarDia?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStoreCan("repasses_ler");
  const canExport = storeCan(membership, "financeiro_exportar");
  const canDispute = storeCan(membership, "suporte_ler") && storeCan(membership, "suporte_editar");
  const payoutHelpHref = (id: string) => `/loja/suporte?novo=1&repasse=${id}${canDispute ? "&contestacao=1" : ""}#novo`;
  const params = await searchParams;
  const filters = readPayoutFilters(params);
  const now = new Date();
  const today = brDay.format(now);
  const maxMonth = brDay.format(new Date(now.getTime() + DAY_MS)).slice(0, 7);
  const weekly = params.visao === "semana";
  const requestedCreditDay = storeFilterDay(params.credito);
  const creditDay = requestedCreditDay && requestedCreditDay <= today ? requestedCreditDay : "";
  const selectedMonth = typeof params.mes === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(params.mes) && params.mes <= maxMonth && !params.mes.startsWith("0000") ? params.mes : today.slice(0, 7);
  const requestedReturnDay = storeFilterDay(params.voltarDia);
  const returnDay = requestedReturnDay && requestedReturnDay <= today ? requestedReturnDay : "";
  const financeDay = creditDay || returnDay;
  const month = creditDay ? creditDay.slice(0, 7) : selectedMonth;
  const monthFrom = new Date(`${month}-01T00:00:00-03:00`).toISOString(), monthTo = new Date(`${shiftMonth(month, 1)}-01T00:00:00-03:00`).toISOString();
  const creditFrom = creditDay ? new Date(`${creditDay}T00:00:00-03:00`).toISOString() : "";
  const creditTo = creditFrom ? new Date(Date.parse(creditFrom) + DAY_MS).toISOString() : "";
  const [{ data: store, error: storeError }, { data: summaryRows, error: summaryError }, payoutPage, { data: landedRows, error: landedError }, { data: openRows, error: openError }, { data: awaitingRows, error: awaitingError }, creditResult] = await Promise.all([
    client.rpc("store_payout_account", { p_store_id: storeId }).maybeSingle<{ payout_method: string | null; payout_destination: string | null }>(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    loadStorePayoutPage(client, filters, storeListPage(params.pagina)),
    selectAllPages<LandedRow>((from, to) => client.from("store_payouts").select("amount_cents, completed_at").eq("store_id", storeId)
      .eq("status", "completed").gte("completed_at", monthFrom).lt("completed_at", monthTo).order("id").range(from, to), Infinity),
    selectAllPages<PlanningRow & { approved_at: string | null }>((from, to) => client.from("store_payouts").select(`${planningColumns}, approved_at`).eq("store_id", storeId)
      .in("status", ["pending", "processing"]).order("id").range(from, to), Infinity),
    selectAllPages<PlanningRow>((from, to) => client.from("store_payouts").select(planningColumns).eq("store_id", storeId)
      .eq("status", "awaiting_approval").gte("created_at", monthFrom).lt("created_at", monthTo).order("id").range(from, to), Infinity),
    creditDay ? selectAllPages<PlanningRow & LandedRow & { id: string }>((from, to) => client.from("store_payouts").select(`id, ${planningColumns}, completed_at`).eq("store_id", storeId)
      .eq("status", "completed").gte("completed_at", creditFrom).lt("completed_at", creditTo).order("completed_at").order("id").range(from, to), Infinity) : null,
  ]);
  const { rows: payouts, count: resultCount, page } = payoutPage;
  // Read the status metadata only for the visible records in the authorized unit.
  const completedIds = payouts.filter(row => row.status === "completed").map(row => row.id);
  const [history, receipts] = await Promise.all([
    payouts.length ? client.from("store_payouts").select("id, approved_at, processing_started_at, attempts, cancelled_at").eq("store_id", storeId).in("id", payouts.map((row) => row.id)) : { data: [], error: null },
    completedIds.length ? client.rpc("store_payout_receipt_ids", { p_ids: completedIds }) : { data: [], error: null },
  ]);
  const receiptIds = new Set((receipts.error || !Array.isArray(receipts.data) ? [] : receipts.data).map(row => row.payout_id));
  const receiptHref = (id: string) => `/loja/repasses/${id}/comprovante?unidade=${storeId}`;
  const historyById = new Map((history.data ?? []).map((row) => [row.id, row]));
  const historyIncomplete = Boolean(history.error || historyById.size !== payouts.length);
  const credits = creditResult && !creditResult.error ? creditResult.data : null;
  const creditsCents = credits?.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const creditPageSize = 10;
  const creditPage = Math.min(storeListPage(params.creditoPagina), Math.max(1, Math.ceil((credits?.length ?? 0) / creditPageSize)));
  const visibleCredits = credits?.slice((creditPage - 1) * creditPageSize, creditPage * creditPageSize) ?? [];
  const error = Boolean(payoutPage.error), customerError = error;
  const exportSearch = new URLSearchParams();
  if (filters.status.key !== "todos") exportSearch.set("filtro", filters.status.key);
  if (filters.source.key !== "todas") exportSearch.set("origem", filters.source.key);
  if (filters.from) exportSearch.set("de", filters.from);
  if (filters.to) exportSearch.set("ate", filters.to);
  if (filters.basis === "credito") exportSearch.set("base", filters.basis);
  if (filters.ref) exportSearch.set("ref", filters.ref);
  else if (filters.term) exportSearch.set("q", filters.term);
  const fileQuery = new URLSearchParams(exportSearch);
  fileQuery.set("unidade", storeId);
  const link = (overrides: Record<string, string>) => {
    const query = new URLSearchParams(exportSearch);
    if (month !== today.slice(0, 7)) query.set("mes", month);
    if (weekly) query.set("visao", "semana");
    if (creditDay) query.set("credito", creditDay);
    if (creditDay && creditPage > 1) query.set("creditoPagina", String(creditPage));
    if (returnDay) query.set("voltarDia", returnDay);
    for (const [key, value] of Object.entries(overrides)) { if (value) query.set(key, value); else query.delete(key); }
    return query.size ? `/loja/repasses?${query}` : "/loja/repasses";
  };
  const activeFilters = [
    ...(filters.term ? [{ label: filters.ref ? "Busca por documento" : `Busca: ${filters.term}`, href: link({ q: "", ref: "" }) }] : []),
    ...(filters.status.key !== "todos" ? [{ label: filters.status.label, href: link({ filtro: "" }) }] : []),
    ...(filters.source.key !== "todas" ? [{ label: filters.source.label, href: link({ origem: "" }) }] : []),
    ...(filters.from ? [{ label: `Desde ${filters.from}`, href: link({ de: "" }) }] : []),
    ...(filters.to ? [{ label: `Até ${filters.to}`, href: link({ ate: "" }) }] : []),
    ...(filters.basis === "credito" ? [{ label: "Data do crédito", href: link({ base: "" }) }] : []),
  ];
  const filtering = exportSearch.size > 0 || !filters.valid;
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = new Date(Date.parse(`${monthStart}T12:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
  const lastMonthStart = `${lastMonthEnd.slice(0, 7)}-01`;
  // Aggregated in the database: responses are capped at max_rows.
  const summaryUnavailable = Boolean(summaryError || !Array.isArray(summaryRows));
  const summary = (summaryRows ?? []) as { status: string; payout_count: number; amount_cents: number }[];
  const total = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const count = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.payout_count), 0);
  const sales = new Map(payouts.filter(row => row.application_id).map(row => [row.sale_id, { applicationId: row.application_id!, customerName: row.customer_name ?? "Cliente", protocol: row.protocol ?? "" }]));
  const byCustomer = payoutPage.by_customer;
  const filterCents = payoutPage.amount_cents, filterCount = resultCount;
  const perCustomer = byCustomer.map((row) => ({ name: row.customer_name, applicationId: row.application_id, cents: Number(row.amount_cents), count: Number(row.payout_count) }));
  const topCustomer = Math.max(1, ...perCustomer.map((row) => row.cents));
  const landedIncomplete = Boolean(landedError);
  const calendarError = Boolean(landedError || openError || awaitingError);
  const landed = new Map<string, number>();
  const expected = new Map<string, PlanningBucket>(), awaiting = new Map<string, PlanningBucket>();
  let undatedCents = 0;
  for (const row of landedRows ?? []) {
    if (!row.completed_at) continue;
    const day = localDay(row.completed_at);
    landed.set(day, (landed.get(day) ?? 0) + Number(row.amount_cents));
  }
  for (const row of awaitingRows ?? []) {
    const day = localDay(row.created_at);
    if (day.startsWith(month)) trackPlanningRow(awaiting, day, row);
  }
  // The date marks the end of the existing approval window.
  for (const row of openRows ?? []) {
    if (!row.approved_at) {
      if (localDay(row.created_at).startsWith(month)) undatedCents += Number(row.amount_cents);
      continue;
    }
    const day = localDay(new Date(Date.parse(row.approved_at) + DAY_MS).toISOString());
    if (day.startsWith(month)) trackPlanningRow(expected, day, row);
  }
  const firstWeekday = new Date(`${month}-01T12:00:00Z`).getUTCDay();
  const lastDay = new Date(Date.parse(monthTo) - DAY_MS).toISOString().slice(0, 10);
  const monthDays = Array.from({ length: Number(lastDay.slice(8)) }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
  const calendarWeeks = Array.from({ length: Math.ceil((firstWeekday + monthDays.length) / 7) }, (_, week) => Array.from({ length: 7 }, (_, weekdayIndex) => monthDays[week * 7 + weekdayIndex - firstWeekday] ?? null));
  const compact = (cents: number) => new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const landedTotal = [...landed.values()].reduce((sum, cents) => sum + cents, 0);
  const expectedTotal = [...expected.values()].reduce((sum, group) => sum + group.cents, 0);
  const awaitingTotal = [...awaiting.values()].reduce((sum, group) => sum + group.cents, 0);
  const hasPlanningDay = (day: string) => landed.has(day) || expected.has(day) || awaiting.has(day);
  const calendarDays = monthDays.filter(hasPlanningDay);
  const statusHref = (status = "") => `${link({ q: "", ref: "", filtro: status, origem: "", de: "", ate: "", base: "" })}#extrato`;
  const allRowsHref = statusHref();
  const creditHref = (day: string) => `${link({ credito: day, creditoPagina: "", pagina: page > 1 ? String(page) : "" })}#credito`;
  const planningHref = (group: PlanningBucket, status: string) => group.count === 1 && group.applicationId
    ? `/loja/solicitacoes/${group.applicationId}`
    : `${link({ q: "", ref: "", origem: "", filtro: status, de: group.firstGenerated, ate: group.lastGenerated, base: "", pagina: "" })}#extrato`;
  const dayBreakdown = (day: string) => {
    const pending = awaiting.get(day), approved = expected.get(day), confirmed = landed.get(day);
    return <li key={day} className="rp-plan-day">
      <time dateTime={day}>{formatDay(day)}</time>
      <div>
        {pending && <Link href={planningHref(pending, "aprovacao")}><strong>{formatCents(pending.cents)}</strong> gerados, em aprovação</Link>}
        {approved && <Link href={planningHref(approved, "receber")}><strong>{formatCents(approved.cents)}</strong> aprovados {day < today ? "· após a referência" : "· referência de prazo"}</Link>}
        {confirmed !== undefined && <Link href={creditHref(day)}><strong>{formatCents(confirmed)}</strong> confirmados na conta</Link>}
      </div>
    </li>;
  };
  return <div className="page-content store-list-page store-payouts ob-page rp-page">
    <FinanceHeading title="Antecipações" backHref={financeDay ? `/loja/financeiro?dia=${financeDay}` : "/loja/financeiro"} description={`${storeName} · Acompanhe os valores que a CredMaisPay envia à conta da loja.`}>
      <Link className="ob-btn is-dark" href="#extrato">Consultar extrato</Link>
    </FinanceHeading>
    <PullRefresh />
    {!storeError && !store?.payout_method && <div className="info-banner" role="status"><strong>Cadastre a conta de recebimento para liberar os envios.</strong> <Link className="font-bold underline" href="/loja/suporte?novo=1#novo">Enviar chave Pix pelo suporte</Link></div>}
    {summaryUnavailable && <ErrorNote retry>Não foi possível carregar os totais por situação.</ErrorNote>}
    <section id="resumo" aria-label="Situação das antecipações">
      <FinanceSummary label="Situação das antecipações" metrics={[
        { label: "Previsto · em aprovação", value: summaryUnavailable ? "—" : formatCents(total(["awaiting_approval"])), detail: summaryUnavailable ? "Consulta indisponível" : `${count(["awaiting_approval"])} aguardando conferência da CredMaisPay`, href: statusHref("aprovacao") },
        { label: "Liberado · a enviar", value: summaryUnavailable ? "—" : formatCents(total(["pending", "processing"])), detail: summaryUnavailable ? "Consulta indisponível" : `${count(["pending", "processing"])} com envio pendente ou em andamento`, href: statusHref("receber") },
        { label: "Envio em revisão", value: summaryUnavailable ? "—" : formatCents(total(["failed"])), detail: summaryUnavailable ? "Consulta indisponível" : `${count(["failed"])} aguardando confirmação da CredMaisPay`, href: statusHref("revisao") },
        { label: "Confirmado na conta", value: landedIncomplete ? "—" : formatCents(landedTotal), detail: landedIncomplete ? `Total de ${monthLabel} indisponível` : `${monthLabel} · por data do crédito`, href: "#calendario" },
      ]} />
    </section>
    <nav className="ob-chips no-print" aria-label="Seções de recebimentos">
      <Link className="ob-chip" href="#extrato">Extrato</Link>
      <Link className="ob-chip" href="#calendario">Planejamento de caixa</Link>
      <Link className="ob-chip" href="#conta-recebimento">Conta de recebimento</Link>
    </nav>

    <section id="extrato" tabIndex={-1} className="ob-card rp-history">
      <div className="ob-head">
        <div><h2>Extrato de antecipações</h2><p>{customerError ? "Total do filtro indisponível" : <>{filterCount} registro(s) no filtro · <strong>{formatCents(filterCents)}</strong> em todas as situações selecionadas</>}</p></div>
        {canExport && !error && <ActionMenu label="Exportar extrato" title="Exportar antecipações">
          <a className="button-secondary" href={`/loja/repasses/exportar?${fileQuery}`}><Download size={16} aria-hidden /> CSV com os filtros aplicados</a>
          <a className="button-secondary" href={`/loja/repasses/ofx?${fileQuery}`}><Download size={16} aria-hidden /> OFX dos créditos no filtro</a>
        </ActionMenu>}
      </div>
      <SearchForm to="/loja/repasses" className="ob-work-filters" role="search" key={exportSearch.toString()}>
        {month !== today.slice(0, 7) && <input type="hidden" name="mes" value={month} />}
        {weekly && <input type="hidden" name="visao" value="semana" />}
        {creditDay && <input type="hidden" name="credito" value={creditDay} />}
        {returnDay && <input type="hidden" name="voltarDia" value={returnDay} />}
        {creditPage > 1 && <input type="hidden" name="creditoPagina" value={creditPage} />}
        <div className="ob-list-tools">
          <label className="ob-list-field ob-list-search" htmlFor="payout-search">Buscar antecipação
            <input id="payout-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={filters.term} placeholder="Nome, CPF ou protocolo" />
          </label>
          <label className="ob-list-field" htmlFor="payout-status">Situação
            <select id="payout-status" name="filtro" defaultValue={filters.status.key}>{PAYOUT_FILTERS.status.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
          </label>
          <button className="ob-btn is-dark" type="submit">Aplicar</button>
        </div>
        <details open={Boolean(!filters.valid || filters.from || filters.to || filters.basis === "credito" || filters.source.key !== "todas")}>
          <summary className="disclosure-button">Origem e período</summary>
          <div className="store-filter-grid">
            <label className="store-filter-field" htmlFor="payout-source">Origem<select id="payout-source" name="origem" defaultValue={filters.source.key}>{PAYOUT_FILTERS.source.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
            <label className="store-filter-field" htmlFor="payout-basis">Data do filtro<select id="payout-basis" name="base" defaultValue={filters.basis}><option value="geracao">Data de geração</option><option value="credito">Data do crédito</option></select></label>
            <label className="store-filter-field" htmlFor="payout-from">Desde<input id="payout-from" name="de" type="date" defaultValue={filters.from ?? ""} max={filters.to} /></label>
            <label className="store-filter-field" htmlFor="payout-to">Até<input id="payout-to" name="ate" type="date" defaultValue={filters.to ?? ""} min={filters.from} /></label>
          </div>
          <nav className="ob-chips" aria-label="Períodos do extrato">
            <Link className="ob-chip" href={link({ de: monthStart, ate: today }) + "#extrato"} aria-current={filters.from === monthStart && filters.to === today ? "true" : undefined}>Este mês</Link>
            <Link className="ob-chip" href={link({ de: lastMonthStart, ate: lastMonthEnd }) + "#extrato"} aria-current={filters.from === lastMonthStart && filters.to === lastMonthEnd ? "true" : undefined}>Mês passado</Link>
          </nav>
        </details>
      </SearchForm>
      <StoreActiveFilters items={activeFilters} clearHref={allRowsHref} />
      {!filters.valid && <ErrorNote>Confira o período e refaça a busca, se necessário.</ErrorNote>}
      {!error && <StoreResultSummary page={page} count={payouts.length} total={resultCount} />}
      {error && filters.valid && <ErrorNote retry>Não foi possível consultar o extrato.</ErrorNote>}
      {historyIncomplete && <ErrorNote retry>Parte das datas e tentativas não pôde ser consultada. As situações confirmadas do extrato continuam visíveis.</ErrorNote>}
      {!error && payouts.length === 0 && (filtering
        ? <EmptyGuide title="Nenhuma antecipação neste filtro" text="Mude o período ou a situação, ou volte para a lista completa." guide="recebimentos"><Link className="ob-btn is-dark" href={allRowsHref}>Ver todas as antecipações</Link></EmptyGuide>
        : <EmptyGuide title="A primeira antecipação aparece aqui" text="Ela é gerada quando a venda é concluída (contrato aceito e entrada paga), e a CredMaisPay envia o valor para a conta da loja." guide="quando-recebo" steps={[
          { label: "Cadastre a conta de recebimento", hint: "Envie a chave Pix da loja pelo suporte", href: "/loja/suporte" },
          { label: "Conclua a venda aprovada", hint: "Contrato aceito pelo cliente e entrada paga", href: "/loja/solicitacoes" },
          { label: "Acompanhe o envio aqui", hint: "Aguardando aprovação, liberado e concluído" },
        ]} />)}
      {payouts.length > 0 && <ul className="store-financial-cards om-stagger" aria-label="Antecipações no filtro">{payouts.map((payout) => {
        const sale = sales.get(payout.sale_id);
        const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
        return <li key={payout.id} id={"repasse-mobile-" + payout.id}>
          <div className="store-financial-card-heading"><div>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{payoutSourceLabel(payout.source, payout.installment_number)}</small></div><strong className="store-financial-amount">{formatCents(payout.amount_cents)}</strong></div>
          <span className={`status-pill ${payout.status === "failed" ? "status-review" : status.tone}`}>{payout.status === "failed" ? "Em revisão" : status.label}</span>
          {payout.is_late && <span className="status-pill status-declined">{payout.status === "completed" ? "Creditada com atraso" : "Em atraso"}</span>}
          {payout.status === "failed" && <p>A CredMaisPay está verificando o envio.</p>}
          {payout.status === "awaiting_approval" && !storeError && !store?.payout_method && <p>Aguardando a conta de recebimento da loja. <Link className="font-bold underline" href="/loja/suporte">Enviar chave Pix</Link></p>}
          {payout.source === "advance" && <PayoutNext status={payout.status} hasPayoutAccount={storeError ? undefined : Boolean(store?.payout_method)} />}
          <details><summary className="disclosure-button">Valores e andamento</summary><PayoutHistory payout={payout} metadata={historyById.get(payout.id)} /><dl>
            <div><dt>Protocolo</dt><dd>{sale?.protocol ?? "—"}</dd></div>
            <div><dt>{payout.source === "advance" ? "Valor da venda antes da comissão" : "Valor bruto do recebimento"}</dt><dd>{formatCents(Number(payout.gross_cents))}</dd></div>
            <div><dt>Comissão CredMaisPay</dt><dd>− {formatCents(Number(payout.commission_cents))}</dd></div>
            <div><dt>Valor líquido da loja</dt><dd>{formatCents(payout.amount_cents)}</dd></div>
            <div><dt>Previsto para</dt><dd>{payout.expected_at ? formatDateTime(payout.expected_at) : "Sem previsão"}</dd></div>
            <div><dt>Creditado em</dt><dd>{payout.completed_at ? formatDateTime(payout.completed_at) : "Ainda não creditado"}</dd></div>
          </dl></details>
          <div className="inline-actions">{sale && <Link className="button-secondary" href={`/loja/solicitacoes/${sale.applicationId}`}>Ver solicitação</Link>}
            {receiptIds.has(payout.id) && <a className="button-secondary" href={receiptHref(payout.id)} download><Download size={14} aria-hidden />Comprovante em PDF</a>}
            <Link className="button-secondary" href={payoutHelpHref(payout.id)}>{canDispute ? "Contestar antecipação" : "Pedir ajuda com a antecipação"}</Link></div>
        </li>;
      })}</ul>}
      {payouts.length > 0 && <div className="store-financial-table overflow-x-auto"><table className="data-table min-w-[850px]">
        <thead><tr><th scope="col">Cliente / protocolo</th><th scope="col">Origem</th><th scope="col">Valor bruto</th><th scope="col">Comissão CredMaisPay</th><th scope="col">Valor líquido da loja</th><th scope="col">Situação</th><th scope="col">Previsto para</th><th scope="col">Creditado em</th><th scope="col">Andamento</th></tr></thead>
        <tbody className="om-stagger">{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          return <tr key={payout.id} id={"repasse-" + payout.id}>
            <td>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong className="block">Cliente</strong>}<small>{sale?.protocol}</small><small>Gerado em {formatDateTime(payout.created_at)}</small><small className="md:!hidden"><strong>{formatCents(payout.amount_cents)}</strong> · {payout.status === "failed" ? "Em revisão" : status.label}</small></td>
            <td>{payoutSourceLabel(payout.source, payout.installment_number)}</td>
            <td>{formatCents(Number(payout.gross_cents))}</td>
            <td className="text-muted">− {formatCents(Number(payout.commission_cents))}</td>
            <td className="font-bold">{formatCents(payout.amount_cents)}</td>
            <td>{payout.status === "failed" ? <><span className="status-pill status-review">Em revisão</span><small>a CredMaisPay está verificando o envio</small></> : <span className={`status-pill ${status.tone}`}>{status.label}</span>}{payout.is_late && <span className="status-pill status-declined">{payout.status === "completed" ? "Creditada com atraso" : "Em atraso"}</span>}{payout.source === "advance" && <PayoutNext status={payout.status} hasPayoutAccount={storeError ? undefined : Boolean(store?.payout_method)} />}</td>
            <td className="text-muted">{payout.expected_at ? formatDateTime(payout.expected_at) : "—"}</td>
            <td className="text-muted">{payout.completed_at ? formatDateTime(payout.completed_at) : "—"}
              {receiptIds.has(payout.id) && <a className="row-subtle-link" href={receiptHref(payout.id)} download>Comprovante em PDF</a>}
              <Link className="row-subtle-link" href={payoutHelpHref(payout.id)}>{canDispute ? "Contestar antecipação" : "Pedir ajuda"}</Link></td>
            <td><details><summary className="disclosure-button">Ver etapas</summary><PayoutHistory payout={payout} metadata={historyById.get(payout.id)} /></details></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {!error && <ListPagination page={page} count={resultCount} pageSize={50} href={next => `${link({ pagina: String(next) })}#extrato`} label="Páginas das antecipações" />}
    </section>
    <div className="rp-tools">
      <details className="ob-card">
        <summary className="disclosure-button">Totais por cliente</summary>
        <p className="ob-quiet">Os 10 que mais geraram antecipação no filtro atual.</p>
        {customerError ? <ErrorNote retry>Não foi possível consultar os totais por cliente.</ErrorNote> : perCustomer.length === 0 ? <p className="ob-ghost">Os clientes que mais geram antecipação aparecem aqui, com valor e quantidade.</p> : <ol className="rp-rank om-stagger">{perCustomer.map((row, index) => <li key={`${row.name}-${row.applicationId ?? index}`}>
          <span className="rp-rank-top"><span className="rp-rank-pos">{index + 1}</span>{row.applicationId ? <Link href={`/loja/solicitacoes/${row.applicationId}`}>{row.name}</Link> : <span>{row.name}</span>}<strong>{formatCents(row.cents)}</strong></span>
          <span className="rp-rank-bar" aria-hidden><i className="om-grow" style={{ width: `${Math.round(row.cents / topCustomer * 100)}%` }} /></span>
          <small>{row.count} antecipação(ões)</small>
        </li>)}</ol>}
      </details>
      <details className="ob-card">
        <summary className="disclosure-button">Como o valor chega</summary>
        <ol className="rp-steps"><li><b>1</b><span>Venda concluída: contrato aceito e entrada paga.</span></li><li><b>2</b><span>A CredMaisPay aprova e libera a antecipação.</span></li><li><b>3</b><span>O crédito aparece no extrato após a confirmação do envio.</span></li></ol>
        <p className="ob-quiet">{INSTALLMENTS_NOTE} Considere disponível o valor confirmado na conta.</p>
        <Link className="ob-chip" href="/loja/tutorial/quando-recebo">Guia: quando recebo</Link>
      </details>
    </div>
    {creditDay && <section id="credito" className="ob-card rp-credit" tabIndex={-1} aria-labelledby="rp-credit-title">
      <div className="ob-head"><div><h2 id="rp-credit-title">Créditos em {formatDay(creditDay)}</h2><p>Antecipações confirmadas na conta, pela data em que o envio foi concluído.</p></div><Link className="button-secondary" href={`/loja/caixa?dia=${creditDay}#repasses`}>Abrir caixa deste dia</Link></div>
      {!credits ? <ErrorNote retry>Não foi possível confirmar todos os créditos deste dia.</ErrorNote> : <>
        <p className="rp-credit-total"><strong>{formatCents(creditsCents!)}</strong><span>{credits.length} crédito(s) confirmado(s)</span></p>
        {credits.length > 0 && <details open><summary className="disclosure-button">Ver créditos do dia</summary>
          <ul className="rp-cal-list">{visibleCredits.map((row) => {
            const applicationId = planningApplicationId(row);
            return <li key={row.id}><span>{row.completed_at ? formatDateTime(row.completed_at) : "Crédito confirmado"}</span><strong>{formatCents(Number(row.amount_cents))}</strong>{applicationId && <Link className="row-subtle-link" href={`/loja/solicitacoes/${applicationId}`}>Ver venda</Link>}</li>;
          })}</ul>
          <ListPagination page={creditPage} count={credits.length} pageSize={creditPageSize} href={next => `${link({ creditoPagina: next > 1 ? String(next) : "", pagina: page > 1 ? String(page) : "" })}#credito`} label="Páginas dos créditos do dia" />
        </details>}
      </>}
    </section>}
    <section id="calendario" className="ob-card rp-cal om-rise" aria-labelledby="rp-cal-title">
      <div className="ob-head"><div><h2 id="rp-cal-title">Planejamento de caixa</h2><p>{monthLabel} · todos os recebimentos da unidade, sem os filtros do extrato.</p></div>
        <nav className="rp-cal-nav" aria-label="Mês do planejamento">{month > "0001-01" && <Link className="icon-action" href={`${link({ mes: shiftMonth(month, -1), credito: "", creditoPagina: "", pagina: page > 1 ? String(page) : "" })}#calendario`} aria-label="Mês anterior" scroll={false}><ChevronLeft size={17} aria-hidden /></Link>}{month < maxMonth && <Link className="icon-action" href={`${link({ mes: shiftMonth(month, 1), credito: "", creditoPagina: "", pagina: page > 1 ? String(page) : "" })}#calendario`} aria-label="Próximo mês" scroll={false}><ChevronRight size={17} aria-hidden /></Link>}</nav></div>
      <div className="rp-plan-controls">
        <form method="get" action="/loja/repasses#calendario" className="inline-actions rp-credit-search">
          {[...exportSearch].map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
          {page > 1 && <input type="hidden" name="pagina" value={page} />}
          {weekly && <input type="hidden" name="visao" value="semana" />}
          {returnDay && <input type="hidden" name="voltarDia" value={returnDay} />}
          <label className="store-filter-field" htmlFor="rp-plan-month">Mês<input id="rp-plan-month" type="month" name="mes" max={maxMonth} defaultValue={month} required /></label>
          <button className="button-secondary" type="submit">Consultar mês</button>
        </form>
        <nav className="ob-chips" aria-label="Visão do planejamento">
          <Link className="ob-chip" href={`${link({ visao: "", pagina: page > 1 ? String(page) : "" })}#calendario`} aria-current={!weekly ? "true" : undefined}>Por dia</Link>
          <Link className="ob-chip" href={`${link({ visao: "semana", pagina: page > 1 ? String(page) : "" })}#calendario`} aria-current={weekly ? "true" : undefined}>Por semana</Link>
        </nav>
      </div>
      <form method="get" action="/loja/repasses#credito" className="inline-actions rp-credit-search">
        {[...exportSearch].map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
        {page > 1 && <input type="hidden" name="pagina" value={page} />}
        {weekly && <input type="hidden" name="visao" value="semana" />}
        {returnDay && <input type="hidden" name="voltarDia" value={returnDay} />}
        <label className="store-filter-field" htmlFor="rp-credit-date">Data do crédito<input id="rp-credit-date" type="date" name="credito" max={today} defaultValue={creditDay || undefined} required /></label>
        <button className="button-secondary" type="submit">Conferir créditos do dia</button>
      </form>
      {params.credito && !creditDay && <p className="info-banner" role="status">Escolha uma data de crédito válida até hoje.</p>}
      {calendarError ? <ErrorNote retry>Não foi possível confirmar todos os lançamentos do planejamento deste mês.</ErrorNote> : <>
      <FinanceSummary label="Planejamento do mês" metrics={[
        { label: "Em aprovação", value: formatCents(awaitingTotal), detail: "Gerados neste mês e ainda sem data prevista de crédito." },
        { label: "Liberados com data de referência", value: formatCents(expectedTotal), detail: "Prazo de referência no mês, a partir da aprovação." },
        { label: "Confirmados na conta", value: formatCents(landedTotal), detail: "Pela data em que o envio foi concluído." },
      ]} />
      <p className="ob-quiet">Em aprovação, a data indica quando a antecipação foi gerada. Para as liberadas, a referência indica o fim da janela de 24 horas após a aprovação. A confirmação do crédito depende da conclusão do envio.</p>
      {undatedCents > 0 && <p className="info-banner"><strong>{formatCents(undatedCents)} liberados sem data de referência.</strong> Gerados neste mês, sem data de aprovação registrada. <Link className="row-subtle-link" href={`${link({ q: "", origem: "", filtro: "receber", de: `${month}-01`, ate: lastDay, pagina: "" })}#extrato`}>Consultar liberados no extrato</Link></p>}
      {!weekly && <><TableScroll label={`Recebimentos de ${monthLabel} por dia`}><table className="rp-cal-grid"><caption className="screen-reader-only">Recebimentos de {monthLabel} por dia</caption>
        <thead><tr>{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{calendarWeeks.map((week, index) => <tr key={index}>{week.map((day, cell) => day ? <td key={day} className={`${day === today ? "is-today" : ""}${landed.has(day) ? " has-landed" : ""}${expected.has(day) ? " has-expected" : ""}`}>
          <span className="rp-cal-day">{Number(day.slice(8))}</span>
          {landed.has(day) && <Link href={creditHref(day)} aria-label={`Ver ${formatCents(landed.get(day)!)} creditados em ${formatDay(day)}`}><strong>{compact(landed.get(day)!)}</strong></Link>}
          {expected.has(day) && <small><span className="screen-reader-only">Liberado, referência: </span>{compact(expected.get(day)!.cents)}</small>}
          {awaiting.has(day) && <small className="rp-cal-awaiting"><span className="screen-reader-only">Gerado, em aprovação: </span>{compact(awaiting.get(day)!.cents)}</small>}
        </td> : <td key={`empty-${cell}`} />)}</tr>)}</tbody></table></TableScroll>
      <p className="rp-cal-key"><span><i className="is-landed" aria-hidden /> Confirmado</span><span><i className="is-expected" aria-hidden /> Liberado · referência</span><span><i className="is-awaiting" aria-hidden /> Gerado · em aprovação</span></p>
      {calendarDays.length > 0 && <ul className="rp-plan-days" aria-label="Lançamentos por dia">{calendarDays.map(dayBreakdown)}</ul>}</>}
      {weekly && calendarDays.length > 0 && <div className="rp-plan-weeks">{calendarWeeks.map((week) => {
        const days = week.filter((day): day is string => day !== null);
        const activeDays = days.filter(hasPlanningDay);
        if (activeDays.length === 0) return null;
        const first = days[0], last = days[days.length - 1];
        const sums = days.reduce((values, day) => ({
          awaiting: values.awaiting + (awaiting.get(day)?.cents ?? 0),
          expected: values.expected + (expected.get(day)?.cents ?? 0),
          landed: values.landed + (landed.get(day) ?? 0),
        }), { awaiting: 0, expected: 0, landed: 0 });
        return <section className="rp-plan-week" key={first}>
          <h3>{first === last ? formatDay(first) : `${formatDay(first)} a ${formatDay(last)}`}</h3>
          <dl>
            <div><dt>Gerados, em aprovação</dt><dd>{formatCents(sums.awaiting)}</dd></div>
            <div><dt>Liberados, pela referência</dt><dd>{formatCents(sums.expected)}</dd></div>
            <div><dt>Confirmados na conta</dt><dd>{formatCents(sums.landed)}</dd></div>
          </dl>
          <details><summary className="disclosure-button">Conferir lançamentos da semana</summary><ul className="rp-plan-days" aria-label="Lançamentos desta semana">{activeDays.map(dayBreakdown)}</ul></details>
        </section>;
      })}</div>}
      {calendarDays.length === 0 && <p className="ob-quiet">Nenhum lançamento nas datas deste mês.</p>}
      </>}
    </section>

    <section className="ob-card" id="conta-recebimento" aria-labelledby="conta-recebimento-titulo">
      <div className="ob-head">
        <div><h2 id="conta-recebimento-titulo">Conta de recebimento</h2><p>{storeError ? "Não foi possível confirmar a conta cadastrada." : store?.payout_method === "pix" ? "Chave Pix cadastrada" : store?.payout_method === "transfer" ? "Conta CredMaisPay cadastrada" : "Cadastro pendente"}{!storeError && store?.payout_destination ? ` · ${store.payout_destination}` : ""}</p></div>
        {membership.role === "store_admin" && store?.payout_destination ? <Link className="button-secondary" href="/loja/repasses/conta">Pedir troca da conta Pix</Link> : <Link className="button-secondary" href="/loja/suporte?novo=1#novo">Falar sobre a conta</Link>}
      </div>
    </section>
  </div>;
}

type HistoryMetadata = { approved_at: string | null; processing_started_at: string | null; attempts: number; cancelled_at: string | null };

function PayoutHistory({ payout, metadata }: { payout: PayoutRow; metadata?: HistoryMetadata }) {
  return <>
    <PayoutSteps status={payout.status} createdAt={payout.created_at} approvedAt={metadata?.approved_at ?? null} completedAt={payout.completed_at} />
    {metadata && <dl className="rp-history-meta">
      {Number.isSafeInteger(metadata.attempts) && <div><dt>Tentativas registradas</dt><dd>{metadata.attempts}</dd></div>}
      {metadata.processing_started_at && <div><dt>Último início de processamento</dt><dd>{formatDateTime(metadata.processing_started_at)}</dd></div>}
      {metadata.cancelled_at && <div><dt>Cancelado em</dt><dd>{formatDateTime(metadata.cancelled_at)}</dd></div>}
    </dl>}
  </>;
}

/** What happens next for one advance, and why it is waiting (from the real status; nothing is promised beyond it). */
function PayoutNext({ status, hasPayoutAccount }: { status: string; hasPayoutAccount: boolean | undefined }) {
  if (status === "awaiting_approval" && hasPayoutAccount === undefined) return <p className="rp-next">Aguarde a conferência da venda. A conta de recebimento está indisponível para consulta.</p>;
  if (status === "completed" || status === "cancelled") return null;
  const progress = advanceProgress({ payout: { status }, hasPayoutAccount });
  return <p className="rp-next"><strong>Próximo passo:</strong> {progress.next} <small>{progress.why}</small></p>;
}
