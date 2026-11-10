import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { manageScheduledNotification } from "@/app/actions/financial-management";
import { BellRing, CheckCircle2, Loader2, RotateCcw, Search } from "lucide-react";
import { retryNotification } from "@/app/actions/applications";
import { ErrorNote, FilterChips, Metric } from "@/components/ui";
import { ListPagination, positivePage } from "@/components/list-pagination";
import { reminderKindLabel } from "@/lib/billing/late-charges";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { formatCents, formatDay, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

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

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Cobrança e financeiro</p><h1>Avisos automáticos</h1><p>Lembretes por e-mail e WhatsApp conforme a régua de cobrança (Configurações). Falhas podem ser reagendadas manualmente.</p></div></div>
    {params.reagendado && <div className="info-banner">Notificação recolocada na fila. O cron vai tentar enviá-la na próxima execução.</div>}
    {params.erro && <div className="form-error mb-4">Não foi possível reagendar a notificação. Atualize os dados e tente novamente.</div>}

    <section className="metric-grid" aria-label="Resumo dos envios">
      <Metric label="Falhas" value={failedCount} note="precisam de revisão manual" icon={<RotateCcw size={16} />} accent={failedCount > 0} href={hrefFor("falhas")} />
      <Metric label="Programadas" value={countOf("scheduled")} note="saem na data agendada" icon={<BellRing size={16} />} href={hrefFor("programadas")} />
      <Metric label="Em processamento" value={countOf("sending")} note="resultado ainda não confirmado" icon={<Loader2 size={16} />} href={hrefFor("enviando")} />
      <Metric label="Enviadas" value={countOf("sent")} note="e-mail e WhatsApp" icon={<CheckCircle2 size={16} />} href={hrefFor("enviadas")} />
    </section>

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
