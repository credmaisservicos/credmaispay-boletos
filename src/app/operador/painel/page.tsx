import Link from "next/link";
import { AlertTriangle, ArrowRight, Banknote, CheckCircle2, ChevronLeft, ChevronRight, Clock3, Download, FileText, Headset, Inbox, Scale, Search, Store, TrendingUp, Wallet } from "lucide-react";
import { MonthBars } from "@/components/month-bars";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { addDays, daysSince, monthBefore } from "@/lib/ui/dates";
import { formatCents, formatDateTime, formatDay, todayInBrazil, waitLabel } from "@/lib/ui/labels";
import type { MonthRow } from "@/lib/queries/reports";
import "./dashboard.css";

type StoreRow = {
  store_id: string; store_name: string; store_active: boolean;
  applications: number; approved: number; rejected: number; cancelled: number; avg_review_minutes: number | null;
  sales: number; sold_cents: number; received_cents: number; credmais_share_cents: number;
  open_cents: number; overdue_cents: number; payout_pending_cents: number; payout_completed_cents: number;
};

const PERIODS = [
  { key: "30", label: "Últimos 30 dias", days: 30 },
  { key: "90", label: "90 dias", days: 90 },
  { key: "365", label: "12 meses", days: 365 },
] as const;

const percent = (part: number, total: number) => (total ? `${Math.round(part / total * 1000) / 10}%`.replace(".", ",") : "—");
const minutes = (value: number | null) => value == null ? "—" : value < 60 ? `${Math.round(value)} min` : `${Math.round(value / 6) / 10} h`.replace(".", ",");

