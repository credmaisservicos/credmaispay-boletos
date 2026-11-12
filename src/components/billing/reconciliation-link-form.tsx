"use client";

import { useActionState, useState } from "react";
import { ModalAction } from "@/components/modal-action";
import { confirmReconciliationLink, prepareReconciliationLink } from "@/app/actions/reconciliation-resolution";
import { PendingSubmit } from "@/components/pending-submit";
import { formatCents } from "@/lib/ui/labels";

export function ReconciliationLinkForm({ eventId }: { eventId: string }) {
  const [prepared, prepare, preparing] = useActionState(prepareReconciliationLink, {});
  const [completed, complete, completing] = useActionState(confirmReconciliationLink, {});
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState("");
  const [checked, setChecked] = useState(false);
  const approval = prepared.approval?.reason === reason.trim() && prepared.approval.evidence === evidence.trim() ? prepared.approval : undefined;
  return <ModalAction label="Vincular Pix comprovado" title="Vincular Pix comprovado">
    <form action={prepare} className="boleto-form">
      <input type="hidden" name="ref" value={eventId} />
      <p className="form-microcopy !m-0">O banco precisa comprovar Pix pago, mesmo valor do evento e referência exata da dívida. Consulte para identificar cliente, loja e parcela antes de autorizar a baixa.</p>
      <label>Motivo<input name="reason" required minLength={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} disabled={preparing || completing || Boolean(completed.success)} /></label>
      <label>Evidência ou referência do comprovante<textarea name="evidence" required minLength={3} maxLength={500} rows={2} value={evidence} onChange={(event) => setEvidence(event.target.value)} disabled={preparing || completing || Boolean(completed.success)} placeholder="Referência no extrato ou protocolo do banco. Não inclua senhas nem dados bancários completos." /></label>
      <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required checked={checked} onChange={(event) => setChecked(event.target.checked)} disabled={preparing || completing || Boolean(completed.success)} />Conferi a origem deste recebimento e quero consultar o vínculo no banco</label>
      {prepared.error && <p role="alert" className="form-error">{prepared.error}</p>}
      <PendingSubmit className="button-secondary" pendingLabel="Consultando banco…" disabled={preparing || completing || Boolean(completed.success)}>{approval ? "Consultar novamente" : "Consultar banco"}</PendingSubmit>
    </form>
    {approval && <form action={complete} className="boleto-form">
      <input type="hidden" name="request_id" value={approval.request_id} />
      <div className="info-banner" role="status"><strong className="block">Pix pago: {formatCents(Number(approval.amount_cents))}</strong><span className="block">{approval.label}</span>{approval.customer_name && <span className="block">Cliente: {approval.customer_name}</span>}<span className="block">Loja: {approval.store_name}</span></div>
      <p className="form-microcopy !m-0">A confirmação vale por 5 minutos e verifica o banco novamente. Só conclua se esta é a dívida do recebimento. A baixa segue as regras existentes de repasse.</p>
      <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={preparing || completing || Boolean(completed.success)} />Confirmo o cliente, a loja e o valor exibidos e autorizo vincular e dar baixa</label>
      {completed.error && <p role="alert" className="form-error">{completed.error}</p>}
      {completed.success && <p role="status" className="info-banner">{completed.success}</p>}
      <PendingSubmit className="button-secondary" pendingLabel="Confirmando pagamento…" disabled={preparing || completing || Boolean(completed.success)}>Vincular e dar baixa</PendingSubmit>
    </form>}
  </ModalAction>;
}
