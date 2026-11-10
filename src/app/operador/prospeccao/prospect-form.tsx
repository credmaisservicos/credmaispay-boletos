"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { PendingSubmit } from "@/components/pending-submit";
import { saveOperatorProspect, type OperatorModuleFormState } from "@/app/actions/operator-modules";
import { PROSPECT_STAGES, type OperatorProspect } from "@/lib/operator-modules";
import { commercialHiddenParams } from "@/lib/commercial-reporting";

export type CommercialOwner = { user_id: string; email: string; active: boolean; operator_role: string };
export function ProspectForm({ owners, prospect, currentUser, returnParams = {} }: { owners: CommercialOwner[]; prospect?: OperatorProspect; currentUser: string; returnParams?: Record<string, string | undefined> }) {
  const [state, action] = useActionState<OperatorModuleFormState, FormData>(async (previous, data) => {
    const values = Object.fromEntries(["id","name","contact","owner_id","stage","next_contact_on","notes"].map(name => [name, String(data.get(name) ?? "")]));
    try { return await saveOperatorProspect(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { values, message: "Não foi possível confirmar o envio. Seus campos foram preservados. Confira a lista antes de tentar novamente." };
    }
  }, {});
  const ownerId = state.values?.owner_id ?? prospect?.owner_id ?? currentUser;
  const missingOwner = !owners.some(owner => owner.user_id === ownerId);
  return <form action={action} className="decision-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    {commercialHiddenParams(returnParams, []).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <input type="hidden" name="id" value={prospect?.id ?? ""} />
    <label>Nome comercial da possível loja<input name="name" defaultValue={state.values?.name ?? prospect?.name} required minLength={2} maxLength={120} autoComplete="organization" /></label>
    <label>Contato comercial<input name="contact" defaultValue={state.values?.contact ?? prospect?.contact} required minLength={3} maxLength={200} placeholder="Nome e telefone ou e-mail comercial" /></label>
    <label>Responsável<select name="owner_id" defaultValue={ownerId} required>{missingOwner && <option value={ownerId} disabled>Responsável sem acesso ativo — selecione outro</option>}{owners.map(owner => <option value={owner.user_id} key={owner.user_id}>{owner.email}</option>)}</select></label>
    <label>Etapa<select name="stage" defaultValue={state.values?.stage ?? prospect?.stage ?? "new"}>{Object.entries(PROSPECT_STAGES).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
    <label>Próximo retorno<input type="date" name="next_contact_on" defaultValue={state.values?.next_contact_on ?? prospect?.next_contact_on ?? ""} /></label>
    <label>Notas comerciais<textarea name="notes" rows={3} defaultValue={state.values?.notes ?? prospect?.notes} maxLength={2000} placeholder="Interesse e resultado do contato. Não inclua CPF ou documentos." /></label>
    <PendingSubmit className="button-primary" disabled={owners.length === 0}>{prospect ? "Salvar acompanhamento" : "Cadastrar contato"}</PendingSubmit>
    <p className="form-microcopy">Somente administradores ativos podem ser responsáveis. Encaminhar ao cadastro registra a etapa; o cadastro completo e o convite são feitos separadamente.</p>
  </form>;
}