export default async function OperatorDashboardPage({ searchParams }: { searchParams: Promise<{ periodo?: string; desde?: string; q?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const today = todayInBrazil();
  // A free start date ("Desde") replaces the fixed periods; the previous period then has the same length.
  const customStart = typeof params.desde === "string" ? params.desde : "";
  const customDays = daysSince(customStart, today);
  const period: { key: string; label: string; days: number } = customDays ? { key: "custom", label: `Desde ${formatDay(customStart)}`, days: customDays } : PERIODS.find((item) => item.key === params.periodo) ?? PERIODS[0];
  const since = addDays(today, -period.days);
  // All aggregation happens in the database function (responses are capped at max_rows).
  const previousSince = addDays(since, -period.days);
  const head = { count: "exact" as const, head: true };
  const [{ data, error }, { data: wider, error: comparisonError }, { data: reviewTimes, error: reviewError }, { data: team, error: teamError }, { data: series, error: seriesError }, { data: reconciliation, error: reconciliationError }, payments, submitted, waiting, documents, support, customerSupport, payouts, recent] = await Promise.all([
    client.rpc("operator_dashboard", { p_since: since }),
    // Previous period = (since - days .. since): the wider window minus the current one.
    client.rpc("operator_dashboard", { p_since: previousSince }),
    // Analysis time per operator: first decision of each request minus its submission (computed in the database).
    client.rpc("operator_review_times", { p_since: since }),
    client.rpc("operator_team"),
    client.rpc("operator_monthly_series", { p_months: 12, p_store_id: null }),
    client.rpc("operator_reconciliation_summary"),
    client.rpc("financial_report", { p_from: `${monthBefore(today, 11)}-01`, p_to: today }),
    client.from("applications").select("id", head).eq("status", "submitted"),
    client.from("applications").select("id", head).eq("status", "submitted").eq("customer_waiting", true),
    client.from("applications").select("id", head).eq("status", "needs_information"),
    client.from("support_tickets").select("id", head).eq("status", "open"),
    client.from("customer_requests").select("id", head).eq("status", "open"),
    client.from("store_payouts").select("id", head).eq("status", "failed"),
    client.from("applications").select("id, protocol, store_id, proposed_sale_amount_cents, submitted_at, customer_waiting").eq("status", "submitted").order("customer_waiting", { ascending: false }).order("submitted_at").limit(6),
  ]);
  const rows = ((data ?? []) as StoreRow[]).map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, typeof value === "string" && /_cents$|^(applications|approved|rejected|cancelled|sales)$/.test(key) ? Number(value) : value])) as StoreRow);
  const total = (key: keyof StoreRow) => rows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const widerTotal = (key: keyof StoreRow) => ((wider ?? []) as StoreRow[]).reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
  const previous = (key: keyof StoreRow) => widerTotal(key) - total(key);
  const delta = (key: keyof StoreRow, money = false) => {
    if (comparisonError) return "comparação indisponível";
    const before = previous(key), now = total(key);
    if (!before && !now) return "sem movimento nos dois períodos";
    const diff = now - before;
    const label = money ? formatCents(Math.abs(diff)) : String(Math.abs(diff));
    return `${diff >= 0 ? "+" : "−"}${label} vs. período anterior`;
  };
  const operatorEmail = new Map(((team ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const operatorRows = ((reviewTimes ?? []) as { operator_id: string; decisions: number; avg_minutes: number | null }[]).map((row) => ({ id: row.operator_id, name: operatorEmail.get(row.operator_id) ?? "Operador", count: Number(row.decisions), avg: row.avg_minutes == null ? null : Number(row.avg_minutes) }));
  const months = ((series ?? []) as { month: string; applications: number; approved: number; rejected: number; sales: number; sold_cents: number }[]).map((row) => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`)).replace(".", ""), approved: Number(row.approved), rejected: Number(row.rejected), sold: Number(row.sold_cents) }));
  const exceptions = ((reconciliation ?? []) as { item_count: number; amount_cents: number }[]).reduce((sum, row) => ({ count: sum.count + Number(row.item_count), amount: sum.amount + Number(row.amount_cents) }), { count: 0, amount: 0 });
  const bySales = [...rows].filter((row) => row.sold_cents > 0).sort((a, b) => b.sold_cents - a.sold_cents).slice(0, 5);
  const byOverdue = [...rows].filter((row) => row.open_cents > 0).sort((a, b) => b.overdue_cents / b.open_cents - a.overdue_cents / a.open_cents).slice(0, 5);
  const decided = total("approved") + total("rejected");
  const reviewed = rows.filter((row) => row.avg_review_minutes != null && row.applications > 0);
  const avgReview = reviewed.length
    ? reviewed.reduce((sum, row) => sum + Number(row.avg_review_minutes) * row.applications, 0) / reviewed.reduce((sum, row) => sum + row.applications, 0)
    : null;
  const consultedAt = new Date().toISOString();
  const role = membership.operator_role ?? "admin";
  const normalized = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const filtered = rows.filter(row => normalized(row.store_name).includes(normalized(search)));
  const pages = Math.max(1, Math.ceil(filtered.length / 20));
  const page = Math.min(pages, typeof params.pagina === "string" && /^\d{1,5}$/.test(params.pagina) ? Math.max(1, Number(params.pagina)) : 1);
  const visible = filtered.slice((page - 1) * 20, page * 20);
  const periodQuery: Record<string, string> = customDays ? { desde: customStart } : { periodo: period.key };
  const pageHref = (next: number) => `/operador/painel?${new URLSearchParams({ ...periodQuery, ...(search ? { q: search } : {}), pagina: String(next) })}#lojas`;
  const storeName = new Map(rows.map(row => [row.store_id, row.store_name]));
  const paymentMonths = ((payments.data ?? []) as MonthRow[]).map(row => ({ key: row.month, label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" }).format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`)).replace(".", ""), value: Number(row.entries_received_cents) + Number(row.installments_received_cents) }));
  const open = total("open_cents"), overdue = total("overdue_cents"), upcoming = Math.max(0, open - overdue);
  const sources = [[submitted, "fila"], [waiting, "clientes na loja"], [documents, "documentos pendentes"], [support, "suporte das lojas"], [customerSupport, "atendimento dos clientes"], [payouts, "falhas de repasse"]] as const;
  const failed = sources.flatMap(([result, label]) => result.error ? [label] : []);

  return <div className="page-content operator-dashboard">
    <header className="page-heading"><div><p className="eyebrow">Visão geral da operação</p><h1>Painel gerencial</h1><p>Acompanhe o dia, resolva pendências e veja os resultados.</p><p className="dashboard-stamp">Consultado em <time dateTime={consultedAt}>{formatDateTime(consultedAt)}</time> · Brasília</p></div><Link className="button-primary" href="/operador/caixa"><Inbox size={18} aria-hidden="true" /> Abrir caixa de entrada</Link></header>
    <nav className="dashboard-actions" aria-label="Ações rápidas"><Link className="button-secondary" href="/operador/fila"><FileText size={18} aria-hidden="true" />{operatorCan(role, "credit") ? "Analisar solicitações" : "Consultar solicitações"}</Link><Link className="button-secondary" href="/operador/busca"><Search size={18} aria-hidden="true" /> Localizar cliente</Link>{operatorCan(role, "finance") && <Link className="button-secondary" href="/operador/cobrancas"><Banknote size={18} aria-hidden="true" /> Registrar pagamento</Link>}{operatorCan(role, "admin") && <Link className="button-secondary" href="/operador/lojas/nova"><Store size={18} aria-hidden="true" /> Cadastrar loja</Link>}</nav>
    {failed.length > 0 && <ErrorNote retry>Não foi possível consultar: {failed.join(", ")}. “—” indica um dado indisponível.</ErrorNote>}
    <section aria-labelledby="dashboard-priorities"><div className="dashboard-section-head"><div><h2 id="dashboard-priorities">Atenção agora</h2><p>Pendências atuais, independentes do período escolhido.</p></div></div><div className="dashboard-priorities">
      <Link href="/operador/fila?filtro=na-loja"><Clock3 size={20} aria-hidden="true" /><span>Cliente esperando na loja<strong>{waiting.error ? "—" : waiting.count ?? 0}</strong><small>Abrir prioridades <ArrowRight size={14} aria-hidden="true" /></small></span></Link>
      <Link href="/operador/fila?filtro=aguardando"><FileText size={20} aria-hidden="true" /><span>Aguardando primeira análise<strong>{submitted.error ? "—" : submitted.count ?? 0}</strong><small>Abrir fila <ArrowRight size={14} aria-hidden="true" /></small></span></Link>
      <Link href="/operador/repasses?filtro=falhas"><AlertTriangle size={20} aria-hidden="true" /><span>Repasses com falha<strong>{payouts.error ? "—" : payouts.count ?? 0}</strong><small>Conferir repasses <ArrowRight size={14} aria-hidden="true" /></small></span></Link>
      <Link href="/operador/caixa"><Headset size={20} aria-hidden="true" /><span>Atendimentos sem resposta<strong>{support.error || customerSupport.error ? "—" : (support.count ?? 0) + (customerSupport.count ?? 0)}</strong><small>Clientes e lojas · abrir caixa <ArrowRight size={14} aria-hidden="true" /></small></span></Link>
    </div><Link className="button-secondary dashboard-document-link" href="/operador/fila?filtro=informacao">{documents.error ? "Documentos: consulta indisponível" : `${documents.count ?? 0} solicitação(ões) aguardando informações da loja`}<ArrowRight size={16} aria-hidden="true" /></Link></section>
    <section className="panel dashboard-controls" aria-labelledby="dashboard-period"><div className="dashboard-section-head"><div><h2 id="dashboard-period">Período dos resultados</h2><p>Desde {formatDay(since)}. Carteira e pendências mostram a situação atual.</p></div></div><div className="dashboard-actions"><FilterChips active={period.key} items={PERIODS.map(item => ({ key: item.key, label: item.label, href: `/operador/painel?periodo=${item.key}` }))} /><a className="button-secondary" href={`/operador/painel/exportar?${new URLSearchParams(periodQuery)}`}><Download size={16} aria-hidden="true" /> Exportar CSV</a></div><details className="dashboard-disclosure" open={Boolean(customDays)}><summary className="button-secondary">Escolher data inicial</summary><form method="get" className="dashboard-date-form"><div className="form-field"><label htmlFor="period-since">Desde</label><input id="period-since" type="date" name="desde" min={addDays(today, -730)} max={addDays(today, -1)} defaultValue={customDays ? customStart : ""} required /></div><button className="button-primary" type="submit">Aplicar período</button></form></details></section>
    {error && <ErrorNote retry>Não foi possível consultar os indicadores e a carteira. Os valores ficam indisponíveis até os dados carregarem.</ErrorNote>}
    {!error && <>
    <section aria-labelledby="dashboard-results"><div className="dashboard-section-head"><div><h2 id="dashboard-results">Resultados e carteira</h2><p>Movimentos do período e saldos atuais, identificados em cada cartão.</p></div></div><div className="metric-grid dashboard-main-metrics">
      <Metric label="Vendas financiadas" value={formatCents(total("sold_cents"))} note={`${total("sales")} venda(s) no período · ${delta("sold_cents", true)}`} icon={<TrendingUp size={18} aria-hidden="true" />} href="/operador/vendas" />
      <Metric label="Recebido no período" value={formatCents(total("received_cents"))} note={`${delta("received_cents", true)} · não é saldo bancário`} icon={<Banknote size={18} aria-hidden="true" />} href="/operador/relatorios" />
      <Metric label="Carteira em aberto" value={formatCents(open)} note="Saldo atual de parcelas não quitadas" icon={<Wallet size={18} aria-hidden="true" />} href="/operador/cobrancas" />
      <Metric label="Parcelas vencidas" value={formatCents(overdue)} note={`${percent(overdue, open)} da carteira atual em aberto`} icon={<AlertTriangle size={18} aria-hidden="true" />} href="/operador/vencidas" />
    </div></section>
    <section className="panel dashboard-block" aria-labelledby="portfolio-title"><div className="dashboard-section-head"><div><h2 id="portfolio-title">Situação da carteira atual</h2><p>Parcelas em aberto de todas as lojas carregadas.</p></div><Link className="button-secondary" href="/operador/cobrancas">Consultar parcelas</Link></div>{open > 0 ? <><div className="dashboard-portfolio-bar" role="img" aria-label={`A vencer: ${formatCents(upcoming)}. Vencido: ${formatCents(overdue)}.`}><span style={{ width: `${upcoming / open * 100}%` }} /><span style={{ width: `${Math.min(100, overdue / open * 100)}%` }} /></div><dl className="dashboard-portfolio-values"><div><dt>A vencer, incluindo hoje</dt><dd>{formatCents(upcoming)}</dd></div><div><dt>Vencido</dt><dd>{formatCents(overdue)}</dd></div></dl></> : <p className="empty-state is-compact">Nenhuma parcela em aberto neste recorte.</p>}</section>

    <details className="panel dashboard-block dashboard-disclosure"><summary className="button-secondary">Análise, repasses e valores retidos</summary>
    <div className="metric-grid dashboard-secondary-metrics">
      <Metric label="Taxa de aprovação" value={percent(total("approved"), decided)} note={`${total("approved")} aprovadas · ${total("rejected")} recusadas · ${total("applications")} recebidas`} icon={<CheckCircle2 size={16} aria-hidden="true" />} href="/operador/fila" />
      <Metric label="Tempo médio de análise" value={minutes(avgReview)} note="Do envio à primeira decisão" icon={<Clock3 size={16} aria-hidden="true" />} />
      <Metric label="Repasses a enviar" value={formatCents(total("payout_pending_cents"))} note="pendentes, em processamento ou com falha" icon={<Banknote size={16} />} href="/operador/repasses" />
      <Metric label="Repassado no período" value={formatCents(total("payout_completed_cents"))} note={`concluídos · ${delta("payout_completed_cents", true)}`} icon={<CheckCircle2 size={16} />} href="/operador/repasses?filtro=concluidos" />
      <Metric label="Retido no período" value={formatCents(total("credmais_share_cents"))} note="Acréscimo das parcelas e comissão sobre o produto" icon={<Banknote size={16} aria-hidden="true" />} href="/operador/relatorios" />
      <Metric label="Exceções de dinheiro" value={reconciliationError ? "—" : exceptions.count} note={reconciliationError ? "Consulta indisponível" : exceptions.count ? `${formatCents(exceptions.amount)} a conferir na conciliação` : "Nada a conferir"} icon={<Scale size={16} />} accent={exceptions.count > 0} href="/operador/conciliacao" />
    </div>{reconciliationError && <ErrorNote retry>Não foi possível consultar a conciliação.</ErrorNote>}</details>
    </>}

    <section aria-labelledby="dashboard-history"><div className="dashboard-section-head"><div><h2 id="dashboard-history">Evolução dos últimos 12 meses</h2><p>Histórico mensal independente do filtro de resultados acima.</p></div><Link className="button-secondary" href="/operador/relatorios">Abrir relatórios</Link></div><div className="dashboard-columns">
      <section className="panel dashboard-block">{seriesError ? <ErrorNote retry>Não foi possível carregar as vendas por mês.</ErrorNote> : <MonthBars title="Vendido por mês" caption="Valor vendido, últimos 12 meses" points={months.map(row => ({ key: row.key, label: row.label, value: row.sold, display: formatCents(row.sold) }))} />}</section>
      <section className="panel dashboard-block">{payments.error ? <ErrorNote retry>Não foi possível carregar os recebimentos por mês.</ErrorNote> : <MonthBars title="Recebimentos por mês" caption="Entradas e parcelas recebidas, últimos 12 meses" points={paymentMonths.map(row => ({ ...row, display: formatCents(row.value) }))} />}</section>
    </div></section>
    <section className="panel dashboard-block" aria-labelledby="dashboard-queue"><div className="dashboard-section-head"><div><h2 id="dashboard-queue">Próximas análises</h2><p>Até 6 solicitações: cliente esperando na loja primeiro, depois as mais antigas.</p></div><Link className="button-secondary" href="/operador/fila">Ver fila completa</Link></div>{recent.error ? <ErrorNote retry>Não foi possível carregar as solicitações.</ErrorNote> : recent.data?.length ? <ul className="dashboard-worklist">{recent.data.map(row => <li key={row.id}><div><strong>{row.protocol}</strong><span>{storeName.get(row.store_id) ?? "Loja"} · {formatCents(Number(row.proposed_sale_amount_cents))}</span><small>{row.customer_waiting ? "Cliente esperando na loja · " : ""}{row.submitted_at ? waitLabel(row.submitted_at) : "Aguardando análise"}</small></div><Link className="button-secondary" href={`/operador/solicitacoes/${row.id}`}>{operatorCan(role, "credit") ? "Analisar solicitação" : "Abrir solicitação"}<ArrowRight size={16} aria-hidden="true" /></Link></li>)}</ul> : <p className="empty-state is-compact">Nenhuma solicitação aguardando a primeira análise.</p>}</section>

    <details className="panel dashboard-block dashboard-disclosure"><summary className="button-secondary">Ver análise por operador e destaques das lojas</summary><div className="dashboard-columns">
      <section className="panel">
        <div className="panel-header"><div><h2>Análise por operador</h2><p>Primeira decisão de cada solicitação no período</p></div><span className="count-pill">{operatorRows.length}</span></div>
        {reviewError ? <ErrorNote retry>Não foi possível carregar as decisões por operador.</ErrorNote> : <>{teamError && <ErrorNote>Os nomes da equipe estão indisponíveis.</ErrorNote>}{operatorRows.length === 0 ? <p className="empty-state">Nenhuma decisão no período.</p> : <ul className="action-list">{operatorRows.map((row) => <li key={row.id} className="action-item"><div className="min-w-0"><strong>{row.name}</strong><small>{row.count} decisão(ões)</small></div><strong className="shrink-0">{minutes(row.avg)}</strong></li>)}</ul>}</>}
      </section>
      <section className="panel">
        <div className="panel-header"><div><h2>Ranking de lojas</h2><p>Mais vendas no período e maior atraso na carteira atual</p></div></div>
        {error ? <ErrorNote>Os resultados das lojas estão indisponíveis.</ErrorNote> : <div className="grid gap-4 px-3 pb-3 sm:grid-cols-2">
          <div className="ranking-block"><h3 className="ranking-title">Mais vendem no período</h3>
          <ol className="ranking-list">{bySales.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link><strong>{formatCents(row.sold_cents)}</strong></li>)}{bySales.length === 0 && <li className="text-muted">Sem vendas.</li>}</ol>
          </div><div className="ranking-block"><h3 className="ranking-title">Maior atraso na carteira</h3><ol className="ranking-list is-bad">{byOverdue.map((row, index) => <li key={row.store_id}><span>{index + 1}</span><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link><strong>{percent(row.overdue_cents, row.open_cents)}</strong></li>)}{byOverdue.length === 0 && <li className="text-muted">Sem carteira.</li>}</ol></div>
        </div>}
      </section>
    </div><section className="dashboard-approval-history">{seriesError ? <ErrorNote retry>Não foi possível carregar a aprovação mensal.</ErrorNote> : <MonthBars title="Taxa de aprovação por mês" caption="Últimos 12 meses, pelo mês de envio; independente do filtro acima" points={months.map(row => ({ key: row.key, label: row.label, value: row.approved + row.rejected ? row.approved / (row.approved + row.rejected) * 100 : 0, display: row.approved + row.rejected ? percent(row.approved, row.approved + row.rejected) : "Sem decisões" }))} />}</section></details>

    {!error && <section className="panel dashboard-block" id="lojas">
      <div className="dashboard-section-head"><div><h2>Resultados por loja</h2><p>{period.label} · {filtered.length} loja(s). A busca filtra apenas esta lista.</p></div></div>
      <form method="get" action="/operador/painel#lojas" className="dashboard-store-search">{Object.entries(periodQuery).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}<div className="form-field"><label htmlFor="dashboard-store">Buscar nesta lista de lojas</label><input id="dashboard-store" name="q" type="search" defaultValue={search} maxLength={100} placeholder="Nome da loja" /></div><button className="button-primary" type="submit"><Search size={16} aria-hidden="true" /> Buscar</button>{search && <Link className="button-secondary" href={`/operador/painel?${new URLSearchParams(periodQuery)}#lojas`}>Limpar busca</Link>}</form>
      {rows.length >= 1000 && <p className="info-banner">A consulta atingiu 1.000 lojas. Os indicadores usam somente os registros carregados; confira o recorte nos relatórios.</p>}
      {visible.length === 0 && <p className="empty-state">{search ? "Nenhuma loja corresponde à busca." : "Nenhuma loja cadastrada."}</p>}
      {visible.length > 0 && <div className="dashboard-table-wrap"><table className="data-table money-table dashboard-stores-table">
        <thead><tr><th>Loja</th><th>Propostas</th><th>Aprovação</th><th>Análise média</th><th>Vendas</th><th className="is-money">Vendido</th><th className="is-money">Recebido</th><th className="is-money">Em aberto</th><th className="is-money">Vencido</th><th className="is-money">A repassar</th></tr></thead>
        <tbody>{visible.map((row) => <tr key={row.store_id}>
          <td data-label="Loja"><strong>{row.store_name}</strong>{!row.store_active && <small>Suspensa</small>}<Link href={`/operador/lojas/${row.store_id}`} className="button-secondary" aria-label={`Abrir loja ${row.store_name}`}>Abrir loja <ArrowRight size={16} aria-hidden="true" /></Link><details className="dashboard-store-details"><summary className="button-secondary">Mais indicadores</summary><dl><div><dt>Solicitações</dt><dd>{row.applications} · {row.cancelled} cancelada(s)</dd></div><div><dt>Aprovação</dt><dd>{percent(row.approved, row.approved + row.rejected)}</dd></div><div><dt>Análise média</dt><dd>{minutes(row.avg_review_minutes)}</dd></div><div><dt>Vendas</dt><dd>{row.sales}</dd></div><div><dt>Recebido no período</dt><dd>{formatCents(row.received_cents)}</dd></div><div><dt>Retido no período</dt><dd>{formatCents(row.credmais_share_cents)}</dd></div><div><dt>Repasses a enviar · atual</dt><dd>{formatCents(row.payout_pending_cents)}</dd></div></dl></details></td>
          <td data-label="Solicitações">{row.applications}<small>{row.cancelled ? `${row.cancelled} cancelada(s)` : ""}</small></td>
          <td data-label="Aprovação">{percent(row.approved, row.approved + row.rejected)}<small>{row.approved} / {row.approved + row.rejected}</small></td>
          <td data-label="Análise média">{minutes(row.avg_review_minutes)}</td>
          <td data-label="Vendas">{row.sales}</td>
          <td data-label="Vendido no período" className="is-money font-bold">{formatCents(row.sold_cents)}</td>
          <td data-label="Recebido no período" className="is-money">{formatCents(row.received_cents)}<small>retido {formatCents(row.credmais_share_cents)}</small></td>
          <td data-label="Em aberto · atual" className="is-money">{formatCents(row.open_cents)}</td>
          <td data-label="Vencido · atual" className={`is-money ${row.overdue_cents ? "font-semibold text-[var(--bad)]" : ""}`}>{formatCents(row.overdue_cents)}<small>{percent(row.overdue_cents, row.open_cents)}</small></td>
          <td data-label="A enviar · atual" className="is-money">{formatCents(row.payout_pending_cents)}</td>
        </tr>)}</tbody>
      </table></div>}
      {pages > 1 && <nav className="dashboard-pagination" aria-label="Páginas de lojas">{page > 1 && <Link className="button-secondary" href={pageHref(page - 1)}><ChevronLeft size={16} aria-hidden="true" /> Anterior</Link>}<span>Página {page} de {pages}</span>{page < pages && <Link className="button-secondary" href={pageHref(page + 1)}>Próxima<ChevronRight size={16} aria-hidden="true" /></Link>}</nav>}
    </section>}
    <p className="page-footnote">Aprovação = aprovadas ÷ (aprovadas + recusadas) entre as propostas recebidas no período. Recebido inclui entradas e parcelas pagas no período; o valor retido é a parte que não vai para a loja (acréscimo das parcelas + comissão sobre o produto).</p>
  </div>;
}
