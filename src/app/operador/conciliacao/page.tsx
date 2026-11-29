import { EmptyState } from "@/components/ui/empty-state";
import { TableScroll } from "@/components/ui/data-table";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { FinanceSummary } from "@/components/finance-workspace";
import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { ReconciliationActions, RESOLUTION_LABELS, type RefundApproval } from "@/components/billing/reconciliation-actions";
import { UncertainChargeActions } from "@/components/billing/uncertain-charge-actions";
import { reopenReconciliation } from "@/app/actions/financial-management";
import { CheckCircle2, Download } from "lucide-react";
import { recoverStuckPayout } from "@/app/actions/reconciliation-resolution";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { reconciliationAge } from "@/lib/operator/finance-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RECONCILIATION_KINDS, RECONCILIATION_KIND_KEYS, isAsaasRefund, isReconciliationKind, outcomeLabel, type ReconciliationRow } from "@/lib/operator/reconciliation";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import "./conciliacao.css";

const clock = () => Date.now();
function isRefundApproval(value: unknown): value is RefundApproval & { event_id: string } {
  return typeof value === "object" && value !== null
    && "event_id" in value && typeof value.event_id === "string"
    && "id" in value && typeof value.id === "string"
    && "requested_by_me" in value && typeof value.requested_by_me === "boolean"
    && "amount_cents" in value && Number.isSafeInteger(value.amount_cents)
    && "reason" in value && typeof value.reason === "string";
}
const TIMELINE_LABELS: Record<string, string> = {
  PAYMENT_CONFIRMED: "Pagamento confirmado pelo Asaas",
  PAYMENT_RECEIVED: "Valor recebido na conta Asaas",
  PAYOUT_COMPLETED: "Antecipação creditada à loja",
  PAYOUT_PROCESSING: "Repasse em processamento",
  PAYOUT_PENDING: "Repasse na fila de envio",
  PAYOUT_AWAITING_APPROVAL: "Repasse aguarda liberação",
  PAYOUT_CANCELLED: "Repasse cancelado",
  PAYOUT_FAILED: "Repasse em revisão",
};
const ALERT_LABELS: Partial<Record<ReconciliationRow["kind"], string>> = {
  unknown_charge: "Pagamento sem vínculo",
  duplicate_payment: "Pagamento em duplicidade",
  payment_problem: "Pagamentos em revisão",
  payout_event: "Retorno de transferência sem vínculo",
  payout_stuck: "Antecipação atrasada no envio",
};
const BANK_ALERT_LABELS: Record<string, string> = {
  "asaas:PAYMENT_REFUNDED": "Estorno informado",
  "asaas:PAYMENT_PARTIALLY_REFUNDED": "Estorno parcial informado",
  "asaas:PAYMENT_REFUND_IN_PROGRESS": "Estorno em andamento",
  "asaas:PAYMENT_CHARGEBACK_REQUESTED": "Contestação de pagamento",
  "asaas:PAYMENT_CHARGEBACK_DISPUTE": "Contestação em disputa",
  "asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL": "Disputa ganha, aguardando repasse da adquirente",
  "asaas:PAYMENT_DELETED": "Cobrança excluída no Asaas",
  "asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE": "Baixa em dinheiro desfeita no Asaas",
};

function alertTitle(row: ReconciliationRow) {
  if (row.kind === "payment_problem" && row.outcome) {
    if (row.outcome.startsWith("amount_below_")) return "Divergência de valor";
    if (row.outcome === "contract_consent_missing") return "Pagamento antes do aceite do contrato";
    if (BANK_ALERT_LABELS[row.outcome]) return BANK_ALERT_LABELS[row.outcome];
  }
  return ALERT_LABELS[row.kind] ?? RECONCILIATION_KINDS[row.kind]?.label ?? row.kind;
}

