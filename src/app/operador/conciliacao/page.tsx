import Link from "next/link";
import { Download } from "lucide-react";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPanel, AdminPagination, AdminTable } from "@/components/operator/admin-ui";
import { reconciliationAge } from "@/lib/operator/finance-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RECONCILIATION_KINDS, RECONCILIATION_KIND_KEYS, isAsaasRefund, isReconciliationKind, outcomeLabel, type ReconciliationRow } from "@/lib/operator/reconciliation";
import type { Database } from "@/lib/supabase/database.types";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { OperatorReconciliationActions, OperatorRecoverStuckPayout, OperatorReopenReview, OperatorUncertainChargeActions } from "./operator-reconciliation-actions";
import type { RefundApproval } from "./operator-reconciliation-types";
import "./operator-reconciliation.css";

const RESOLUTION_LABELS: Record<string, string> = {
  legacy_review: "Conferência anterior", reprocessed: "Pagamento reprocessado", linked: "Pagamento vinculado e baixado",
  external_refund: "Devolução externa informada", external_credit: "Crédito externo informado", external_adjustment: "Ajuste externo informado",
  verified_no_movement: "Conferência sem movimentação", installment_reopened: "Parcela reaberta após estorno",
};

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
export default async function OperatorReconciliationPage({ searchParams }: { searchParams: Promise<{ tipo?: string; conferido?: string; erro?: string; historico?: string; pagina?: string; natureza?: string; situacao?: string; resolucao?: string; referencia?: string; ref?: string; de?: string; ate?: string; alerta?: string; abrir?: string }> }) {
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
  const requestedAlert = !history && (typeof params.abrir === "string" ? params.abrir : typeof params.alerta === "string" ? params.alerta : "");
  const requestedPage = typeof params.pagina === "string" && /^\d{1,7}$/.test(params.pagina) ? Math.max(1, Math.min(1000000, Number(params.pagina))) : 1;
  const expenseMonth = `${todayInBrazil().slice(0, 7)}-01`;
  const [{ data: summary, error: summaryError }, { data, error }, expensesResult] = await Promise.all([
    history ? Promise.resolve({ data: null, error: null }) : client.rpc("operator_reconciliation_summary"),
    history ? Promise.resolve({ data: null, error: null }) : client.rpc("operator_reconciliation_page", { p_kind: kind, p_page: requestedPage }),
    canFinance && !history
      ? client.from("operator_expenses").select("id,description,amount_cents,status").eq("competence", expenseMonth).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(5)
      : Promise.resolve({ data: null, error: null }),
  ]);
  const expenses = (expensesResult.data ?? []) as { id: string; description: string; amount_cents: number; status: string }[];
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

  const comparison = selected && <div className="a2-recon-comparison" role="group" aria-label="Comparação entre sistema e Asaas">
    <section><h3>CredCompras</h3><dl>
      {selected.kind !== "payout_event" && <div><dt>Referência interna</dt><dd><code>{selected.ref}</code></dd></div>}
      {selected.kind === "payout_stuck" ? <div><dt>Valor da antecipação</dt><dd>{selected.amount_cents === null ? "Não informado" : formatCents(selected.amount_cents)}</dd></div>
        : selected.kind === "payout_event" ? <div><dt>Vínculo interno</dt><dd>Antecipação não localizada</dd></div>
        : <div><dt>Valor na emissão</dt><dd>{charge?.data ? formatCents(Number(charge.data.amount_cents)) : charge?.error ? "Consulta indisponível" : canFinance ? "Emissão não localizada" : "Consulte com a equipe financeira"}</dd></div>}
    </dl></section>
    <section><h3>Asaas</h3><dl>
      <div><dt>Referência no provedor</dt><dd>{selected.kind === "payout_event" ? <code>{selected.ref}</code> : selected.charge_id ? <code>{selected.charge_id}</code> : "Não informada na ocorrência"}</dd></div>
      {selected.kind === "payout_stuck" ? <div><dt>Confirmação</dt><dd>Aguardando retorno</dd></div>
        : selected.kind === "payout_event" ? <div><dt>Retorno informado</dt><dd>{outcomeLabel(selected.outcome)}</dd></div>
        : <div><dt>{isAsaasRefund(selected.outcome) ? "Valor devolvido" : "Valor recebido no evento"}</dt><dd>{selected.amount_cents === null ? "Não confirmado pelo evento" : formatCents(selected.amount_cents)}</dd></div>}
    </dl>
    {canFinance && selected.charge_id && canTrace(selected.charge_id) && <Link href={"/operador/movimentacoes?" + new URLSearchParams({ tipo: selected.outcome?.startsWith("asaas:PAYMENT_") ? "revisoes" : "recebimentos", referencia: selected.charge_id, escopo: "referencia" })}>Ver movimentações desta cobrança</Link>}
    </section>
  </div>;

  const card = (row: ReconciliationRow) => <>
    <header className="a2-recon-item-top"><div><strong>{alertTitle(row)}</strong><AdminBadge tone={row.kind === "payment_problem" || row.kind === "duplicate_payment" ? "danger" : "warning"}>{alertAge(row.happened_at, now)}</AdminBadge></div>
      <time dateTime={row.happened_at ?? undefined}>{row.happened_at ? formatDateTime(row.happened_at) : "Data indisponível"}</time></header>
    <div className="a2-recon-item-value">{row.amount_cents != null ? formatCents(Number(row.amount_cents)) : "Valor a confirmar"}</div>
    <p>{row.amount_cents != null ? isAsaasRefund(row.outcome) ? "Valor devolvido confirmado pelo Asaas" : "Valor informado na ocorrência" : row.outcome?.startsWith("asaas:PAYMENT_") ? "Confira o valor no extrato do Asaas." : "A origem não informou o valor."}</p>
    <p>{row.store_id ? <Link href={"/operador/lojas/" + row.store_id}>{row.store_name ?? "Loja"}</Link> : "Loja não identificada"} · <code>{row.charge_id ?? row.ref}</code></p>
    <p>{row.kind === "payout_stuck" ? (row.outcome ? "Último erro: " + row.outcome : "Aguardando o banco") : row.outcome === "amount_below_charge" ? "Valor abaixo da cobrança emitida" : outcomeLabel(row.outcome)}{row.kind !== "payout_stuck" && !row.charge_id && row.kind !== "payout_event" ? " · origem sem identificador de cobrança" : ""}</p>
    <small>Equipe indicada: Financeiro</small>
    {row === selected && <>
      {comparison}
      {chargeTimeline?.error && <AdminAlert tone="warning">Não foi possível consultar o histórico do pagamento.</AdminAlert>}
      {timelineRows.length > 0 && <section className="a2-recon-timeline"><h3>Histórico do pagamento</h3><ol>{timelineRows.map((item, index) => <li key={item.event + "-" + index}>
        <time dateTime={item.happened_at}>{formatDateTime(item.happened_at)}</time> · {TIMELINE_LABELS[item.event] ?? BANK_ALERT_LABELS["asaas:" + item.event]}
        {item.amount_cents !== null && <> · {formatCents(item.amount_cents)}</>}
        {item.reference && <> · <Link href="/operador/repasses">Ver repasses</Link></>}
      </li>)}</ol></section>}
    </>}
    <div className="a2-recon-item-actions">{row === selected ? <Link className="a2-button" href={pageHref(page) + "#cc-inbox-title"}>Voltar ao recorte</Link> : <Link className="a2-button" href={alertHref(row)} prefetch={false} aria-label={(canFinance ? "Abrir conferência" : "Ver ocorrência") + " de " + row.ref}>{canFinance ? "Abrir conferência" : "Ver ocorrência"}</Link>}
      {row.kind === "payout_stuck" ? canFinance && row === selected && <>
        <OperatorRecoverStuckPayout payoutId={row.ref} mode="link" label="Confirmar transferência encontrada" warning="O sistema confere referência, valor, destino e estado no Asaas." confirmLabel="Conferi a transferência no extrato." />
        <OperatorRecoverStuckPayout payoutId={row.ref} mode="confirm_absent" label="Confirmar ausência de transferência" warning="A consulta completa precisa confirmar a ausência. Esta ação libera somente uma tentativa futura." confirmLabel="Conferi o extrato e não encontrei a transferência." />
      </> : row.kind === "asaas_operation_uncertain" ? canFinance && row === selected && <OperatorUncertainChargeActions operationId={row.ref} />
        : canFinance && <OperatorReconciliationActions row={row} refundApproval={refundApprovals.get(row.ref)} />}
    </div>
  </>;

  return <><div className="screen-head"><div className="titles"><div className="eyebrow">Financeiro</div><h1>Conciliação</h1><p className="lede">O que caiu no Asaas e ainda não bateu com uma parcela do sistema. Vincule, dê baixa ou registre o tratamento.</p></div><div className="head-actions"><Link className="btn" href="/operador/financeiro">Financeiro</Link><Link className="btn" href="/operador/conciliacao?historico=1">Histórico</Link></div></div>
    <AdminHeading eyebrow="Financeiro · conciliação" title="Exceções de pagamento" description="Confira diferenças entre o Asaas e os registros internos. Ações de conciliação não substituem a conferência do extrato." actions={<>
      <Link className="a2-button" href="/operador/financeiro">Financeiro</Link><Link className="a2-button" href="/operador/conciliacao" aria-current={!history ? "page" : undefined}>Em aberto</Link><Link className="a2-button" href={historyHref()} aria-current={history ? "page" : undefined}>Histórico</Link>
      {canFinance && <Link className="a2-button" href="/operador/conciliacao/asaas">Avisos do Asaas</Link>}
      {canFinance && !history && !unavailable && <a className="a2-button" href={"/operador/conciliacao/exportar" + (kind ? "?tipo=" + kind : "")}><Download size={14} aria-hidden="true" /> Exportar CSV</a>}
    </>} />
    {params.conferido && <AdminAlert tone="success">Conferência registrada na auditoria. O item saiu da lista.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{ERRORS[params.erro] ?? ERRORS.conferir}</AdminAlert>}
    {!history && (summaryError || unavailable) && <AdminAlert tone="danger">Não foi possível carregar a conciliação. Atualize a página.</AdminAlert>}
    {(approvals?.error || !parsedApprovals) && <AdminAlert tone="warning">Não foi possível carregar os pedidos de reabertura.</AdminAlert>}

    {history ? <AdminPanel title="Histórico de conferências" description={(historyCount === null ? "Contagem indisponível" : historyCount + " conferência(s) no recorte") + " · data do registro original"} actions={(!historyFilters.referencia || canTrace(historyFilters.referencia)) && <Link className="a2-button" href={"/operador/auditoria?" + new URLSearchParams({ grupo: "dinheiro", foco: "conciliacao", ...(canTrace(historyFilters.referencia) ? { referencia: historyFilters.referencia } : {}), ...(historyFilters.de ? { de: historyFilters.de } : {}), ...(historyFilters.ate ? { ate: historyFilters.ate } : {}) })}>Eventos no período</Link>}>
      <form action="/operador/conciliacao" method="get" className="a2-recon-history-filters"><input type="hidden" name="historico" value="1" />
        <label className="a2-field"><span>Referência exata</span><input name="referencia" defaultValue={historyFilters.referencia} maxLength={120} placeholder="Cobrança, evento ou protocolo" /></label>
        <label className="a2-field"><span>Natureza</span><select name="natureza" defaultValue={historyFilters.natureza}><option value="">Todas</option>{Object.entries(HISTORY_DEAL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="a2-field"><span>Tratamento</span><select name="resolucao" defaultValue={historyFilters.resolucao}><option value="">Todos</option>{Object.entries(RESOLUTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="a2-field"><span>Situação</span><select name="situacao" defaultValue={historyFilters.situacao}><option value="">Todas</option>{Object.entries(HISTORY_STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="a2-field"><span>Registrada de</span><input name="de" type="date" defaultValue={historyFilters.de} /></label><label className="a2-field"><span>Registrada até</span><input name="ate" type="date" defaultValue={historyFilters.ate} /></label>
        <button className="a2-button is-primary" type="submit">Aplicar filtros</button>{Object.values(historyFilters).some(Boolean) && <Link className="a2-button" href="/operador/conciliacao?historico=1">Limpar</Link>}
      </form>
      {historyError && <AdminAlert tone="danger">Não foi possível carregar o histórico de conferências.</AdminAlert>}
      {historyError?.code === "PGRST103" && page > 1 && <Link className="a2-button" href={historyHref()}>Voltar à primeira página</Link>}
      {teamError && <AdminAlert tone="warning">Os nomes da equipe estão indisponíveis. O registro mostra o identificador.</AdminAlert>}
      {!historyError && !reviews?.length && <AdminEmpty title="Nenhuma conferência neste recorte" />}
      {!!reviews?.length && <AdminTable label="Histórico de conferências"><thead><tr><th>Conferência</th><th>Referência</th><th>Registro</th><th>Situação</th><th>Ações</th></tr></thead><tbody>
        {reviews.map((review) => <tr key={review.id}>
          <td>{formatDateTime(review.created_at)}<small>Responsável: {who(review.reviewed_by)}</small></td>
          <td>{review.kind === "payment" ? "Pagamento" : "Antecipação"}<small><code>{review.ref}</code></small>{canTrace(review.ref) && <Link href={"/operador/auditoria?" + new URLSearchParams({ grupo: "dinheiro", foco: "conciliacao", referencia: review.ref })}>Eventos desta referência</Link>}</td>
          <td><strong>{RESOLUTION_LABELS[review.resolution_type] ?? "Conferência anterior"}</strong><small>{review.note}</small>{review.evidence && <details><summary>Evidência registrada</summary><p>{review.evidence}</p></details>}</td>
          <td>{review.reopened_at ? <>Reaberta em {formatDateTime(review.reopened_at)}<small>{review.reopen_reason}</small><small>Responsável: {who(review.reopened_by)}</small></> : review.resolution_type === "linked" || review.resolution_type === "reprocessed" ? "Pagamento baixado" : "Conferência encerrada"}</td>
          <td>{canFinance && !review.reopened_at && <OperatorReopenReview id={review.id} />}</td>
        </tr>)}
      </tbody></AdminTable>}
      {!historyError && historyCount !== null && <AdminPagination page={page} count={historyCount} pageSize={HISTORY_PAGE_SIZE} href={historyHref} label="Páginas do histórico" />}
    </AdminPanel> : <>
      <div className="metrics"><div className="metric"><div className="m-label">Exceções abertas</div><div className="m-value">{summaryError ? "—" : open}</div><div className="m-note">Todos os tipos</div></div><div className="metric"><div className="m-label">Valor identificado</div><div className="m-value">{summaryError ? "—" : formatCents(totalCents)}</div><div className="m-note">Somente eventos com valor conhecido</div></div><div className="metric"><div className="m-label">Neste filtro</div><div className="m-value">{unavailable ? "—" : result?.count ?? 0}</div><div className="m-note">{kind ? RECONCILIATION_KINDS[kind].label : "Todos os tipos"}</div></div></div>
      <div className="card"><div className="toolbar"><nav className="tabs" aria-label="Situação da conciliação"><Link className={`tab${!kind ? " active" : ""}`} href="/operador/conciliacao">Pendentes <span className="t-count">{open}</span></Link><Link className="tab" href="/operador/conciliacao?tipo=payment_problem">Pagamentos</Link><Link className="tab" href="/operador/conciliacao?tipo=payout_stuck">Repasses</Link><Link className="tab" href="/operador/conciliacao?historico=1">Histórico</Link></nav><span style={{ flex: 1 }} /><form action="/operador/conciliacao" method="get" className="search-box"><input className="input" name="alerta" placeholder="Buscar referência ou descrição" /><button className="btn btn-sm" type="submit">Buscar</button></form></div><div className="table-wrap"><table className="tbl"><thead><tr><th>Quando</th><th>Movimentação no Asaas</th><th className="r">Valor</th><th>Origem</th><th>Situação</th><th className="r">Ação</th></tr></thead><tbody>{rows.map((row) => <tr key={row.kind + row.ref}><td>{row.happened_at ? formatDateTime(row.happened_at) : "—"}</td><td><div className="cell-main">{alertTitle(row)}</div><div className="cell-sub">{row.charge_id ?? row.ref}</div></td><td className="r money">{row.amount_cents == null ? "A confirmar" : formatCents(Number(row.amount_cents))}</td><td>{row.outcome ?? "Asaas"}</td><td><span className={`badge ${row.kind === "payment_problem" || row.kind === "duplicate_payment" ? "b-red" : "b-orange"}`}>{ALERT_LABELS[row.kind] ?? RECONCILIATION_KINDS[row.kind]?.label ?? "Pendente"}</span></td><td className="r"><Link className="btn btn-sm btn-primary" href={`/operador/conciliacao?abrir=${encodeURIComponent(alertKey(row))}`}>Conciliar</Link></td></tr>)}{!rows.length && <tr><td colSpan={6}><div className="empty"><h3>Tudo conciliado</h3><p>Movimentações sem vínculo aparecerão aqui.</p></div></td></tr>}</tbody></table></div></div>
      {selected && <><Link className="overlay open" href="/operador/conciliacao" aria-label="Fechar" /><aside className="drawer open" role="dialog" aria-modal="true" aria-label="Detalhes da conciliação"><div className="drawer-head"><div><h2>{alertTitle(selected)}</h2><p>{selected.happened_at ? formatDateTime(selected.happened_at) : "Data indisponível"}</p></div><Link href="/operador/conciliacao" aria-label="Fechar">×</Link></div><div className="drawer-body"><div className="d-section"><h3>Comparação sistema × Asaas</h3><div className="grid-2"><div className="card card-pad"><b>CredCompras</b><p>{selected.ref}</p><p>{selected.amount_cents == null ? "Valor a confirmar" : formatCents(Number(selected.amount_cents))}</p></div><div className="card card-pad"><b>Asaas</b><p>{selected.charge_id ?? "Referência não informada"}</p><p>{outcomeLabel(selected.outcome)}</p></div></div></div><div className="d-section"><h3>Resolver</h3>{canFinance && (selected.kind === "payout_stuck" ? <OperatorRecoverStuckPayout payoutId={selected.ref} mode="confirm_absent" label="Confirmar ausência no banco" warning="Confira o extrato antes de confirmar." confirmLabel="Conferi o extrato." /> : selected.kind === "asaas_operation_uncertain" ? <OperatorUncertainChargeActions operationId={selected.ref} /> : <OperatorReconciliationActions row={selected} refundApproval={refundApprovals.get(selected.ref)} />)}</div></div></aside></>}
      {canFinance && <AdminPanel title="Despesas administrativas" description="Lançamentos do mês; não fazem parte da fila de conciliação." actions={<Link className="a2-button" href="/operador/custos">Ver despesas</Link>}>
        {expensesResult.error ? <AdminAlert tone="warning">Não foi possível carregar as despesas deste mês.</AdminAlert> : expenses.length === 0 ? <AdminEmpty title="Nenhuma despesa neste mês" /> : <AdminTable label="Despesas administrativas do mês"><thead><tr><th>Descrição</th><th>Situação</th><th>Valor</th></tr></thead><tbody>{expenses.map((expense) => <tr key={expense.id}><td>{expense.description}</td><td><AdminBadge tone={expense.status === "paid" ? "success" : expense.status === "planned" ? "warning" : "neutral"}>{expense.status === "paid" ? "Paga" : expense.status === "planned" ? "Prevista" : "Cancelada"}</AdminBadge></td><td>{formatCents(Number(expense.amount_cents))}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel>}
      <AdminPanel title="Fila de conferência" description={!unavailable && result ? result.count + " ocorrência(s)" + (!summaryError && !kind && open > 0 ? " · " + formatCents(totalCents) + " identificados" : "") : "Os itens de maior risco aparecem primeiro."}>
        <form id="cc-inbox-title" className="a2-recon-kind-filter" action="/operador/conciliacao" method="get"><label className="a2-field"><span>Tipo de exceção</span><select name="tipo" defaultValue={kind ?? ""}><option value="">Todos os tipos{!summaryError && " (" + open + ")"}</option>{RECONCILIATION_KIND_KEYS.map((key) => <option key={key} value={key}>{ALERT_LABELS[key] ?? RECONCILIATION_KINDS[key].label}{!summaryError && " (" + (totals.get(key)?.count ?? 0) + ")"}</option>)}</select></label><button className="a2-button is-primary" type="submit">Aplicar</button></form>
        {kind && <p className="a2-recon-note">{RECONCILIATION_KINDS[kind].help}</p>}
        {!unavailable && result?.count === 0 && <AdminEmpty title={"Nada a conferir" + (kind ? " neste tipo." : ".")} description={kind ? "Escolha outro tipo para ver as demais exceções." : "Diferenças entre o banco e o sistema aparecem aqui."} action={<Link className="a2-button" href="/operador/saude">Saúde do sistema</Link>} />}
        {!unavailable && (result?.count ?? 0) > 1000 && <AdminAlert tone="warning">Escolha um tipo com até mil alertas para exportar o recorte completo.</AdminAlert>}
        {!unavailable && requestedAlert && !selected && <AdminAlert tone="info">Esta ocorrência saiu da página ou foi encerrada. Confira a lista atual ou o histórico.</AdminAlert>}
        {urgent && <article className="a2-recon-urgent" id={selected ? "alerta-selecionado" : undefined} tabIndex={selected ? -1 : undefined} aria-label={selected ? "Ocorrência selecionada" : "Prioridade desta página"}><AdminBadge tone="danger">{selected ? "Ocorrência selecionada" : "Prioridade da fila"}</AdminBadge>{card(urgent)}</article>}
        {others.length > 0 && <div className="a2-recon-lanes">{lanes.filter((lane) => lane.items.length > 0).map((lane) => <AdminPanel key={lane.key} title={lane.title} description={lane.items.length + " ocorrência(s)"}><ul>{lane.items.map((row) => <li key={row.kind + "-" + row.ref} className="a2-recon-lane-item">{card(row)}</li>)}</ul></AdminPanel>)}</div>}
        {!unavailable && result && <AdminPagination page={page} count={result.count} pageSize={100} href={pageHref} label="Páginas dos alertas financeiros" />}
      </AdminPanel>
      <details className="a2-recon-guidance"><summary>Como conferir e registrar a resolução</summary><p>Confira a origem e o extrato. Vincular e reprocessar usam a confirmação do banco e as regras de baixa, com proteção contra repetição. Para devoluções ou créditos feitos fora do sistema, registre autoria, motivo e evidência. Consulte ocorrências antigas na <Link href="/operador/auditoria?tipo=payment.needs_review">auditoria</Link>.</p></details>
    </>}
  </>;
}
