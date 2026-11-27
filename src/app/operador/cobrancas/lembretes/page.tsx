import { queryText } from "@/lib/ui/search-params.mjs";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import Link from "next/link";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { manageScheduledNotification } from "@/app/actions/financial-management";
import { CheckCircle2, RotateCcw, Search } from "lucide-react";
import { retryNotification } from "@/app/actions/applications";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { getAnyConnectionState, getEvolutionConfigs } from "@/lib/whatsapp/evolution";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { reminderKindLabel } from "@/lib/billing/late-charges";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { formatCents, formatDay, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import "./lembretes.css";

const clock = () => Date.now();
const STATUS = {
  scheduled: { label: "Programada", tone: "status-pending" },
  sending: { label: "Enviando", tone: "status-review" },
  sent: { label: "Enviada", tone: "status-approved" },
  failed: { label: "Falhou", tone: "status-declined" },
  cancelled: { label: "Cancelada", tone: "status-review" },
} as Record<string, { label: string; tone: string }>;
const FILTERS = [
  { key: "falhas", label: "Falhas", statuses: ["failed"] },
  { key: "programadas", label: "Programadas", statuses: ["scheduled"] },
  { key: "enviando", label: "Em processamento", statuses: ["sending"] },
  { key: "enviadas", label: "Enviadas", statuses: ["sent"] },
  { key: "todas", label: "Todas", statuses: null },
] as { key: string; label: string; statuses: string[] | null }[];
const CHANNELS = [{ key: "", label: "Todos os canais" }, { key: "email", label: "E-mail" }, { key: "whatsapp", label: "WhatsApp" }];

/** Automatic collection notices: failures first, then the queue of notices as cards, the delivery by channel and the reminder ladder. */
export default async function OperatorBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; reagendado?: string; filtro?: string; canal?: string; q?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const params = await searchParams;
  // Status counts come from the database, so old history never hides new failures.
  const statusCount = (status: string) => client.from("notification_jobs").select("id", { count: "exact", head: true }).eq("status", status);
  const [failedResult, scheduledResult, sendingResult, sentResult] = await Promise.all(["failed", "scheduled", "sending", "sent"].map(statusCount));
  const counts: Record<string, number> = {
    failed: failedResult.count ?? 0, scheduled: scheduledResult.count ?? 0, sending: sendingResult.count ?? 0, sent: sentResult.count ?? 0,
  };
  const failedCount = counts.failed;
  const countsUnavailable = [failedResult, scheduledResult, sendingResult, sentResult].some((result) => result.error || result.count === null);
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? (failedCount ? FILTERS[0] : FILTERS[1]);
  const channel = CHANNELS.find((item) => item.key && item.key === params.canal)?.key ?? "";
  let listQuery = client.from("notification_jobs").select("id, store_id, installment_id, agreement_installment_id, channel, scheduled_on, status, attempts, last_error_code, provider_message_id, sent_at, reminder_kind");
  if (filter.statuses) listQuery = listQuery.in("status", filter.statuses);
  if (channel) listQuery = listQuery.eq("channel", channel);
  // Pending work oldest first; failures, sent and "all" newest first.
  const ascending = filter.key === "programadas" || filter.key === "enviando";
  const { data: jobs, error } = await listQuery.order("scheduled_on", { ascending }).order("id").limit(500);
  const all = jobs ?? [];
  const installmentIds = [...new Set(all.flatMap((job) => job.installment_id ? [job.installment_id] : []))];
  const agreementInstallmentIds = [...new Set(all.flatMap((job) => job.agreement_installment_id ? [job.agreement_installment_id] : []))];
  const storeIds = [...new Set(all.map((job) => job.store_id))];
  const [{ data: installments }, { data: stores }, { data: agreementItems }] = await Promise.all([
    selectByIds<{ id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; boleto_url: string | null }>(client, "installments", "id, sale_id, installment_number, due_on, amount_cents, boleto_url", installmentIds),
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", storeIds),
    selectByIds<{ id: string; agreement_id: string; number: number; due_on: string; amount_cents: number; boleto_url: string | null }>(client, "agreement_installments", "id, agreement_id, number, due_on, amount_cents, boleto_url", agreementInstallmentIds),
  ]);
  const { data: agreementRows } = await selectByIds<{ id: string; sale_id: string }>(client, "agreements", "id, sale_id", [...new Set(agreementItems.map((item) => item.agreement_id))]);
  const agreementSale = new Map(agreementRows.map((row) => [row.id, row.sale_id]));
  // One lookup for both targets: regular installments and agreement installments ("acordo").
  type Target = { sale_id: string; label: string; amount_cents: number; boleto_url: string | null };
  const installmentById = new Map<string, Target>([
    ...installments.map((item) => [item.id, { sale_id: item.sale_id, label: String(item.installment_number), amount_cents: item.amount_cents, boleto_url: item.boleto_url }] as const),
    ...agreementItems.map((item) => [item.id, { sale_id: agreementSale.get(item.agreement_id) ?? "", label: `acordo ${item.number}`, amount_cents: item.amount_cents, boleto_url: item.boleto_url }] as const),
  ]);
  const targetOf = (job: { installment_id: string | null; agreement_installment_id: string | null }) => installmentById.get(job.installment_id ?? job.agreement_installment_id ?? "");
  const storeName = new Map(stores.map((item) => [item.id, item.name]));
  const sales = await loadSaleContexts(client, [...installmentById.values()].map((item) => item.sale_id).filter(Boolean));

  const rawQuery = queryText(params.q);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const rows = q ? all.filter((job) => {
    const sale = sales.get(targetOf(job)?.sale_id ?? "");
    return [sale?.customerName, sale?.protocol, storeName.get(job.store_id)].some((value) => value?.toLocaleLowerCase("pt-BR").includes(q));
  }) : all;
  const pageSize = 50;
  const page = Math.min(positivePage(params.pagina), Math.max(1, Math.ceil(rows.length / pageSize)));
  const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);
  const countOf = (status: string) => counts[status] ?? 0;
  const hrefFor = (key: string, canalKey = channel) => {
    const search = new URLSearchParams({ filtro: key });
    if (canalKey) search.set("canal", canalKey);
    if (rawQuery) search.set("q", rawQuery);
    return `/operador/cobrancas/lembretes?${search}`;
  };
  const pageHref = (target: number) => `${hrefFor(filter.key)}${target > 1 ? `&pagina=${target}` : ""}`;
  // Collection ladder (settings), what is scheduled at each step, and per-channel delivery of the last 7 days.
  const since = new Date(clock() - 7 * 86_400_000).toISOString();
  const [{ data: policy, error: policyError }, { data: scheduledKinds, count: kindsCount, error: kindsError }, { data: recent, count: recentCount, error: recentError }] = await Promise.all([
    client.from("platform_settings").select("reminder_days_before, overdue_reminder_days").eq("singleton", true).maybeSingle(),
    client.from("notification_jobs").select("reminder_kind", { count: "exact" }).eq("status", "scheduled").limit(1000),
    client.from("notification_jobs").select("channel, status", { count: "exact" }).in("status", ["sent", "failed"]).gte("updated_at", since).limit(1000),
  ]);
  const recentComplete = !recentError && recentCount === (recent?.length ?? 0);
  const kindsComplete = !kindsError && kindsCount === (scheduledKinds?.length ?? 0);
  const before = Number(policy?.reminder_days_before ?? 0), after = ((policy?.overdue_reminder_days ?? []) as number[]);
  const ladder = [...(before > 0 ? [`before_${before}`] : []), "due", ...after.map((day) => `overdue_${day}`)].map((kind) => ({ kind, label: reminderKindLabel(kind), scheduled: ((scheduledKinds ?? []) as { reminder_kind: string }[]).filter((row) => row.reminder_kind === kind).length }));
  const channelStats = (key: string) => { const list = ((recent ?? []) as { channel: string; status: string }[]).filter((row) => row.channel === key); return { sent: list.filter((row) => row.status === "sent").length, failed: list.filter((row) => row.status === "failed").length }; };
  const whatsappConfig = (await getEvolutionConfigs()).length > 0;
  const whatsappState = await getAnyConnectionState();
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const delivered = countOf("sent"), totalDone = countOf("sent") + failedCount;
  const rate = totalDone ? Math.round(delivered / totalDone * 100) : 0;
  const channelMax = Math.max(1, ...["email", "whatsapp"].flatMap((key) => [channelStats(key).sent, channelStats(key).failed]));
  const channelList = [
    { key: "whatsapp", label: "WhatsApp", state: whatsappState === "open" ? "Conectado" : whatsappConfig ? "Desconectado" : "Não configurado", ok: whatsappState === "open" },
    { key: "email", label: "E-mail", state: emailReady ? "Pronto" : "Não configurado", ok: emailReady },
  ];

  return <div className="page-content ob-page lm-page">
    <FinanceHeading title="Avisos automáticos" description="Acompanhe os lembretes e confira falhas por canal." backHref="/operador/financeiro" />
    <OperatorRelatedNav current="lembretes" role={membership.operator_role} />
    {params.reagendado && <div className="info-banner">Notificação recolocada na fila. O cron vai tentar enviá-la na próxima execução.</div>}
    {params.erro && <ErrorNote>Não foi possível reagendar a notificação. Atualize os dados e tente novamente.</ErrorNote>}
    {countsUnavailable && <ErrorNote retry>Parte das contagens de avisos está indisponível.</ErrorNote>}

    <FinanceSummary label="Fila de lembretes de todas as lojas" metrics={[
      { label: "Falhas", value: failedResult.error || failedResult.count === null ? "Indisponível" : failedCount, detail: "Revise o motivo antes de reagendar", href: "/operador/cobrancas/lembretes?filtro=falhas" },
      { label: "Programadas", value: scheduledResult.error || scheduledResult.count === null ? "Indisponível" : countOf("scheduled"), href: "/operador/cobrancas/lembretes?filtro=programadas" },
      { label: "Em processamento", value: sendingResult.error || sendingResult.count === null ? "Indisponível" : countOf("sending"), href: "/operador/cobrancas/lembretes?filtro=enviando" },
      { label: "Aceitas pelo provedor", value: sentResult.error || sentResult.count === null ? "Indisponível" : delivered, href: "/operador/cobrancas/lembretes?filtro=enviadas" },
    ]} />

    <div className="lm-main">
      <section className="ob-card lm-list" aria-labelledby="lm-list-title">
        <div className="ob-head"><div><h2 id="lm-list-title">Fila de avisos</h2><p>{filter.label}{channel ? ` · ${CHANNELS.find((item) => item.key === channel)?.label}` : ""} · até 500 envios{q ? " · busca nesta lista" : ""}</p></div><span className="ob-chip is-on">{rows.length}</span></div>
        <nav className="ob-chips" aria-label="Situação dos envios">{FILTERS.map((item) => <Link key={item.key} className="ob-chip" href={hrefFor(item.key)} aria-current={item.key === filter.key ? "page" : undefined}>{item.label}{item.statuses ? ` · ${item.statuses.reduce((total, status) => total + countOf(status), 0)}` : ""}</Link>)}</nav>
        <form method="get" className="lm-filters" role="search">
          <input type="hidden" name="filtro" value={filter.key} />
          <div className="ob-search"><Search size={16} aria-hidden="true" /><label className="screen-reader-only" htmlFor="billing-search">Buscar cliente, protocolo ou loja</label><input id="billing-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" /><button className="ob-chip" type="submit">Buscar</button></div>
          <label className="lm-channel">Canal<select name="canal" defaultValue={channel}>{CHANNELS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        </form>
        {error && <ErrorNote retry>Não foi possível carregar a fila de lembretes.</ErrorNote>}
        {!error && rows.length === 0 && <div className="lm-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nenhum envio neste filtro</strong><span>{filter.key === "falhas" ? "Quando um aviso falhar, ele aparece aqui para reagendar." : "Os avisos entram na fila quando a parcela tem boleto e a régua de cobrança marca a data."}</span><Link className="ob-btn is-dark" href={hrefFor("todas")}>Ver todos os envios</Link></div>}
        <ul className="lm-cards">{pageRows.map((job) => {
          const installment = targetOf(job);
          const sale = sales.get(installment?.sale_id ?? "");
          const status = STATUS[job.status] ?? { label: job.status, tone: "status-review" };
          const uncertain = job.status === "sending" || (job.status === "failed" && (job.last_error_code === "delivery_result_unknown" || job.provider_message_id || job.sent_at));
          return <li key={job.id} className={`lm-card${job.status === "failed" ? " is-failed" : ""}`}>
            <div className="lm-card-top"><span className={`status-pill ${uncertain ? "status-review" : status.tone}`}>{uncertain ? "Conferir no provedor" : status.label}</span><span className="ob-chip">{job.channel === "email" ? "E-mail" : "WhatsApp"}</span></div>
            <div className="lm-who">{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol} · {storeName.get(job.store_id) ?? "Loja"}</small></div>
            <dl className="lm-facts">
              <div><dt>Aviso</dt><dd>{reminderKindLabel(job.reminder_kind)}</dd></div>
              <div><dt>Agendado</dt><dd>{formatDay(job.scheduled_on)}</dd></div>
              <div><dt>Parcela</dt><dd>{installment ? <>{installment.label.startsWith("acordo") ? installment.label : `${installment.label}/${sale?.installmentCount ?? "—"}`} · {formatCents(installment.amount_cents)}</> : "—"}</dd></div>
              <div><dt>Tentativas</dt><dd>{job.attempts}</dd></div>
            </dl>
            <p className="lm-detail">{job.last_error_code ? <>Motivo: <code>{job.last_error_code}</code></> : job.sent_at ? `Aceito pelo provedor em ${formatDateTime(job.sent_at)}` : installment ? (installment.boleto_url ? "Boleto registrado" : "Sem boleto") : "—"}</p>
            {uncertain && <p className="lm-detail">Confira o resultado no provedor. Envio incerto não pode ser repetido por aqui; solicite conciliação ao responsável.</p>}
            <div className="lm-acts">
              {installment?.sale_id && <Link href={`/crediario/carnes/${installment.sale_id}`} className="ob-chip">Abrir carnê</Link>}
              {canFinance && job.status === "failed" && job.last_error_code !== "delivery_result_unknown" && !job.provider_message_id && !job.sent_at && <form action={retryNotification}><input type="hidden" name="job_id" value={job.id} /><button className="ob-btn is-dark" type="submit"><RotateCcw size={13} aria-hidden="true" /> Reagendar</button></form>}
              {canFinance && job.status === "scheduled" && <ActionMenu>
                <FinancialForm action={manageScheduledNotification} hidden={{ id: job.id, mode: "reschedule", previous_on: job.scheduled_on }} label="Reagendar" warning="Muda a data deste envio ainda programado. Se o processamento já começou, a alteração será recusada." confirmLabel="Confirmo a nova data do envio">
                  <label>Data do envio<input name="scheduled_on" type="date" min={today} defaultValue={job.scheduled_on < today ? today : job.scheduled_on} required /></label>
                </FinancialForm>
                <FinancialForm action={manageScheduledNotification} hidden={{ id: job.id, mode: "cancel", previous_on: job.scheduled_on }} label="Cancelar envio" warning="Cancela somente este lembrete programado. A dívida e os demais lembretes continuam válidos." confirmLabel="Confirmo o cancelamento deste envio" />
              </ActionMenu>}
            </div>
          </li>;
        })}</ul>
        <ListPagination page={page} count={rows.length} pageSize={pageSize} href={pageHref} label="Páginas dos avisos" />
        {all.length >= 500 && <p className="ob-quiet">A fila mostra os 500 envios mais recentes deste filtro e a busca vale só para eles.</p>}
      </section>

      <aside aria-label="Diagnóstico dos avisos"><details className="ob-card"><summary className="disclosure-button">Diagnóstico de envios</summary><div className="lm-side">
        <section className="ob-card"><div className="ob-head"><div><h2>Taxa de aceite pelo provedor</h2><p>Envios aceitos em relação a aceitos e falhas. Não confirma entrega no aparelho.</p></div></div>
          {countsUnavailable ? <ErrorNote retry>Contagem indisponível.</ErrorNote> : <div className="lm-rate"><strong className="ob-big">{totalDone ? <CountUp value={rate} format="percent" /> : "—"}</strong><span className="ob-track" aria-hidden="true"><i className="om-grow" style={{ width: `${rate}%` }} /></span><small>{delivered} aceita(s) pelo provedor · {failedCount} falha(s)</small></div>}
        </section>
        <section className="ob-card"><div className="ob-head"><div><h2>Canais nos últimos 7 dias</h2><p>Enviados e falhas por canal</p></div></div>
          <ul className="lm-channels">{channelList.map((item) => { const stats = channelStats(item.key); return <li key={item.key} className={item.ok ? undefined : "is-off"}>
            <header><strong>{item.label}</strong><span>{item.state}</span></header>
            {recentComplete ? <ul className="ob-bars"><li><div><span>Aceitos</span><span className="ob-track"><i className="om-grow" style={{ width: `${stats.sent / channelMax * 100}%` }} /></span><b>{stats.sent}</b></div></li><li><div><span>Falhas</span><span className="ob-track"><i className="om-grow lm-bad" style={{ width: `${stats.failed / channelMax * 100}%` }} /></span><b>{stats.failed}</b></div></li></ul> : <small>Contagem dos últimos sete dias indisponível ou acima do limite.</small>}
          </li>; })}</ul>
        </section>
        <section className="ob-card" aria-labelledby="ladder-title"><div className="ob-head"><div><h2 id="ladder-title">Régua de cobrança</h2><p>Quando cada aviso sai e quantos estão programados</p></div></div>
          {policyError || !policy ? <ErrorNote retry>Não foi possível carregar a régua.</ErrorNote> : <ol className="lm-ladder">{ladder.map((step) => <li key={step.kind} className={step.kind === "due" ? "is-due" : undefined}><i aria-hidden="true" /><strong>{step.label}</strong><span>{kindsComplete ? `${step.scheduled} programado(s)` : "Contagem indisponível"}</span></li>)}</ol>}
        </section>
      </div></details></aside>
    </div>
    <FinanceTools title="Ferramentas dos avisos" items={[
      { label: "Régua de cobrança", description: "Consulte ou ajuste, conforme o seu papel, os dias de lembrete.", href: "/operador/configuracoes/cobranca" },
      ...(operatorCan(membership.operator_role, "admin") ? [{ label: "Conexões do WhatsApp", description: "Confira a conexão dos remetentes e a contingência.", href: "/operador/whatsapp" }] : []),
      { label: "Cobrança de hoje", description: "Use os canais disponíveis para contato na fila prioritária.", href: "/operador/cobranca-hoje" },
    ]} />
    <p className="ob-quiet">O envio só acontece com boleto emitido e link HTTPS. O cron do VPS faz as tentativas automáticas; resultados ambíguos não são repetidos para evitar mensagem duplicada.</p>
  </div>;
}
