"use client";

import { useActionState } from "react";
import { recoverAsaasCharge } from "@/app/actions/reconciliation-resolution";
import { PendingSubmit } from "@/components/pending-submit";

export function UncertainChargeActions({ operationId }: { operationId: string }) {
  const [state, action] = useActionState(recoverAsaasCharge, {});
  return <form action={action} className="decision-form">
    <input type="hidden" name="operation_id" value={operationId} />
    <p>Confira a referência original no Asaas. A ausência só é confirmada depois de duas consultas vazias.</p>
    <div className="ob-acts">
      <PendingSubmit className="button-secondary" name="mode" value="inspect" pendingLabel="Consultando…">Consultar no Asaas</PendingSubmit>
      <PendingSubmit className="button-secondary" name="mode" value="confirm_absent" pendingLabel="Conferindo…">Confirmar que não existe</PendingSubmit>
      <PendingSubmit className="button-secondary" name="mode" value="link" pendingLabel="Conferindo…">Vincular cobrança encontrada</PendingSubmit>
    </div>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    {state.success && <p className="info-banner" role="status">{state.success}</p>}
  </form>;
}
