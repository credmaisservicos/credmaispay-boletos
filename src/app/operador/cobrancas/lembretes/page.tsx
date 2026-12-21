import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { RotateCcw } from "lucide-react";
import { retryNotification } from "@/app/actions/applications";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPanel, AdminScreen, AdminPagination } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { getAnyConnectionState, getEvolutionConfigs } from "@/lib/whatsapp/evolution";
import { positivePage } from "@/components/list-pagination";
import { beforeReminderDays, reminderKindLabel } from "@/lib/billing/late-charges";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { formatCents, formatDay, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import "./operator-reminders.css";
import { OperatorReminderActionForm } from "./operator-reminder-action-form";

const STATUS = {
  scheduled: { label: "Programada", tone: "status-pending" },
  sending: { label: "Enviando", tone: "status-review" },
  sent: { label: "Enviada", tone: "status-approved" },
  failed: { label: "Falhou", tone: "status-declined" },
  cancelled: { label: "Cancelada", tone: "status-review" },
} as Record<string, { label: string; tone: string }>;
const FILTERS = [
  { key: "falhas", label: "Falhas", status: "failed" },
  { key: "programadas", label: "Programadas", status: "scheduled" },
  { key: "enviando", label: "Em processamento", status: "sending" },
  { key: "enviadas", label: "Enviadas", status: "sent" },
  { key: "todas", label: "Todas", status: null },
];
type Reminder = {
  id: string;
  store_id: string;
  installment_id: string | null;
  agreement_installment_id: string | null;
  channel: string;
  scheduled_on: string;
  status: string;
  attempts: number;
  last_error_code: string | null;
  provider_message_id: string | null;
  sent_at: string | null;
  reminder_kind: string;
};
const CHANNELS = [{ key: "", label: "Todos os canais" }, { key: "email", label: "E-mail" }, { key: "whatsapp", label: "WhatsApp" }];

/** Automatic collection notices: failures first, then the queue of notices as cards, the delivery by channel and the reminder ladder. */
export default async function OperatorBillingPage({ searchParams }: { searchParams: Promise<{ erro?: string; reagendado?: string; filtro?: string; canal?: string; q?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const params = await searchParams;
  // Status counts come from the database, so old history never hides new failures.
  const statusCount = (status: string) => client.from("notification_jobs").select("id", { count: "exact", head: true }).eq("status", status);
  const [failedResult, scheduledResult, sendingResult, sentResult, { data: policy, error: policyError }, { data: totals, error: totalsError }] = await Promise.all([
    statusCount("failed"),
    statusCount("scheduled"),
    statusCount("sending"),
    statusCount("sent"),
    client.from("platform_settings").select("reminder_days_before, overdue_reminder_days").eq("singleton", true).maybeSingle(),
    client.rpc("operator_billing_reminder_totals"),
  ]);
  const counts: Record<string, number> = {
    failed: failedResult.count ?? 0, scheduled: scheduledResult.count ?? 0, sending: sendingResult.count ?? 0, sent: sentResult.count ?? 0,
  };
  const failedCount = counts.failed;
  const countsUnavailable = [failedResult, scheduledResult, sendingResult, sentResult].some((result) => result.error || result.count === null);
  const filter = FILTERS.find((item) => item.key === params.filtro) ?? (failedCount ? FILTERS[0] : FILTERS[1]);
  const channel = CHANNELS.find((item) => item.key && item.key === params.canal)?.key ?? "";
  const rawQuery = queryText(params.q);
  const requestedPage = positivePage(params.pagina);
  const pageSize = 50;
  const { data: result, error } = await client.rpc("operator_billing_reminder_page", {
    p_status: filter.status, p_channel: channel || null, p_query: rawQuery, p_page: requestedPage,
  });
  const pageRows = (result?.rows ?? []) as Reminder[];
  const itemCount = Number(result?.total ?? 0);
  const page = Number(result?.page ?? requestedPage);
  const installmentIds = [...new Set(pageRows.flatMap((job) => job.installment_id ? [job.installment_id] : []))];
  const agreementInstallmentIds = [...new Set(pageRows.flatMap((job) => job.agreement_installment_id ? [job.agreement_installment_id] : []))];
  const storeIds = [...new Set(pageRows.map((job) => job.store_id))];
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

  const countOf = (status: string) => counts[status] ?? 0;
  const hrefFor = (key: string, canalKey = channel) => {
    const search = new URLSearchParams({ filtro: key });
    if (canalKey) search.set("canal", canalKey);
    if (rawQuery) search.set("q", rawQuery);
    return `/operador/cobrancas/lembretes?${search}`;
  };
  const pageHref = (target: number) => `${hrefFor(filter.key)}${target > 1 ? `&pagina=${target}` : ""}`;
  const rollup = new Map<string, number>();
  for (const row of totals ?? []) rollup.set([row.metric, row.dimension].join(":"), Number(row.total));
  const before = Number(policy?.reminder_days_before ?? 0);
  const after = (policy?.overdue_reminder_days ?? []) as number[];
  const ladder = [...beforeReminderDays(before).map((day) => "before_" + day), "due", ...after.map((day) => "overdue_" + day)]
    .map((kind) => ({ kind, label: reminderKindLabel(kind), scheduled: rollup.get("scheduled:" + kind) ?? 0 }));
  const channelStats = (channel: string) => ({
    sent: rollup.get("sent:" + channel) ?? 0,
    failed: rollup.get("failed:" + channel) ?? 0,
  });
  const whatsappConfig = (await getEvolutionConfigs()).length > 0;
  const whatsappState = await getAnyConnectionState();
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const delivered = countOf("sent"), totalDone = countOf("sent") + failedCount;
  const rate = totalDone ? Math.round(delivered / totalDone * 100) : 0;
  const channelList = [
    { key: "whatsapp", label: "WhatsApp", state: whatsappState === "open" ? "Conectado" : whatsappConfig ? "Desconectado" : "Não configurado", ok: whatsappState === "open" },
    { key: "email", label: "E-mail", state: emailReady ? "Pronto" : "Não configurado", ok: emailReady },
  ];

  return <AdminScreen>
    <div className="screen-head"><div className="titles"><h1>Avisos automáticos</h1><p className="lede">Mensagens que o sistema manda sozinho para o cliente. Acompanhe a fila, investigue falhas e ajuste envios programados.</p></div><div className="head-actions"><Link className="btn" href="/operador/configuracoes/cobranca">Régua de cobrança</Link>{operatorCan(membership.operator_role, "admin") && <Link className="btn" href="/operador/whatsapp">Conexões</Link>}<Link className="btn btn-primary" href="/operador/cobranca-hoje">Cobrança de hoje</Link></div></div>
    {params.reagendado && <AdminAlert tone="success">Notificação recolocada na fila. O cron tentará enviá-la na próxima execução.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">Não foi possível reagendar a notificação. Atualize os dados e confira se o estado do envio mudou.</AdminAlert>}
    {countsUnavailable && <AdminAlert tone="warning">Parte das contagens de avisos está indisponível.</AdminAlert>}

    <div className="metrics"><div className="metric"><span className="m-label">Falhas</span><strong className="m-value">{failedResult.error || failedResult.count === null ? "—" : failedCount}</strong><span className="m-note">Revise o motivo antes de reagendar</span></div><div className="metric"><span className="m-label">Programadas</span><strong className="m-value">{scheduledResult.error || scheduledResult.count === null ? "—" : countOf("scheduled")}</strong></div><div className="metric"><span className="m-label">Em processamento</span><strong className="m-value">{sendingResult.error || sendingResult.count === null ? "—" : countOf("sending")}</strong></div><div className="metric"><span className="m-label">Aceitas pelo provedor</span><strong className="m-value">{sentResult.error || sentResult.count === null ? "—" : delivered}</strong></div></div>

    <div className="a2-reminders-layout">
      <AdminPanel title="Fila de avisos" description={`${filter.label}${channel ? ` · ${CHANNELS.find((item) => item.key === channel)?.label}` : ""} · ${error ? "total indisponível" : `${itemCount} registro(s)`}`} className="card">
        <nav className="tabs" aria-label="Situação dos envios">{FILTERS.map((item) => <Link className={`tab${item.key === filter.key ? " active" : ""}`} key={item.key} href={hrefFor(item.key)} aria-current={item.key === filter.key ? "page" : undefined}>{item.label}{item.status && <span className="t-count">{countsUnavailable ? "—" : countOf(item.status)}</span>}</Link>)}</nav>
        <form action="/operador/cobrancas/lembretes" method="get" className="a2-reminders-filters">
          <input type="hidden" name="filtro" value={filter.key} />
          <label className="a2-field"><span>Cliente, protocolo ou loja</span><input name="q" defaultValue={rawQuery} maxLength={100} placeholder="Buscar avisos" /></label>
          <label className="a2-field"><span>Canal</span><select name="canal" defaultValue={channel}>{CHANNELS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
          <button type="submit" className="a2-button is-primary">Aplicar filtros</button>
          {(rawQuery || channel) && <Link className="a2-button" href={hrefFor(filter.key, "")}>Limpar</Link>}
        </form>
        {error && <AdminAlert tone="danger">Não foi possível carregar a fila de lembretes.</AdminAlert>}
        {!error && itemCount === 0 && <AdminEmpty title="Nenhum aviso neste filtro" description={filter.key === "falhas" ? "Avisos com falha aparecem aqui para conferência e possível reagendamento." : "Os avisos entram na fila quando a parcela tem boleto e a régua marca a data."} action={<Link className="a2-button" href={hrefFor("todas")}>Ver todos os envios</Link>} />}
        <ul className="a2-reminders-list">{pageRows.map((job) => {
          const installment = targetOf(job);
          const sale = sales.get(installment?.sale_id ?? "");
          const status = STATUS[job.status] ?? { label: job.status, tone: "status-review" };
          const uncertain = job.status === "sending" || (job.status === "failed" && (job.last_error_code === "delivery_result_unknown" || job.provider_message_id || job.sent_at));
          const tone = uncertain ? "warning" : job.status === "sent" ? "success" : job.status === "failed" ? "danger" : job.status === "scheduled" ? "info" : "neutral";
          return <li key={job.id} className={job.status === "failed" ? "is-failed" : undefined}>
            <header><div><AdminBadge tone={tone}>{uncertain ? "Conferir no provedor" : status.label}</AdminBadge><AdminBadge>{job.channel === "email" ? "E-mail" : "WhatsApp"}</AdminBadge></div><strong>{reminderKindLabel(job.reminder_kind)}</strong></header>
            <div className="a2-reminders-customer">{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol || "Sem protocolo"} · {storeName.get(job.store_id) ?? "Loja"}</small></div>
            <dl><div><dt>Data programada</dt><dd>{formatDay(job.scheduled_on)}</dd></div><div><dt>Parcela</dt><dd>{installment ? <>{installment.label.startsWith("acordo") ? installment.label : `${installment.label}/${sale?.installmentCount ?? "—"}`} · {formatCents(installment.amount_cents)}</> : "—"}</dd></div><div><dt>Tentativas</dt><dd>{job.attempts}</dd></div></dl>
            <p className="a2-reminders-result">{job.last_error_code ? <>Motivo: <code>{job.last_error_code}</code></> : job.sent_at ? `Aceito pelo provedor em ${formatDateTime(job.sent_at)}` : installment ? (installment.boleto_url ? "Boleto registrado" : "Sem boleto") : "Sem detalhe adicional."}</p>
            {uncertain && <AdminAlert tone="warning">Confira o resultado no provedor. Envios incertos não podem ser repetidos por aqui para evitar duplicidade.</AdminAlert>}
            <div className="a2-reminders-actions">
              {installment?.sale_id && <Link className="a2-button" href={`/crediario/carnes/${installment.sale_id}`}>Abrir carnê</Link>}
              {canFinance && job.status === "failed" && job.last_error_code !== "delivery_result_unknown" && !job.provider_message_id && !job.sent_at && <form action={retryNotification}><input type="hidden" name="job_id" value={job.id} /><AdminSubmit className="is-primary"><RotateCcw size={14} aria-hidden="true" /> Reagendar</AdminSubmit></form>}
              {canFinance && job.status === "scheduled" && <>
                <OperatorReminderActionForm hidden={{ id: job.id, mode: "reschedule", previous_on: job.scheduled_on }} label="Alterar data" warning="A alteração vale somente enquanto o envio continuar programado." confirmLabel="Confirmo a nova data">
                  <label className="a2-field"><span>Data do envio</span><input name="scheduled_on" type="date" min={today} defaultValue={job.scheduled_on < today ? today : job.scheduled_on} required /></label><label className="a2-field"><span>Motivo</span><input name="reason" minLength={3} maxLength={300} required /></label>
                </OperatorReminderActionForm>
                <OperatorReminderActionForm hidden={{ id: job.id, mode: "cancel", previous_on: job.scheduled_on }} label="Cancelar envio" warning="Cancela apenas este aviso. A dívida e os demais lembretes continuam válidos." confirmLabel="Confirmo o cancelamento"><label className="a2-field"><span>Motivo</span><input name="reason" minLength={3} maxLength={300} required /></label></OperatorReminderActionForm>
              </>}
            </div>
          </li>;
        })}</ul>
        {!error && <AdminPagination page={page} count={itemCount} pageSize={pageSize} href={pageHref} label="Páginas dos avisos" />}
      </AdminPanel>

      <div className="a2-reminders-diagnostics">
        <AdminPanel title="Entrega pelos canais" description="Aceite pelo provedor não confirma entrega no aparelho.">
          {countsUnavailable ? <AdminAlert tone="warning">Taxa indisponível enquanto as contagens estiverem incompletas.</AdminAlert> : <div className="a2-reminders-rate"><strong>{totalDone ? `${rate}%` : "—"}</strong><span>{delivered} aceitos · {failedCount} falhas</span></div>}
          <ul className="a2-reminders-channels">{channelList.map((item) => { const stats = channelStats(item.key); return <li key={item.key}><header><strong>{item.label}</strong><AdminBadge tone={item.ok ? "success" : "warning"}>{item.state}</AdminBadge></header>{totalsError ? <small>Contagem dos últimos sete dias indisponível.</small> : <p>{stats.sent} aceitos · {stats.failed} falhas nos últimos 7 dias</p>}</li>; })}</ul>
        </AdminPanel>
        <AdminPanel title="Régua de cobrança" description="Agenda e quantidade atualmente programada.">
          {policyError || !policy ? <AdminAlert tone="warning">Não foi possível carregar a régua.</AdminAlert> : <ol className="a2-reminders-ladder">{ladder.map((step) => <li key={step.kind} className={step.kind === "due" ? "is-due" : undefined}><strong>{step.label}</strong><span>{!totalsError ? `${step.scheduled} programado(s)` : "Contagem indisponível"}</span></li>)}</ol>}
        </AdminPanel>
        <p className="a2-reminders-note">O cron envia avisos apenas com boleto emitido e link HTTPS. Resultados ambíguos exigem conferência no provedor antes de qualquer ação.</p>
      </div>
    </div>
  </AdminScreen>;
}
