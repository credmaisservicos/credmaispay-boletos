"use client";
import { useActionState } from "react";
import { emitAsaasBoleto } from "@/app/actions/asaas";
export function AsaasBoletoForm({ kind, id, reissue = false }: { kind: "installment" | "agreement_installment" | "fee"; id: string; reissue?: boolean }) {
  const [state, action, pending] = useActionState(emitAsaasBoleto, {});
  return <details className="boleto-details"><summary className="disclosure-button">{reissue ? "Emitir de novo" : "Emitir pelo Asaas"}</summary>
    <form action={action} className="boleto-form"><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
      <p className="form-microcopy">{reissue ? "Já existe um boleto. Use só se ele não puder ser pago: emite outra cobrança com o valor e vencimento desta parcela. " : "Emite uma cobrança real com o valor e vencimento desta parcela. "}As tarifas são da CredMaisPay.</p>
      <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={pending} />Conferi os dados e confirmo a emissão.</label>
      {state.error && <p role="alert" className="form-error">{state.error}</p>}{state.success && <p role="status" className="info-banner">{state.success}</p>}
      <button type="submit" className="button-secondary !min-h-9" disabled={pending || Boolean(state.success)}>{pending ? "Emitindo…" : "Emitir boleto"}</button>
    </form></details>;
}