import { ActionMenu } from "@/components/action-menu";
import { FinancialForm } from "@/components/billing/financial-form";
import { ReconciliationLinkForm } from "@/components/billing/reconciliation-link-form";
import { reopenAsaasRefund, resolveReconciliation } from "@/app/actions/reconciliation-resolution";
import { isAsaasDispute, isAsaasRefund, type ReconciliationRow } from "@/lib/operator/reconciliation";
import { formatCents } from "@/lib/ui/labels";

export const RESOLUTION_LABELS: Record<string, string> = {
  legacy_review: "Conferência anterior",
  reprocessed: "Pagamento reprocessado",
  linked: "Pagamento vinculado e baixado",
  external_refund: "Devolução externa informada",
  external_credit: "Crédito externo informado",
  external_adjustment: "Ajuste externo informado",
  verified_no_movement: "Conferência sem movimentação",
  installment_reopened: "Parcela reaberta após estorno",
};

export type RefundApproval = { id: string; requested_by_me: boolean; amount_cents: number; reason: string };

export function ReconciliationActions({ row, refundApproval }: { row: ReconciliationRow; refundApproval?: RefundApproval }) {
  if (isAsaasDispute(row.outcome)) return <p className="ob-quiet">Aguardando o desfecho confirmado pelo Asaas.</p>;
  const hidden = { kind: row.kind, ref: row.ref, outcome: row.outcome ?? "" };
  const evidence = <label>Evidência ou referência do comprovante<textarea name="evidence" required minLength={3} maxLength={500} rows={2} placeholder="Referência no extrato, protocolo do banco ou comprovante arquivado. Não inclua senhas nem dados bancários completos." /></label>;
  return <ActionMenu>
    {isAsaasRefund(row.outcome) && (refundApproval?.requested_by_me
      ? <p className="ob-quiet">Aguardando o segundo aval para reabrir {formatCents(refundApproval.amount_cents)}.</p>
      : <FinancialForm action={reopenAsaasRefund} hidden={{ ref: row.ref, request_id: refundApproval?.id ?? "" }}
        label={refundApproval ? "Confirmar reabertura" : "Solicitar reabertura da parcela"}
        warning={refundApproval ? `Saldo a reabrir: ${formatCents(refundApproval.amount_cents)}. Motivo do primeiro aval: ${refundApproval.reason}`
          : "A consulta ao Asaas confere quanto foi devolvido. Outro operador do financeiro precisa aprovar a reabertura."}
        confirmLabel={refundApproval ? "Confirmo o saldo indicado para reabertura" : "Confirmo o pedido de reabertura"} />)}
    {row.kind !== "payout_event" && row.kind !== "duplicate_payment" && !row.outcome?.startsWith("asaas:PAYMENT_") && <FinancialForm action={resolveReconciliation} hidden={{ ...hidden, mode: "reprocess" }}
      label="Reprocessar vínculo existente" warning="Usa o evento bancário original e o vínculo já registrado. Só dá baixa quando valor e situação da dívida permitem. Não aceita baixa genérica."
      confirmLabel="Conferi a origem e autorizo reprocessar este pagamento">{evidence}</FinancialForm>}
    {row.kind === "unknown_charge" && row.charge_id && <ReconciliationLinkForm eventId={row.ref} />}
    <FinancialForm action={resolveReconciliation} hidden={{ ...hidden, mode: "external" }} label="Registrar tratamento externo"
      warning="Anote somente um procedimento já comprovado no banco ou fora deste sistema. Este registro encerra a conferência; não faz devolução, crédito, repasse nem baixa da dívida."
      confirmLabel="Confirmo a evidência do procedimento e entendo que este registro não movimenta dinheiro">
      <label>Procedimento comprovado<select name="resolution" required defaultValue=""><option value="" disabled>Selecione</option><option value="external_refund">Devolução realizada fora do sistema</option><option value="external_credit">Crédito formalizado fora do sistema</option><option value="external_adjustment">Ajuste realizado fora do sistema</option><option value="verified_no_movement">Conferência concluída sem movimentação necessária</option></select></label>
      {evidence}
    </FinancialForm>
  </ActionMenu>;
}
