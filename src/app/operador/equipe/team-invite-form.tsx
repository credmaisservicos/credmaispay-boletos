"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { inviteOperator, type OperatorInviteState } from "@/app/actions/operator-team";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { OPERATOR_ROLE_LABELS } from "@/lib/operator/permissions";

export function TeamInviteForm({ view }: { view: string }) {
  const [state, action] = useActionState<OperatorInviteState, FormData>(async (previous, data) => {
    const values = Object.fromEntries(["email", "operator_role"].map((name) => [name, String(data.get(name) ?? "")]));
    try {
      return await inviteOperator(previous, data);
    } catch (error) {
      unstable_rethrow(error);
      return { values, message: "Não foi possível confirmar o envio. Seus campos foram preservados. Confira a lista antes de tentar novamente." };
    }
  }, {});

  return <form action={action} className="eq2-invite-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="eq2-inline-error" role="alert">{state.message}</p>}
    <input type="hidden" name="filtro" value={view} />
    <label className="a2-field" htmlFor="operator-email">E-mail<input id="operator-email" name="email" type="email" defaultValue={state.values?.email} required autoComplete="off" /></label>
    <label className="a2-field" htmlFor="operator-role">Papel<select id="operator-role" name="operator_role" defaultValue={state.values?.operator_role ?? "analyst"}>{Object.entries(OPERATOR_ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
    <AdminSubmit className="is-primary" pendingLabel="Adicionando…">Adicionar operador</AdminSubmit>
  </form>;
}
