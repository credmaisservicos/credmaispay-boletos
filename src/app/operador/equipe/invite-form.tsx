"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { inviteOperator, type OperatorInviteState } from "@/app/actions/operator-team";
import { PendingSubmit } from "@/components/pending-submit";
import { OPERATOR_ROLE_LABELS } from "@/lib/operator/permissions";

export function OperatorInviteForm({ view }: { view: string }) {
  const [state, action] = useActionState<OperatorInviteState, FormData>(async (previous, data) => {
    const values = Object.fromEntries(["email","operator_role"].map(name => [name, String(data.get(name) ?? "")]));
    try { return await inviteOperator(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { values, message: "Não foi possível confirmar o envio. Seus campos foram preservados. Confira a lista antes de tentar novamente." };
    }
  }, {});
  return <form action={action} className="decision-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    <input type="hidden" name="situacao" value={view} />
    <div className="form-field"><label htmlFor="operator-email">E-mail</label><input id="operator-email" name="email" type="email" defaultValue={state.values?.email} required autoComplete="off" /></div>
    <div className="form-field"><label htmlFor="operator-role">Papel</label><select id="operator-role" name="operator_role" defaultValue={state.values?.operator_role ?? "analyst"}>{Object.entries(OPERATOR_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
    <PendingSubmit className="button-primary" pendingLabel="Adicionando…">Adicionar operador</PendingSubmit>
  </form>;
}
