"use client";

import { useActionState, useState, type ReactNode } from "react";
import { recoverAsaasCharge, recoverStuckPayout, reopenAsaasRefund, resolveReconciliation, prepareReconciliationLink, confirmReconciliationLink } from "@/app/actions/reconciliation-resolution";
import { reopenReconciliation } from "@/app/actions/financial-management";
import type { FinancialState } from "@/lib/actions/action-state";
import type { ReconciliationRow } from "@/lib/operator/reconciliation";
import { isAsaasDispute, isAsaasRefund } from "@/lib/operator/reconciliation";
import type { RefundApproval } from "./operator-reconciliation-types";
import { AdminAlert } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { formatCents } from "@/lib/ui/labels";

export function OperatorFinancialForm({ action, hidden, label, warning, confirmLabel, children, reason = true }: {
  action: (previous: FinancialState, data: FormData) => Promise<FinancialState>;
  hidden: Record<string, string>; label: string; warning: string; confirmLabel: string;
  children?: ReactNode; reason?: boolean;
}) {
  const [state, dispatch, pending] = useActionState<FinancialState, FormData>(action, {});
  return <details className="a2-recon-action"><summary className="a2-button">{label}</summary><form action={dispatch}>
    {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}<p>{warning}</p>{children}
    {reason && <label className="a2-field"><span>Motivo</span><input name="reason" required minLength={3} maxLength={300} disabled={pending} /></label>}
    <label className="a2-recon-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={pending} />{confirmLabel}</label>
    {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}{state.success && <AdminAlert tone="success">{state.success}</AdminAlert>}
    <AdminSubmit disabled={pending || Boolean(state.success)}>{label}</AdminSubmit>
  </form></details>;
}

export function OperatorReconciliationActions({ row, refundApproval }: { row: ReconciliationRow; refundApproval?: RefundApproval }) {
  if (isAsaasDispute(row.outcome)) return <p className="a2-recon-note">Aguardando o desfecho confirmado pelo Asaas.</p>;
  const hidden = { kind: row.kind, ref: row.ref, outcome: row.outcome ?? "" };
  const evidence = <label className="a2-field"><span>Evidência ou referência do comprovante</span><textarea name="evidence" required minLength={3} maxLength={500} rows={2} placeholder="Referência no extrato ou protocolo do banco. Não inclua senhas nem dados bancários completos." /></label>;
  return <div className="a2-recon-actions">
    {isAsaasRefund(row.outcome) && (refundApproval?.requested_by_me
      ? <p className="a2-recon-note">Aguardando o segundo aval para reabrir {formatCents(refundApproval.amount_cents)}.</p>
      : <OperatorFinancialForm action={reopenAsaasRefund} hidden={{ ref: row.ref, request_id: refundApproval?.id ?? "" }} label={refundApproval ? "Confirmar reabertura" : "Solicitar reabertura da parcela"} warning={refundApproval ? `Saldo a reabrir: ${formatCents(refundApproval.amount_cents)}. Motivo do primeiro aval: ${refundApproval.reason}` : "O Asaas confere quanto foi devolvido. Outro operador do financeiro precisa aprovar a reabertura."} confirmLabel={refundApproval ? "Confirmo o saldo indicado" : "Confirmo o pedido"} />)}
    {row.kind !== "payout_event" && row.kind !== "duplicate_payment" && !row.outcome?.startsWith("asaas:PAYMENT_") && !row.outcome?.startsWith("amount_above_") && <OperatorFinancialForm action={resolveReconciliation} hidden={{ ...hidden, mode: "reprocess" }} label="Reprocessar vínculo" warning="Usa o evento bancário original. Só dá baixa quando valor e situação da dívida permitem; não aceita baixa genérica." confirmLabel="Conferi a origem e autorizo reprocessar">{evidence}</OperatorFinancialForm>}
    {row.kind === "unknown_charge" && row.charge_id && <OperatorReconciliationLinkForm eventId={row.ref} />}
    <OperatorFinancialForm action={resolveReconciliation} hidden={{ ...hidden, mode: "external" }} label="Registrar tratamento externo" warning="Registre somente um procedimento comprovado fora do sistema. Não faz devolução, crédito, repasse nem baixa da dívida." confirmLabel="Confirmo a evidência; este registro não movimenta dinheiro nem dá baixa">
      <label className="a2-field"><span>Procedimento comprovado</span><select name="resolution" required defaultValue=""><option value="" disabled>Selecione</option><option value="external_refund">Devolução realizada fora do sistema</option><option value="external_credit">Crédito formalizado fora do sistema</option><option value="external_adjustment">Ajuste realizado fora do sistema</option><option value="verified_no_movement">Conferido sem movimentação</option></select></label>{evidence}
    </OperatorFinancialForm>
  </div>;
}

