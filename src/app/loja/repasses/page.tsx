import { queryText } from "@/lib/ui/search-params.mjs";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeListPage } from "@/lib/store/list-filters";
import Link from "next/link";
import "./repasses.css";
import { CheckCircle2, ChevronLeft, ChevronRight, Clock3, Download, Landmark, Search } from "lucide-react";
import { ActionMenu } from "@/components/action-menu";
import { PayoutSteps } from "@/components/store/payout-steps";
import { INSTALLMENTS_NOTE, advanceProgress } from "@/lib/store/advance-progress.mjs";
import { PullRefresh } from "@/components/store/pull-refresh";
import "@/components/store/store-extras.css";
import { ErrorNote } from "@/components/ui";
import { MoneyHint } from "@/components/store/money-hint";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ListPagination } from "@/components/list-pagination";
import { PAYOUT_FILTERS, loadStorePayoutPage, readPayoutFilters, type PayoutFilterParams } from "@/lib/queries/payouts";
import { requireStoreCan } from "@/lib/store/context";
import { STORE_PAYOUT_STATUS, formatCents, formatDateTime, formatDay, payoutSourceLabel } from "@/lib/ui/labels";

export default async function StorePayoutsPage({ searchParams }: { searchParams: Promise<PayoutFilterParams & { q?: string; pagina?: string; mes?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const params = await searchParams;
  const filters = readPayoutFilters(params);
  const rawQuery = queryText(params.q);
  // Quick periods for the most common questions ("quanto recebi este mês?") and the last-7-days chart.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  // Calendar month (?mes=AAAA-MM, current month by default): received on the day it landed, expected on approval + 24 h.
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(params.mes ?? "") && params.mes! <= today.slice(0, 7) ? params.mes! : today.slice(0, 7);
  const shiftMonth = (value: string, step: number) => { const [year, monthIndex] = value.split("-").map(Number); return new Date(Date.UTC(year, monthIndex - 1 + step, 1)).toISOString().slice(0, 7); };
  const monthFrom = new Date(`${month}-01T00:00:00-03:00`).toISOString(), monthTo = new Date(`${shiftMonth(month, 1)}-01T00:00:00-03:00`).toISOString();
  const weekDays = Array.from({ length: 7 }, (_, index) => new Date(Date.parse(`${today}T12:00:00Z`) - (6 - index) * 86_400_000).toISOString().slice(0, 10));
  const [{ data: store, error: storeError }, { data: summaryRows, error: summaryError }, payoutPage, { data: weekRows, error: weekError }, { data: landedRows, error: landedError }, { data: openRows, error: openError }] = await Promise.all([
    client.from("stores").select("payout_method, payout_destination").eq("id", storeId).maybeSingle(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    loadStorePayoutPage(client, filters, storeListPage(params.pagina), rawQuery),
    // shortcut: a week of payouts comes as rows (capped at 1000); move to an RPC if a store generates more per week.
    client.from("store_payouts").select("amount_cents, created_at").eq("store_id", storeId).neq("status", "cancelled").gte("created_at", new Date(`${weekDays[0]}T00:00:00-03:00`).toISOString()).limit(1000),
    // shortcut: a month of completed payouts and the open ones come as rows (capped at 1000); move to an RPC if a store passes that.
    client.from("store_payouts").select("amount_cents, completed_at").eq("store_id", storeId).eq("status", "completed").gte("completed_at", monthFrom).lt("completed_at", monthTo).limit(1000),
    client.from("store_payouts").select("amount_cents, created_at, approved_at").eq("store_id", storeId).in("status", ["pending", "processing"]).limit(1000),
  ]);
  const { rows: payouts, count: resultCount, page } = payoutPage;
  // The page RPC does not return the approval time; read it for the rows on screen (same RLS).
  const { data: approvals } = payouts.length ? await client.from("store_payouts").select("id, approved_at").in("id", payouts.map((row) => row.id)) : { data: [] };
  const approvedAt = new Map((approvals ?? []).map((row) => [String(row.id), row.approved_at as string | null]));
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
  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const week = weekDays.map((day) => ({ day, cents: (weekRows ?? []).filter((row) => localDay(row.created_at) === day).reduce((sum, row) => sum + Number(row.amount_cents), 0) }));
  const weekPeak = Math.max(1, ...week.map((row) => row.cents));
  const weekday = (day: string) => new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`)).replace(".", "");
  const topCustomer = Math.max(1, ...perCustomer.map((row) => row.cents));
  const calendarError = Boolean(landedError || openError);
  const landed = new Map<string, number>(), expected = new Map<string, number>();
  for (const row of landedRows ?? []) if (row.completed_at) landed.set(localDay(row.completed_at), (landed.get(localDay(row.completed_at)) ?? 0) + Number(row.amount_cents));
  // Expected day: approval (or creation) + 24 h; an overdue estimate shows on today.
  for (const row of openRows ?? []) { const day = localDay(new Date(Date.parse(row.approved_at ?? row.created_at) + 86_400_000).toISOString()); const shown = day < today ? today : day; if (shown.startsWith(month)) expected.set(shown, (expected.get(shown) ?? 0) + Number(row.amount_cents)); }
  const firstWeekday = new Date(`${month}-01T12:00:00Z`).getUTCDay();
  const monthDays = Array.from({ length: new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate() }, (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`);
  const calendarWeeks = Array.from({ length: Math.ceil((firstWeekday + monthDays.length) / 7) }, (_, week) => Array.from({ length: 7 }, (_, weekdayIndex) => monthDays[week * 7 + weekdayIndex - firstWeekday] ?? null));
  const compact = (cents: number) => new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 }).format(cents / 100);
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  const landedTotal = [...landed.values()].reduce((sum, cents) => sum + cents, 0), expectedTotal = [...expected.values()].reduce((sum, cents) => sum + cents, 0);
  const calendarDays = monthDays.filter((day) => landed.has(day) || expected.has(day));
  return <div className="page-content store-list-page store-payouts ob-page rp-page">
    <header className="ob-hello om-rise"><div><p>Financeiro · Antecipações</p><h1>Recebimentos</h1><p>Quanto a loja vai receber de cada venda, o que já caiu na conta e o extrato para a contabilidade.</p></div>
      <div className="ob-acts"><Link className="ob-btn is-dark" href="#extrato">Ver extrato</Link><ActionMenu label="Exportar" title="Exportar antecipações"><a className="button-secondary" href={`/loja/repasses/exportar${exportSearch.size ? `?${exportSearch}` : ""}`}><Download size={16} aria-hidden /> Planilha CSV (com os filtros aplicados)</a><a className="button-secondary" href="/loja/repasses/ofx"><Download size={16} aria-hidden /> Extrato OFX (banco ou contabilidade)</a></ActionMenu></div></header>
    <PullRefresh />
    {!storeError && !store?.payout_method && <div className="info-banner" role="status"><strong>Falta a conta de recebimento da loja.</strong> A CredMaisPay só envia as antecipações depois de cadastrar a conta (chave Pix da loja). Envie a chave pelo suporte. <Link className="font-bold underline" href="/loja/suporte">Falar com a CredMaisPay</Link></div>}
    <nav className="ob-chips no-print" aria-label="Seções de recebimentos">
      <Link className="ob-chip" href="#calendario">Calendário</Link>
      <Link className="ob-chip" href="#conta-recebimento">Conta de recebimento</Link>
    </nav>
    <section id="resumo" className="rp-hero ob-card om-rise" aria-label="Resumo de todas as antecipações">
      <div className="rp-money"><div className="st-hint-row"><h2>{count(["pending", "processing"]) > 0 ? <span className="om-live" aria-hidden /> : <Clock3 size={14} aria-hidden />} Quanto vou receber</h2><MoneyHint term="Quanto vou receber">Antecipações em aprovação, liberadas ou sendo enviadas para a conta da loja. O valor já vem sem a comissão da CredMaisPay. As que estão em revisão ficam fora até a conferência.</MoneyHint></div><strong className="rp-big">{summaryError ? "—" : formatCents(total(["awaiting_approval", "pending", "processing"]))}</strong><p>{summaryError ? "Consulta indisponível" : `${count(["awaiting_approval"]) ? `${count(["awaiting_approval"])} aguardando aprovação · ` : ""}${count(["pending", "processing"])} liberada(s), Pix em até 24 h${count(["failed"]) ? ` · ${count(["failed"])} em revisão` : ""}`}</p></div>
      <ol className="rp-flow" aria-label="Por onde passa cada antecipação">{[
        { label: "Aguardando aprovação", statuses: ["awaiting_approval"], hint: "A CredMaisPay confere a venda" },
        { label: "Liberado", statuses: ["pending", "processing"], hint: "Pix em até 24 horas" },
        { label: "Na conta da loja", statuses: ["completed"], hint: "Já recebido" },
      ].map((stage) => <li key={stage.label} className={!summaryError && count(stage.statuses) > 0 ? "is-on" : undefined}><i aria-hidden /><span><small>{stage.label}</small><strong>{summaryError ? "—" : formatCents(total(stage.statuses))}</strong><small>{summaryError ? stage.hint : `${count(stage.statuses)} · ${stage.hint}`}</small></span></li>)}</ol>
      <dl className="rp-facts">
        <div><dt><CheckCircle2 size={14} aria-hidden /> Já antecipado <MoneyHint term="Já antecipado">Soma das antecipações que já caíram na conta da loja, desde o início.</MoneyHint></dt><dd>{summaryError ? "—" : formatCents(total(["completed"]))}</dd><dd className="rp-note"><small>{summaryError ? "" : `${count(["completed"])} concluída(s)`}</small></dd></div>
        <div className="rp-spark"><dt>Últimos 7 dias</dt><dd>{weekError ? "—" : formatCents(week.reduce((sum, row) => sum + row.cents, 0))}</dd><dd className="rp-note">{weekError ? <small>Gráfico indisponível</small> : <ol className="ob-hist rp-hist" aria-label="Antecipações geradas por dia nos últimos 7 dias">{week.map((row, index) => <li key={row.day} className={index === week.length - 1 ? "is-on" : undefined} tabIndex={0} aria-label={`${formatDay(row.day)}: ${formatCents(row.cents)}`} data-tip={`${formatDay(row.day)}
${formatCents(row.cents)}`}><i className="om-grow-y" style={{ height: Math.max(3, Math.round(row.cents / weekPeak * 36)), animationDelay: `${index * 40}ms` }} />{weekday(row.day)}</li>)}</ol>}</dd></div>
        <div id="conta-recebimento"><dt><Landmark size={14} aria-hidden /> Conta de recebimento</dt><dd>{storeError ? "—" : store?.payout_method === "pix" ? "Pix" : store?.payout_method === "transfer" ? "Conta CredMaisPay" : "Pendente"}</dd><dd className="rp-note"><small>{storeError ? "Conta indisponível" : store?.payout_destination ? `${maskDestination(store.payout_destination)} · trocar com a CredMaisPay` : "Cadastro feito pela CredMaisPay"}</small><small><Link className="font-bold underline" href="/loja/suporte">Falar com a CredMaisPay</Link></small></dd></div>
      </dl>
      {!error && payouts.length > 0 && <ol className="rp-timeline om-stagger" aria-label="Últimas antecipações">{payouts.slice(0, 5).map((payout) => {
        const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
        return <li key={payout.id} className={payout.status === "completed" ? "is-done" : payout.status === "failed" ? "is-bad" : "is-wait"}><i aria-hidden /><span><strong>{formatCents(payout.amount_cents)}</strong><small>{payout.status === "failed" ? "Em revisão" : status.label} · {formatDateTime(payout.completed_at ?? payout.created_at)}</small></span></li>;
      })}</ol>}
    </section>

    <div className="rp-body">
    <section id="extrato" className="ob-card rp-history om-rise">
      <div className="ob-head"><div><h2>Extrato de antecipações</h2><p>{customerError ? "Total do filtro indisponível" : <>{filterCount} antecipação(ões) no filtro · <strong key={`${exportSearch}`} className="sv-swap">{formatCents(filterCents)}</strong></>} · 50 por página</p></div></div>
      <nav className="ob-chips" aria-label="Filtros rápidos do extrato">
        <Link className="ob-chip" href="/loja/repasses" aria-current={!filtering ? "true" : undefined}>Todos</Link>
        <Link className="ob-chip" href={link({ de: monthStart, ate: today })} aria-current={filters.from === monthStart && filters.to === today ? "true" : undefined}>Este mês</Link>
        <Link className="ob-chip" href={link({ de: lastMonthStart, ate: lastMonthEnd })} aria-current={filters.from === lastMonthStart && filters.to === lastMonthEnd ? "true" : undefined}>Mês passado</Link>
        <Link className="ob-chip" href={link({ filtro: "receber" })} aria-current={filters.status.key === "receber" ? "true" : undefined}>Aguardando envio</Link>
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
        ? <EmptyGuide title="Nenhuma antecipação neste filtro" text="Mude o período ou a situação, ou volte para a lista completa." guide="recebimentos"><Link className="ob-btn is-dark" href="/loja/repasses">Ver todas as antecipações</Link></EmptyGuide>
        : <EmptyGuide title="A primeira antecipação aparece aqui" text="Ela é gerada quando a venda é concluída (contrato aceito e entrada paga), e a CredMaisPay envia o valor para a conta da loja." guide="quando-recebo" steps={[
          { label: "Cadastre a conta de recebimento", hint: "Envie a chave Pix da loja pelo suporte", href: "/loja/suporte" },
          { label: "Conclua a venda aprovada", hint: "Contrato aceito pelo cliente e entrada paga", href: "/loja/solicitacoes" },
          { label: "Acompanhe o envio aqui", hint: "Aguardando aprovação, liberado e concluído" },
        ]} />)}
      {payouts.length > 0 && <ul className="store-financial-cards om-stagger" aria-label="Antecipações no filtro">{payouts.map((payout) => {
        const sale = sales.get(payout.sale_id);
        const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
        return <li key={payout.id}>
          <div className="store-financial-card-heading"><div>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{payoutSourceLabel(payout.source, payout.installment_number)}</small></div><strong className="store-financial-amount">{formatCents(payout.amount_cents)}</strong></div>
          <span className={`status-pill ${payout.status === "failed" ? "status-review" : status.tone}`}>{payout.status === "failed" ? "Em revisão" : status.label}</span>
          {payout.status === "failed" && <p>A CredMaisPay está verificando o envio.</p>}
          {payout.status === "awaiting_approval" && !store?.payout_method && <p>Aguardando a conta de recebimento da loja. <Link className="font-bold underline" href="/loja/suporte">Enviar chave Pix</Link></p>}
          <PayoutSteps status={payout.status} createdAt={payout.created_at} approvedAt={approvedAt.get(payout.id) ?? null} completedAt={payout.completed_at} />
          {payout.source === "advance" && <PayoutNext status={payout.status} completedAt={payout.completed_at} hasPayoutAccount={Boolean(storeError) || Boolean(store?.payout_method)} />}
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
      {payouts.length > 0 && <div className="store-financial-table overflow-x-auto"><table className="data-table min-w-[720px]">
        <thead><tr><th>Cliente / protocolo</th><th>Origem</th><th>Valor pago pelo cliente</th><th>Comissão CredMaisPay</th><th>Valor repassado</th><th>Situação</th><th>Gerado em</th><th>Concluído em</th></tr></thead>
        <tbody className="om-stagger">{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const status = STORE_PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          return <tr key={payout.id}>
            <td>{sale ? <Link href={`/loja/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong className="block">Cliente</strong>}<small>{sale?.protocol}</small><small className="md:!hidden"><strong>{formatCents(payout.amount_cents)}</strong> · {payout.status === "failed" ? "Em revisão" : status.label}</small></td>
            <td>{payoutSourceLabel(payout.source, payout.installment_number)}</td>
            <td>{formatCents(Number(payout.gross_cents))}</td>
            <td className="text-muted">− {formatCents(Number(payout.commission_cents))}</td>
            <td className="font-bold">{formatCents(payout.amount_cents)}</td>
            <td>{payout.status === "failed" ? <><span className="status-pill status-review">Em revisão</span><small>a CredMaisPay está verificando o envio</small></> : <span className={`status-pill ${status.tone}`}>{status.label}</span>}<PayoutSteps status={payout.status} createdAt={payout.created_at} approvedAt={approvedAt.get(payout.id) ?? null} completedAt={payout.completed_at} />{payout.source === "advance" && <PayoutNext status={payout.status} completedAt={payout.completed_at} hasPayoutAccount={Boolean(storeError) || Boolean(store?.payout_method)} />}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td className="text-muted">{payout.completed_at ? formatDateTime(payout.completed_at) : "—"}</td>
          </tr>;
        })}</tbody>
      </table></div>}
      {!error && <ListPagination page={page} count={resultCount} pageSize={50} href={next => link({ pagina: String(next) })} label="Páginas das antecipações" />}
    </section>
    <aside className="rp-side">
      <section className="ob-card om-rise" aria-labelledby="rp-by-customer">
        <div className="ob-head"><div><h2 id="rp-by-customer">Por cliente</h2><p>Os 10 que mais geraram antecipação no filtro</p></div></div>
        {customerError ? <ErrorNote retry>Não foi possível consultar os totais por cliente.</ErrorNote> : perCustomer.length === 0 ? <p className="ob-ghost">Os clientes que mais geram antecipação aparecem aqui, com valor e quantidade.</p> : <ol className="rp-rank om-stagger">{perCustomer.map((row, index) => <li key={`${row.name}-${row.applicationId ?? index}`}>
          <span className="rp-rank-top"><span className="rp-rank-pos">{index + 1}</span>{row.applicationId ? <Link href={`/loja/solicitacoes/${row.applicationId}`}>{row.name}</Link> : <span>{row.name}</span>}<strong>{formatCents(row.cents)}</strong></span>
          <span className="rp-rank-bar" aria-hidden><i className="om-grow" style={{ width: `${Math.round(row.cents / topCustomer * 100)}%` }} /></span>
          <small>{row.count} antecipação(ões)</small>
        </li>)}</ol>}
      </section>
      <section className="ob-card om-rise" aria-labelledby="rp-how">
        <h2 id="rp-how">Como o valor chega</h2>
        <ol className="rp-steps"><li><b>1</b><span>Venda concluída: contrato aceito e entrada paga.</span></li><li><b>2</b><span>A CredMaisPay aprova e libera a antecipação.</span></li><li><b>3</b><span>O Pix cai na conta da loja em até 24 horas.</span></li></ol>
        <p className="ob-quiet">{INSTALLMENTS_NOTE} Os valores acima são previstos até o Pix chegar: não são saldo disponível.</p>
        <Link className="ob-chip" href="/loja/tutorial/quando-recebo">Guia: quando recebo</Link>
      </section>
    </aside>
    </div>
    <section id="calendario" className="ob-card rp-cal om-rise" aria-labelledby="rp-cal-title">
      <div className="ob-head"><div><h2 id="rp-cal-title">Calendário de recebimentos</h2><p>{calendarError ? "Calendário indisponível. Tente novamente." : `${monthLabel}: ${formatCents(landedTotal)} na conta${expectedTotal ? ` · ${formatCents(expectedTotal)} previsto` : ""}. O previsto é a aprovação mais 24 horas; o que aguarda aprovação ainda não tem data.`}</p></div>
        <nav className="rp-cal-nav" aria-label="Mês do calendário"><Link className="icon-action" href={link({ mes: shiftMonth(month, -1), pagina: "" })} aria-label="Mês anterior" scroll={false}><ChevronLeft size={17} aria-hidden /></Link>{month < today.slice(0, 7) && <Link className="icon-action" href={link({ mes: shiftMonth(month, 1), pagina: "" })} aria-label="Próximo mês" scroll={false}><ChevronRight size={17} aria-hidden /></Link>}</nav></div>
      {!calendarError && <><table className="rp-cal-grid"><caption className="screen-reader-only">Recebimentos de {monthLabel} por dia</caption>
        <thead><tr>{["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{calendarWeeks.map((week, index) => <tr key={index}>{week.map((day, cell) => day ? <td key={day} className={`${day === today ? "is-today" : ""}${landed.has(day) ? " has-landed" : ""}${expected.has(day) ? " has-expected" : ""}`}>
          <span className="rp-cal-day">{Number(day.slice(8))}</span>
          {landed.has(day) && <strong><span className="screen-reader-only">Na conta: </span>{compact(landed.get(day)!)}</strong>}
          {expected.has(day) && <small><span className="screen-reader-only">Previsto: </span>{compact(expected.get(day)!)}</small>}
        </td> : <td key={`empty-${cell}`} />)}</tr>)}</tbody></table>
      <p className="rp-cal-key"><span><i className="is-landed" aria-hidden /> Na conta (R$)</span><span><i className="is-expected" aria-hidden /> Previsto (R$)</span></p>
      {calendarDays.length > 0 ? <ul className="rp-cal-list">{calendarDays.map((day) => <li key={day}><span>{formatDay(day)}</span>{landed.has(day) && <strong>{formatCents(landed.get(day)!)} na conta</strong>}{expected.has(day) && <small>{formatCents(expected.get(day)!)} previsto</small>}</li>)}</ul> : <p className="ob-quiet">Nenhum valor caiu nem está previsto em {monthLabel}. Cada antecipação concluída aparece no dia em que chegou.</p>}</>}
    </section>

    <p className="page-footnote">A CredMaisPay fica com o acréscimo das parcelas e com a comissão sobre o valor do produto. A cada venda concluída, a loja recebe o valor da venda menos a comissão, de uma vez, por Pix, em até 24 horas; a cobrança das parcelas fica com a CredMaisPay. “Liberado, aguardando envio” é o que já foi aprovado e a CredMaisPay ainda vai enviar para a sua conta.</p>
  </div>;
}

/** What happens next for one advance, and why it is waiting (from the real status; nothing is promised beyond it). */
function PayoutNext({ status, completedAt, hasPayoutAccount }: { status: string; completedAt: string | null; hasPayoutAccount: boolean }) {
  const progress = advanceProgress({ payout: { status }, hasPayoutAccount });
  return <p className="rp-next"><strong>Próximo passo:</strong> {progress.next} <small>{status === "completed" && completedAt ? `Pix concluído em ${formatDateTime(completedAt)}.` : progress.why}</small></p>;
}

function maskDestination(value: string) {
  return value.length <= 6 ? value : `${value.slice(0, 3)}…${value.slice(-3)}`;
}