function alertAge(timestamp: string | null, now: number) {
  const instant = timestamp ? Date.parse(timestamp) : Number.NaN;
  if (!Number.isFinite(instant) || instant > now) return "Tempo de espera indisponível";
  const minutes = Math.floor((now - instant) / 60_000);
  if (minutes < 1) return "Há menos de 1 min";
  if (minutes < 60) return `Há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `Há ${hours} h`;
  return `Há ${Math.floor(hours / 24)} dias`;
}

const alertKey = (row: ReconciliationRow) => `${row.kind}:${row.ref}`;
const HISTORY_PAGE_SIZE = 100;
const HISTORY_DEAL = { payment: "Pagamento", payout_event: "Antecipação" } as const;
const HISTORY_STATUS = { encerradas: "Encerradas", reabertas: "Reabertas" } as const;
const canTrace = (value: string) => /^[A-Za-z0-9_:-]{1,120}$/.test(value);
const exactReference = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 120) : "";
const day = (value?: string) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
const ERRORS: Record<string, string> = {
  permissao: "Só o financeiro ou um administrador marca exceções como conferidas.",
  nota: "Escreva o que foi feito (de 3 a 500 caracteres).",
  sumiu: "Este item não está mais em aberto. A lista foi atualizada.",
  conferir: "Não foi possível registrar a conferência. Tente de novo.",
  reconsulta: "Não foi possível reconsultar a antecipação. Tente de novo em instantes.",
};
// Exceptions that hold a customer's money come first in the inbox.
const CUSTOMER_MONEY = ["duplicate_payment", "unknown_charge", "payment_problem"];
const COLUMNS = [{ key: "recente", title: "Até 2 dias" }, { key: "semana", title: "De 3 a 7 dias" }, { key: "antigo", title: "Mais de 7 dias" }] as const;

/** Money exceptions as an inbox: the most urgent one in highlight, the rest in columns by waiting time, and the history of reviews. */
export default async function OperatorReconciliationPage({ searchParams }: { searchParams: Promise<{ tipo?: string; conferido?: string; erro?: string; historico?: string; pagina?: string; natureza?: string; situacao?: string; resolucao?: string; referencia?: string; ref?: string; de?: string; ate?: string; alerta?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role, "finance");
  const kind = isReconciliationKind(params.tipo) ? params.tipo : null;
  const history = params.historico === "1";
  const historyFilters = {
    natureza: params.natureza && Object.hasOwn(HISTORY_DEAL, params.natureza) ? params.natureza : kind === "payout_event" ? "payout_event" : kind && CUSTOMER_MONEY.includes(kind) ? "payment" : "",
    situacao: params.situacao && Object.hasOwn(HISTORY_STATUS, params.situacao) ? params.situacao : "",
    resolucao: params.resolucao && Object.hasOwn(RESOLUTION_LABELS, params.resolucao) ? params.resolucao : "",
    referencia: exactReference(params.referencia ?? params.ref),
    de: day(params.de),
    ate: day(params.ate),
  };
  const historyHref = (next = 1) => `/operador/conciliacao?${new URLSearchParams({ historico: "1", ...Object.fromEntries(Object.entries(historyFilters).filter(([, value]) => value)), ...(next > 1 ? { pagina: String(next) } : {}) })}`;
  const requestedAlert = !history && typeof params.alerta === "string" ? params.alerta : "";
  const requestedPage = typeof params.pagina === "string" && /^\d{1,7}$/.test(params.pagina) ? Math.max(1, Math.min(1000000, Number(params.pagina))) : 1;
  const [{ data: summary, error: summaryError }, { data, error }] = await Promise.all([
    history ? Promise.resolve({ data: null, error: null }) : client.rpc("operator_reconciliation_summary"),
    history ? Promise.resolve({ data: null, error: null }) : client.rpc("operator_reconciliation_page", { p_kind: kind, p_page: requestedPage }),
  ]);
  const totals = new Map(((summary ?? []) as { kind: string; item_count: number; amount_cents: number }[]).map((row) => [row.kind, { count: Number(row.item_count), amount: Number(row.amount_cents) }]));
  const open = RECONCILIATION_KIND_KEYS.reduce((sum, key) => sum + (totals.get(key)?.count ?? 0), 0);
  const result = data as { items: ReconciliationRow[]; count: number; page: number; page_size: number } | null;
  const rows = result?.items ?? [];
  const refundIds = canFinance ? rows.filter((row) => isAsaasRefund(row.outcome)).map((row) => row.ref) : [];
  const approvals = refundIds.length ? await client.rpc("pending_asaas_refund_approvals", { p_events: refundIds }) : null;
  const approvalRows: unknown = approvals?.data ?? [];
  const parsedApprovals = Array.isArray(approvalRows) && approvalRows.every(isRefundApproval) ? approvalRows : null;
  const refundApprovals = new Map((parsedApprovals ?? []).map((approval) => [approval.event_id, approval]));
  const unavailable = Boolean(error || (!history && !result));
  const page = history ? requestedPage : result?.page ?? requestedPage;
  const pageHref = (next: number) => `/operador/conciliacao?${new URLSearchParams({ ...(kind ? { tipo: kind } : {}), pagina: String(next) })}`;
  const alertHref = (row: ReconciliationRow) => `${pageHref(page)}&${new URLSearchParams({ alerta: alertKey(row) })}#alerta-selecionado`;
  const readHistory = () => {
    let query = client.from("reconciliation_reviews").select("id, kind, ref, note, reviewed_by, created_at, reopened_at, reopened_by, reopen_reason, resolution_type, evidence, payment_outcome", { count: "exact" });
    if (historyFilters.natureza) query = query.eq("kind", historyFilters.natureza);
    if (historyFilters.situacao === "encerradas") query = query.is("reopened_at", null);
    if (historyFilters.situacao === "reabertas") query = query.not("reopened_at", "is", null);
    if (historyFilters.resolucao) query = query.eq("resolution_type", historyFilters.resolucao);
    if (historyFilters.referencia) query = query.eq("ref", historyFilters.referencia);
    if (historyFilters.de) query = query.gte("created_at", `${historyFilters.de}T00:00:00-03:00`);
    if (historyFilters.ate) query = query.lte("created_at", `${historyFilters.ate}T23:59:59.999999-03:00`);
    return query.order("created_at", { ascending: false }).order("id").range((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE - 1);
  };
  const [{ data: reviews, count: historyCount, error: historyError }, { data: team, error: teamError }] = history
    ? await Promise.all([readHistory(), client.rpc("operator_team")])
    : [{ data: null, count: null, error: null }, { data: null, error: null }];
  // Reviewers are shown by e-mail (same RPC as the audit page); the id is the fallback.
  const emailById = new Map(((team ?? []) as { user_id: string; email: string }[]).map((member) => [member.user_id, member.email]));
  const who = (id: string) => emailById.get(id) ?? id;
  const totalCents = RECONCILIATION_KIND_KEYS.reduce((sum, key) => sum + (totals.get(key)?.amount ?? 0), 0);
  const now = clock();
  const selected = requestedAlert ? rows.find((row) => alertKey(row) === requestedAlert) : null;
  const [charge, chargeTimeline] = selected?.charge_id && canFinance
    ? await Promise.all([
      client.from("bank_charge_history").select("amount_cents").eq("charge_id", selected.charge_id).maybeSingle(),
      client.rpc("operator_charge_timeline", { p_charge_id: selected.charge_id }),
    ]) : [null, null];
  const timelineRows = (chargeTimeline?.data ?? []) as Database["public"]["Functions"]["operator_charge_timeline"]["Returns"];
  const urgent = selected ?? rows.find((row) => CUSTOMER_MONEY.includes(row.kind)) ?? rows[0];
  const others = rows.filter((row) => row !== urgent);
  const lanes = COLUMNS.map((column) => ({ ...column, items: others.filter((row) => reconciliationAge(row.happened_at, now) === column.key) }));

  const comparison = selected && <div className="cc-comparison" role="group" aria-label="Comparação entre sistema e Asaas">
    <section>
      <h3>CredMaisPay</h3>
      <dl>
        {selected.kind !== "payout_event" && <div><dt>Referência interna</dt><dd><code>{selected.ref}</code></dd></div>}
        {selected.kind === "payout_stuck" ? <div><dt>Valor da antecipação</dt><dd>{selected.amount_cents === null ? "Não informado" : formatCents(selected.amount_cents)}</dd></div>
          : selected.kind === "payout_event" ? <div><dt>Vínculo interno</dt><dd>Antecipação não localizada</dd></div>
          : <div><dt>Valor na emissão</dt><dd>{charge?.data ? formatCents(Number(charge.data.amount_cents)) : charge?.error ? "Consulta indisponível" : canFinance ? "Emissão não localizada" : "Consulte com a equipe financeira"}</dd></div>}
      </dl>
    </section>
    <section>
      <h3>Asaas</h3>
      <dl>
        <div><dt>Referência no provedor</dt><dd>{selected.kind === "payout_event" ? <code>{selected.ref}</code> : selected.charge_id ? <code>{selected.charge_id}</code> : "Não informada na ocorrência"}</dd></div>
        {selected.kind === "payout_stuck" ? <div><dt>Confirmação</dt><dd>Aguardando retorno</dd></div>
          : selected.kind === "payout_event" ? <div><dt>Retorno informado</dt><dd>{outcomeLabel(selected.outcome)}</dd></div>
          : <div><dt>{isAsaasRefund(selected.outcome) ? "Valor devolvido" : "Valor recebido no evento"}</dt><dd>{selected.amount_cents === null ? "Não confirmado pelo evento" : formatCents(selected.amount_cents)}</dd></div>}
      </dl>
      {canFinance && selected.charge_id && canTrace(selected.charge_id) && <Link className="table-link" href={`/operador/movimentacoes?${new URLSearchParams({ tipo: selected.outcome?.startsWith("asaas:PAYMENT_") ? "revisoes" : "recebimentos", referencia: selected.charge_id, escopo: "referencia" })}`}>Ver movimentações desta cobrança</Link>}
    </section>
  </div>;

  // One item of the inbox: what it is, where it came from, how much, and the actions.
  const card = (row: ReconciliationRow) => <>
    <div className="cc-item-top"><strong>{alertTitle(row)}</strong><small>{alertAge(row.happened_at, now)}</small></div>
    <small>{row.happened_at ? <time dateTime={row.happened_at}>{formatDateTime(row.happened_at)}</time> : "Data da ocorrência indisponível"}</small>
    <div className="cc-amount">{row.amount_cents != null ? formatCents(Number(row.amount_cents)) : "Valor a confirmar"}</div>
    <small>{row.amount_cents != null ? isAsaasRefund(row.outcome) ? "Valor devolvido confirmado pelo Asaas" : "Valor informado na ocorrência" : row.outcome?.startsWith("asaas:PAYMENT_") ? "Confira o valor no extrato do Asaas." : "A origem não informou o valor."}</small>
    <small>{row.store_id ? <Link className="row-title" href={`/operador/lojas/${row.store_id}`}>{row.store_name ?? "Loja"}</Link> : "Loja não identificada"} · <code className="recon-ref">{row.charge_id ?? row.ref}</code></small>
    <small>{row.kind === "payout_stuck" ? (row.outcome ? `Último erro: ${row.outcome}` : "Aguardando o banco") : row.outcome === "amount_below_charge" ? "Valor abaixo da cobrança emitida" : outcomeLabel(row.outcome)}{row.kind !== "payout_stuck" && !row.charge_id && row.kind !== "payout_event" ? " · origem sem identificador de cobrança" : ""}</small>
    <small>Equipe indicada · Financeiro</small>
    {row === selected && <>
      {comparison}
      {chargeTimeline?.error && <ErrorNote retry>Não foi possível consultar o histórico do pagamento.</ErrorNote>}
      {timelineRows.length > 0 && <section className="detail-card">
        <h3>Histórico do pagamento</h3>
        <ol>{timelineRows.map((item, index) => <li key={`${item.event}-${index}`}>
          <time dateTime={item.happened_at}>{formatDateTime(item.happened_at)}</time> · {TIMELINE_LABELS[item.event] ?? BANK_ALERT_LABELS[`asaas:${item.event}`]}
          {item.amount_cents !== null && <> · {formatCents(item.amount_cents)}</>}
          {item.reference && <> · <Link className="table-link" href="/operador/repasses">Ver repasses</Link></>}
        </li>)}</ol>
      </section>}
    </>}
    <div className="cc-acts">{row === selected ? <Link className="ob-btn" href={`${pageHref(page)}#cc-inbox-title`}>Voltar ao recorte</Link> : <Link className="ob-btn" href={alertHref(row)} prefetch={false} aria-label={`${canFinance ? "Abrir conferência" : "Ver ocorrência"} de ${row.ref}`}>{canFinance ? "Abrir conferência" : "Ver ocorrência"}</Link>}
      {row.kind === "payout_stuck"
      ? canFinance && row === selected && <>
        <FinancialForm action={recoverStuckPayout} hidden={{ payout_id: row.ref, mode: "link" }}
          label="Confirmar transferência encontrada" warning="O sistema vai conferir a referência, o valor, o destino e o estado no Asaas."
          confirmLabel="Conferi a transferência no extrato" />
        <FinancialForm action={recoverStuckPayout} hidden={{ payout_id: row.ref, mode: "confirm_absent" }}
          label="Confirmar que não houve transferência" warning="Uma consulta completa ao Asaas precisa confirmar a ausência. Esta ação só libera uma tentativa futura."
          confirmLabel="Conferi o extrato e não encontrei esta transferência" />
      </>
      : row.kind === "asaas_operation_uncertain"
        ? canFinance && row === selected && <UncertainChargeActions operationId={row.ref} />
        : canFinance
        ? <ReconciliationActions row={row} refundApproval={refundApprovals.get(row.ref)} />
        : null}</div>
  </>;

  return <div className="page-content ob-page cc-page">
    <header className="ob-hello">
      <h1>Conciliação</h1>
      <div className="ob-acts">
        <Link className="ob-btn" href="/operador/financeiro">Financeiro</Link>
        <Link className="ob-btn" href="/operador/conciliacao" aria-current={!history ? "page" : undefined}>Em aberto</Link>
        <Link className="ob-btn" href={historyHref()} aria-current={history ? "page" : undefined}>Histórico</Link>
        {canFinance && <Link className="ob-btn" href="/operador/conciliacao/asaas">Avisos do Asaas</Link>}
        {canFinance && !history && !unavailable && <ActionMenu label="Mais opções" title="Conciliação">
          <a className="button-secondary" href={"/operador/conciliacao/exportar" + (kind ? "?tipo=" + kind : "")}><Download size={14} aria-hidden="true" /> Exportar exceções (CSV)</a>
        </ActionMenu>}
      </div>
    </header>
    {params.conferido && <div className="info-banner" role="status">Conferência registrada na auditoria. O item saiu da lista.</div>}
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? ERRORS.conferir}</ErrorNote>}
    {!history && (summaryError || unavailable) && <ErrorNote retry>Não foi possível carregar a conciliação. Atualize a página.</ErrorNote>}
    {(approvals?.error || !parsedApprovals) && <ErrorNote retry>Não foi possível carregar os pedidos de reabertura.</ErrorNote>}

    {history ? <section className="ob-card">
      <div className="ob-head"><div><h2>Histórico de conferências</h2><p>{historyCount === null ? "Contagem indisponível" : `${historyCount} conferência(s) no recorte`} · data do registro original</p></div>{(!historyFilters.referencia || canTrace(historyFilters.referencia)) && <Link className="ob-btn" href={`/operador/auditoria?${new URLSearchParams({ grupo: "dinheiro", foco: "conciliacao", ...(canTrace(historyFilters.referencia) ? { referencia: historyFilters.referencia } : {}), ...(historyFilters.de ? { de: historyFilters.de } : {}), ...(historyFilters.ate ? { ate: historyFilters.ate } : {}) })}`}>Eventos de conciliação neste intervalo</Link>}</div>
      <ListToolbar action="/operador/conciliacao" label="Filtrar histórico de conferências" hidden={{ historico: "1" }}
        search={{ name: "referencia", value: historyFilters.referencia, maxLength: 120, placeholder: "Referência exata (cobrança, evento ou protocolo)" }}
        filterCount={[historyFilters.natureza, historyFilters.resolucao, historyFilters.situacao, historyFilters.de, historyFilters.ate].filter(Boolean).length}
        filters={<>
          <label>Natureza<select name="natureza" defaultValue={historyFilters.natureza}><option value="">Todas</option>{Object.entries(HISTORY_DEAL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Tratamento<select name="resolucao" defaultValue={historyFilters.resolucao}><option value="">Todos</option>{Object.entries(RESOLUTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Situação<select name="situacao" defaultValue={historyFilters.situacao}><option value="">Todas</option>{Object.entries(HISTORY_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          <label>Registrada de<input name="de" type="date" defaultValue={historyFilters.de} /></label>
          <label>Registrada até<input name="ate" type="date" defaultValue={historyFilters.ate} /></label>
        </>}
        active={Object.entries(historyFilters).filter(([, value]) => value).map(([key, value]) => ({
          label: key === "natureza" ? `Natureza: ${HISTORY_DEAL[value as keyof typeof HISTORY_DEAL] ?? value}` : key === "resolucao" ? `Tratamento: ${RESOLUTION_LABELS[value as keyof typeof RESOLUTION_LABELS] ?? value}`
            : key === "situacao" ? `Situação: ${HISTORY_STATUS[value as keyof typeof HISTORY_STATUS] ?? value}` : key === "de" ? `Desde ${value.split("-").reverse().join("/")}` : key === "ate" ? `Até ${value.split("-").reverse().join("/")}` : `Referência: ${value}`,
          removeHref: `/operador/conciliacao?${new URLSearchParams({ historico: "1", ...Object.fromEntries(Object.entries(historyFilters).filter(([name, item]) => item && name !== key)) })}`,
        }))}
        clearHref={Object.values(historyFilters).some(Boolean) ? "/operador/conciliacao?historico=1" : undefined} />
      {historyError && <ErrorNote retry>Não foi possível carregar o histórico de conferências.</ErrorNote>}
      {historyError?.code === "PGRST103" && page > 1 && <Link className="ob-btn" href={historyHref()}>Voltar à primeira página</Link>}
      {teamError && <p className="ob-quiet">Os nomes dos responsáveis estão indisponíveis. O registro mostra o identificador.</p>}
      {!historyError && !reviews?.length && <EmptyState>Nenhuma conferência nesta página.</EmptyState>}
      {!!reviews?.length && <TableScroll label="Histórico de conferências" className="cc-scroll"><table className="cc-table"><thead><tr><th scope="col">Conferência</th><th scope="col">Referência</th><th scope="col">Registro</th><th scope="col">Situação</th><th scope="col"><span className="screen-reader-only">Ações</span></th></tr></thead><tbody>
        {reviews.map((review) => <tr key={review.id}>
          <td>{formatDateTime(review.created_at)}<small>Responsável: {who(review.reviewed_by)}</small></td>
          <td>{review.kind === "payment" ? "Pagamento" : "Antecipação"}<small><code>{review.ref}</code></small>{canTrace(review.ref) && <Link className="table-link" href={`/operador/auditoria?${new URLSearchParams({ grupo: "dinheiro", foco: "conciliacao", referencia: review.ref })}`}>Eventos desta referência</Link>}</td>
          <td><strong className="block">{RESOLUTION_LABELS[review.resolution_type] ?? "Conferência anterior"}</strong><small>{review.note}</small>{review.evidence && <details><summary>Evidência registrada</summary><p className="cc-evidence">{review.evidence}</p></details>}</td>
          <td>{review.reopened_at ? <>Reaberta em {formatDateTime(review.reopened_at)}<small>{review.reopen_reason}</small><small>Responsável: {who(review.reopened_by)}</small></> : review.resolution_type === "linked" || review.resolution_type === "reprocessed" ? "Pagamento baixado" : "Conferência encerrada"}</td>
          <td>{canFinance && !review.reopened_at && <ActionMenu><FinancialForm action={reopenReconciliation} hidden={{ id: review.id }} label="Reabrir conferência" warning="A conferência fica preservada neste histórico. A exceção volta à lista quando continuar pendente na origem. Não faz devolução, crédito nem baixa." confirmLabel="Confirmo que esta conferência foi encerrada por engano" /></ActionMenu>}</td>
        </tr>)}
      </tbody></table></TableScroll>}
      {!historyError && historyCount !== null && <ListPagination page={page} count={historyCount} pageSize={HISTORY_PAGE_SIZE} href={historyHref} label="Páginas do histórico de conferências" />}
    </section> : <section className="ob-card" aria-labelledby="cc-inbox-title">
      <div className="ob-head"><div><h2 id="cc-inbox-title">Exceções em aberto</h2>{!unavailable && result && <p>{result.count} {result.count === 1 ? "item" : "itens"}{!summaryError && !kind && open > 0 && " · " + formatCents(totalCents) + " em conferência"}</p>}</div></div>
      <form className="ob-list-tools" action="/operador/conciliacao" role="search" key={kind ?? "todas"}>
        <label className="ob-list-field" htmlFor="reconciliation-kind">Tipo de exceção
          <select id="reconciliation-kind" name="tipo" defaultValue={kind ?? ""}>
            <option value="">Todos os tipos{!summaryError && " (" + open + ")"}</option>
            {RECONCILIATION_KIND_KEYS.map((key) => <option key={key} value={key}>{ALERT_LABELS[key] ?? RECONCILIATION_KINDS[key].label}{!summaryError && " (" + (totals.get(key)?.count ?? 0) + ")"}</option>)}
          </select>
        </label>
        <button className="ob-btn is-dark" type="submit">Aplicar</button>
      </form>
      {kind && <p className="ob-quiet">{RECONCILIATION_KINDS[kind].help}</p>}
      {!unavailable && result?.count === 0 && <div className="cc-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nada a conferir{kind ? " neste tipo" : ""}.</strong><span>{kind ? "Escolha outro tipo para conferir as demais exceções." : "Diferenças entre o banco e o sistema aparecem aqui."}</span><Link className="button-secondary" href="/operador/saude">Saúde do sistema</Link></div>}
      {!unavailable && (result?.count ?? 0) > 1000 && <p className="ob-quiet">Escolha um tipo com até mil alertas para exportar o recorte completo.</p>}
      {!unavailable && requestedAlert && !selected && <div className="info-banner" role="status">Esta ocorrência saiu desta página ou foi encerrada. Confira a lista atual ou o histórico de conferências.</div>}
      {urgent && <article className="cc-urgent scroll-mt-28" id={selected ? "alerta-selecionado" : undefined} tabIndex={selected ? -1 : undefined} aria-label={selected ? "Ocorrência selecionada" : "Prioridade desta página"}>
        <span className="ob-chip is-on">{selected ? "Ocorrência selecionada" : "Prioridade desta página"}</span>
        {card(urgent)}
      </article>}
      {others.length > 0 && <div className="ob-cols cc-lanes">{lanes.filter((lane) => lane.items.length > 0).map((lane) => <section key={lane.key} className="ob-col" aria-label={lane.title}>
        <header><span>{lane.title}</span><span>{lane.items.length}</span></header>
        <ul className="cc-items">{lane.items.map((row) => <li key={`${row.kind}-${row.ref}`} className="cc-item">{card(row)}</li>)}</ul>
      </section>)}</div>}
      {!unavailable && result && <ListPagination page={page} count={result.count} pageSize={100} href={pageHref} label="Páginas dos alertas financeiros" />}
    </section>}
    {!history && <details className="ob-card ob-fold">
      <summary>Resumo financeiro</summary>
      <FinanceSummary label="Ocorrências em aberto em todas as lojas" metrics={[
        { label: "Ocorrências para conferir", value: summaryError ? "Indisponível" : open, detail: "Todos os tipos em aberto" },
        { label: "Valor identificado", value: summaryError ? "Indisponível" : formatCents(totalCents), detail: "Somente ocorrências com valor conhecido" },
        { label: "Neste recorte", value: unavailable ? "Indisponível" : result?.count ?? 0, detail: kind ? RECONCILIATION_KINDS[kind].label : "Todos os tipos" },
      ]} />
    </details>}
    <details className="ob-card ob-fold">
      <summary>Orientações de conferência</summary>
      <p className="ob-quiet">Confira a origem e o extrato. Vincular e reprocessar usam a confirmação original do banco e as regras de baixa, com proteção contra repetição. Para devoluções ou créditos efetuados fora do sistema, registre autoria, motivo e evidência. Consulte pagamentos em revisão antigos na <Link className="table-link" href="/operador/auditoria?tipo=payment.needs_review">auditoria</Link>.</p>
    </details>
  </div>;
}