export function OperatorReconciliationLinkForm({ eventId }: { eventId: string }) {
  const [prepared, prepare, preparing] = useActionState(prepareReconciliationLink, {});
  const [completed, complete, completing] = useActionState(confirmReconciliationLink, {});
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [checked, setChecked] = useState(false);
  const approval = prepared.approval?.reason === reason.trim() && prepared.approval.evidence === evidence.trim() ? prepared.approval : undefined;
  const disabled = preparing || completing || Boolean(completed.success);
  return <details className="a2-recon-action"><summary className="a2-button">Vincular Pix comprovado</summary><div className="a2-recon-link-forms">
    <form action={prepare}><input type="hidden" name="ref" value={eventId} /><p>O banco precisa comprovar Pix pago, valor igual ao evento e referência exata da dívida. A consulta identifica cliente, loja e parcela.</p>
      <label className="a2-field"><span>Motivo</span><input name="reason" required minLength={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} disabled={disabled} /></label>
      <label className="a2-field"><span>Evidência</span><textarea name="evidence" required minLength={3} maxLength={500} rows={2} value={evidence} onChange={(event) => setEvidence(event.target.value)} disabled={disabled} /></label>
      <label className="a2-recon-confirm"><input type="checkbox" name="confirm" value="yes" required checked={checked} onChange={(event) => setChecked(event.target.checked)} disabled={disabled} />Conferi a origem deste recebimento e autorizo consultar o vínculo.</label>
      {prepared.error && <AdminAlert tone="danger">{prepared.error}</AdminAlert>}
      <AdminSubmit disabled={disabled} pendingLabel="Consultando banco…">{approval ? "Consultar novamente" : "Consultar banco"}</AdminSubmit>
    </form>
    {approval && <form action={complete}><input type="hidden" name="request_id" value={approval.request_id} />
      <AdminAlert tone="info"><strong>Pix pago: {formatCents(Number(approval.amount_cents))}</strong><br />{approval.label}{approval.customer_name && <><br />Cliente: {approval.customer_name}</>}<br />Loja: {approval.store_name}</AdminAlert>
      <p>A confirmação vale por 5 minutos e consulta o banco novamente. Só prossiga se esta for a dívida do recebimento.</p>
      <label className="a2-recon-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={disabled} />Confirmo cliente, loja e valor e autorizo vincular e dar baixa.</label>
      {completed.error && <AdminAlert tone="danger">{completed.error}</AdminAlert>}{completed.success && <AdminAlert tone="success">{completed.success}</AdminAlert>}
      <AdminSubmit disabled={disabled} pendingLabel="Confirmando pagamento…">Vincular e dar baixa</AdminSubmit>
    </form>}
  </div></details>;
}

export function OperatorUncertainChargeActions({ operationId }: { operationId: string }) {
  const [state, dispatch, pending] = useActionState<FinancialState, FormData>(recoverAsaasCharge, {});
  return <form action={dispatch} className="a2-recon-uncertain"><input type="hidden" name="operation_id" value={operationId} /><p>Confira a referência original no Asaas. A ausência exige duas consultas vazias.</p>
    <div><AdminSubmit name="mode" value="inspect" disabled={pending} pendingLabel="Consultando…">Consultar no Asaas</AdminSubmit><AdminSubmit name="mode" value="confirm_absent" disabled={pending} pendingLabel="Conferindo…">Confirmar ausência</AdminSubmit><AdminSubmit name="mode" value="link" disabled={pending} pendingLabel="Conferindo…">Vincular cobrança encontrada</AdminSubmit></div>
    {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}{state.success && <AdminAlert tone="success">{state.success}</AdminAlert>}
  </form>;
}

export function OperatorRecoverStuckPayout({ payoutId, mode, label, warning, confirmLabel }: { payoutId: string; mode: "link" | "confirm_absent"; label: string; warning: string; confirmLabel: string }) {
  const action = recoverStuckPayout;
  const [state, dispatch, pending] = useActionState<FinancialState, FormData>(action, {});
  return <details className="a2-recon-action"><summary className="a2-button">{label}</summary><form action={dispatch}><input type="hidden" name="payout_id" value={payoutId} /><input type="hidden" name="mode" value={mode} /><p>{warning}</p>
    <label className="a2-field"><span>Motivo</span><input name="reason" required minLength={3} maxLength={300} disabled={pending} /></label><label className="a2-recon-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={pending} />{confirmLabel}</label>
    {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}{state.success && <AdminAlert tone="success">{state.success}</AdminAlert>}
    <AdminSubmit disabled={pending || Boolean(state.success)}>{label}</AdminSubmit>
  </form></details>;
}

export function OperatorReopenReview({ id }: { id: string }) {
  const [state, dispatch, pending] = useActionState<FinancialState, FormData>(reopenReconciliation, {});
  return <details className="a2-recon-action"><summary className="a2-button">Reabrir conferência</summary><form action={dispatch}><input type="hidden" name="id" value={id} /><p>A conferência continua no histórico. A exceção volta à fila se ainda estiver pendente na origem. Não movimenta dinheiro.</p>
    <label className="a2-field"><span>Motivo</span><input name="reason" required minLength={3} maxLength={300} disabled={pending} /></label><label className="a2-recon-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={pending} />Confirmo que a conferência foi encerrada por engano.</label>
    {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}{state.success && <AdminAlert tone="success">{state.success}</AdminAlert>}
    <AdminSubmit disabled={pending || Boolean(state.success)}>Reabrir conferência</AdminSubmit>
  </form></details>;
}
