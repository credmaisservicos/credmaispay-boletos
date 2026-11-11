import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { manageScheduledNotification } from "@/app/actions/financial-management";
import { RotateCcw, Search } from "lucide-react";
import { retryNotification } from "@/app/actions/applications";
import { RingChart } from "@/components/charts";
import { ErrorNote, FilterChips } from "@/components/ui";
import { getConnectionState, getEvolutionConfig } from "@/lib/whatsapp/evolution";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { reminderKindLabel } from "@/lib/billing/late-charges";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { formatCents, formatDay, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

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

export default async function OperatorBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; reagendado?: string; filtro?: string; q?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const today = todayInBrazil();
  const params = await searchParams;
  // Status counts come from the database, so old history never hides new failures.
  const statusCount = (status: string) => client.from("notification_jobs").select("id", { count: "exact", head: true }).eq("status", status);
  const [failedResult, scheduledResult, sendingResult, sentResult] = await Promise.all(["failed", "scheduled", "sending", "sent"].map(statusCount));
  const counts: Record<string, number> = {
    failed: failedResult.count ?? 0, scheduled: scheduledResult.count ?? 0, sending: sendingResult.count ?? 0, sent: sentResult.count ?? 0,
  };
  const failedCount = counts.failed;
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? (failedCount ? FILTERS[0] : FILTERS[1]);
  let listQuery = client.from("notification_jobs").select("id, store_id, installment_id, agreement_installment_id, channel, scheduled_on, status, attempts, last_error_code, provider_message_id, sent_at, reminder_kind");
  if (filter.statuses) listQuery = listQuery.in("status", filter.statuses);
  // Pending work oldest first; failures, sent and "all" newest first.
  const ascending = filter.key === "programadas" || filter.key === "enviando";
  const { data: jobs, error } = await listQuery.order("scheduled_on", { ascending }).limit(500);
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
  const hrefFor = (key: string) => {
    const search = new URLSearchParams({ filtro: key });
    if (rawQuery) search.set("q", rawQuery);
    return `/operador/cobrancas/lembretes?${search}`;
  };
  const pageHref = (target: number) => `${hrefFor(filter.key)}${target > 1 ? `&pagina=${target}` : ""}`;
  // Collection ladder (settings), what is scheduled at each step, and per-channel delivery of the last 7 days.
  const since = new Date(clock() - 7 * 86_400_000).toISOString();
  const [{ data: policy }, { data: scheduledKinds }, { data: recent }] = await Promise.all([
    client.from("platform_settings").select("reminder_days_before, overdue_reminder_days").eq("singleton", true).maybeSingle(),
    client.from("notification_jobs").select("reminder_kind").eq("status", "scheduled").limit(10000),
    client.from("notification_jobs").select("channel, status").in("status", ["sent", "failed"]).gte("updated_at", since).limit(10000),
  ]);
  const before = Number(policy?.reminder_days_before ?? 0), after = ((policy?.overdue_reminder_days ?? []) as number[]);
  const ladder = [...(before > 0 ? [`before_${before}`] : []), "due", ...after.map((day) => `overdue_${day}`)].map((kind) => ({ kind, label: reminderKindLabel(kind), scheduled: ((scheduledKinds ?? []) as { reminder_kind: string }[]).filter((row) => row.reminder_kind === kind).length }));
  const channelStats = (channel: string) => { const list = ((recent ?? []) as { channel: string; status: string }[]).filter((row) => row.channel === channel); return { sent: list.filter((row) => row.status === "sent").length, failed: list.filter((row) => row.status === "failed").length }; };
  const whatsappConfig = getEvolutionConfig();
  const whatsappState = whatsappConfig ? await getConnectionState(whatsappConfig).catch(() => "unknown") : "off";
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const delivered = countOf("sent"), totalDone = countOf("sent") + failedCount;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Avisos automáticos</h1><p>Lembretes por e-mail e WhatsApp conforme a régua de cobrança (Configurações). Falhas podem ser reagendadas manualmente.</p></div></div>
    {params.reagendado && <div className="info-banner">Notificação recolocada na fila. O cron vai tentar enviá-la na próxima execução.</div>}
    {params.erro && <div className="form-error mb-4">Não foi possível reagendar a notificação. Atualize os dados e tente novamente.</div>}

    <section className="panel ladder" aria-labelledby="ladder-title">
      <div className="panel-header"><div><h2 id="ladder-title">Régua de cobrança</h2><p>Quando cada aviso sai e quantos estão programados · ajuste em Configurações › Cobrança</p></div><Link className="button-secondary" href="/operador/configuracoes/cobranca">Ajustar régua</Link></div>
      <ol className="ladder-track">{ladder.map((step) => <li key={step.kind} className={step.kind === "due" ? "is-due" : step.kind.startsWith("before") ? "is-before" : "is-after"}><i aria-hidden="true" /><strong>{step.label}</strong><span>{step.scheduled} programado(s)</span></li>)}</ol>
    </section>
    <div className="notice-band">
      <nav className="queue-flow notice-flow" aria-label="Situação dos envios">
        <Link href={hrefFor("programadas")} aria-current={filter.key === "programadas" ? "page" : undefined}><small>Programadas</small><strong>{countOf("scheduled")}</strong><span>saem na data agendada</span></Link>
        <Link href={hrefFor("enviando")} aria-current={filter.key === "enviando" ? "page" : undefined}><small>Em processamento</small><strong>{countOf("sending")}</strong><span>esperando confirmação</span></Link>
        <Link href={hrefFor("enviadas")} aria-current={filter.key === "enviadas" ? "page" : undefined}><small>Enviadas</small><strong>{countOf("sent")}</strong><span>e-mail e WhatsApp</span></Link>
        <Link href={hrefFor("falhas")} aria-current={filter.key === "falhas" ? "page" : undefined} className={failedCount ? "is-hot" : undefined}><small>Falhas</small><strong>{failedCount}</strong><span>revise e reagende</span></Link>
      </nav>
      <section className="panel"><RingChart title="Taxa de entrega" caption="Enviadas sobre enviadas e falhas" share={totalDone ? delivered / totalDone : 0} center={totalDone ? `${Math.round(delivered / totalDone * 100)}%` : "—"} centerLabel="entregues" rows={[{ label: "Enviadas", display: String(delivered), tone: "solid" }, { label: "Falhas", display: String(failedCount), tone: failedCount ? "bad" : "hollow" }]} /></section>
    </div>
    <div className="channel-cards">
      <article className={`channel-card${whatsappState === "open" ? "" : " is-off"}`}><div><small>Canal</small><h2>WhatsApp</h2></div><span className="channel-state">{whatsappState === "open" ? "Conectado" : whatsappConfig ? "Desconectado" : "Não configurado"}</span><dl><div><dt>Enviados em 7 dias</dt><dd>{channelStats("whatsapp").sent}</dd></div><div><dt>Falhas em 7 dias</dt><dd>{channelStats("whatsapp").failed}</dd></div></dl>{whatsappState !== "open" && <Link className="table-link" href="/operador/whatsapp">Reconectar</Link>}</article>
      <article className={`channel-card${emailReady ? "" : " is-off"}`}><div><small>Canal</small><h2>E-mail</h2></div><span className="channel-state">{emailReady ? "Pronto" : "Não configurado"}</span><dl><div><dt>Enviados em 7 dias</dt><dd>{channelStats("email").sent}</dd></div><div><dt>Falhas em 7 dias</dt><dd>{channelStats("email").failed}</dd></div></dl></article>
    </div>

    <section className="panel">
      <div className="panel-header"><div><h2>Fila de avisos</h2><p>{filter.label} · até 500 envios{q ? " · busca nesta lista" : ""}</p></div><span className="count-pill">{rows.length}</span></div>
      <form method="get" className="search-form" role="search">
        <input type="hidden" name="filtro" value={filter.key} />
        <label className="screen-reader-only" htmlFor="billing-search">Buscar cliente, protocolo ou loja</label>
        <input id="billing-search" name="q" type="search" defaultValue={rawQuery} placeholder="Cliente, protocolo ou loja" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      </form>
      <FilterChips active={filter.key} items={FILTERS.map((item) => ({ key: item.key, label: item.label, href: hrefFor(item.key), count: item.statuses ? item.statuses.reduce((total, status) => total + countOf(status), 0) : undefined }))} />
      {error && <ErrorNote retry>Não foi possível carregar a fila de lembretes.</ErrorNote>}
      {!error && rows.length === 0 && <p className="empty-state">Nenhum envio neste filtro.</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="installment-table min-w-[1100px]"><thead><tr><th>Cliente / protocolo</th><th>Loja</th><th>Parcela</th><th>Tipo</th><th>Canal</th><th>Agendado</th><th>Situação</th><th>Detalhe</th><th>Carnê</th><th><span className="screen-reader-only">Ações</span></th></tr></thead><tbody>
        {pageRows.map((job) => {
          const installment = targetOf(job);
          const sale = sales.get(installment?.sale_id ?? "");
          const status = STATUS[job.status] ?? { label: job.status, tone: "status-review" };
          return <tr key={job.id}>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{storeName.get(job.store_id) ?? "Loja"}</td>
            <td>{installment ? <>{installment.label.startsWith("acordo") ? installment.label : `${installment.label}/${sale?.installmentCount ?? "—"}`} · {formatCents(installment.amount_cents)}<small>{installment.boleto_url ? "Boleto registrado" : "Sem boleto"}</small></> : "—"}</td>
            <td>{reminderKindLabel(job.reminder_kind)}</td>
            <td>{job.channel === "email" ? "E-mail" : "WhatsApp"}</td>
            <td>{formatDay(job.scheduled_on)}</td>
            <td><span className={`status-pill ${status.tone}`}>{status.label}</span><small>{job.attempts} tentativa{job.attempts === 1 ? "" : "s"}</small></td>
            <td className="text-muted">{job.last_error_code ? <code className="text-[11px]">{job.last_error_code}</code> : job.sent_at ? `Enviado ${formatDateTime(job.sent_at)}` : "—"}</td>
            <td>{installment?.sale_id && <Link href={`/crediario/carnes/${installment.sale_id}`} className="table-link action-control">Abrir carnê</Link>}</td>
            <td>{canFinance && job.status === "failed" && job.last_error_code !== "delivery_result_unknown" && !job.provider_message_id && !job.sent_at && <form action={retryNotification}><input type="hidden" name="job_id" value={job.id} /><button className="button-secondary !min-h-8 !px-3" type="submit"><RotateCcw size={13} /> Reagendar</button></form>}
              {(job.status === "sending" || job.status === "failed" && (job.last_error_code === "delivery_result_unknown" || job.provider_message_id || job.sent_at)) && <small>Confira o resultado no provedor. Envio incerto não pode ser repetido por aqui; solicite conciliação ao responsável.</small>}
              {canFinance && job.status === "scheduled" && <ActionMenu>
                <FinancialForm action={manageScheduledNotification} hidden={{ id: job.id, mode: "reschedule", previous_on: job.scheduled_on }} label="Reagendar" warning="Muda a data deste envio ainda programado. Se o processamento já começou, a alteração será recusada." confirmLabel="Confirmo a nova data do envio">
                  <label>Data do envio<input name="scheduled_on" type="date" min={today} defaultValue={job.scheduled_on < today ? today : job.scheduled_on} required /></label>
                </FinancialForm>
                <FinancialForm action={manageScheduledNotification} hidden={{ id: job.id, mode: "cancel", previous_on: job.scheduled_on }} label="Cancelar envio" warning="Cancela somente este lembrete programado. A dívida e os demais lembretes continuam válidos." confirmLabel="Confirmo o cancelamento deste envio" />
              </ActionMenu>}
            </td>
          </tr>;
        })}
      </tbody></table></div>}
      <ListPagination page={page} count={rows.length} pageSize={pageSize} href={pageHref} label="Páginas dos avisos" />
      {all.length >= 500 && <p className="page-footnote">A fila mostra os 500 envios mais recentes deste filtro e a busca vale só para eles.</p>}
    </section>
    <p className="page-footnote">O envio só acontece com boleto emitido e link HTTPS. O cron do VPS faz as tentativas automáticas; resultados ambíguos não são repetidos para evitar mensagem duplicada.</p>
  </div>;
}
