import { PendingSubmit } from "@/components/pending-submit";
import { saveOperatorProspect } from "@/app/actions/operator-modules";
import { PROSPECT_STAGES, type OperatorProspect } from "@/lib/operator-modules";

export type CommercialOwner = { user_id: string; email: string; active: boolean; operator_role: string };
export function ProspectForm({ owners, prospect, currentUser }: { owners: CommercialOwner[]; prospect?: OperatorProspect; currentUser: string }) {
  const missingOwner = prospect && !owners.some(owner => owner.user_id === prospect.owner_id);
  return <form action={saveOperatorProspect} className="decision-form">
    <input type="hidden" name="id" value={prospect?.id ?? ""} />
    <label>Nome comercial da possível loja<input name="name" defaultValue={prospect?.name} required minLength={2} maxLength={120} autoComplete="organization" /></label>
    <label>Contato comercial<input name="contact" defaultValue={prospect?.contact} required minLength={3} maxLength={200} placeholder="Nome e telefone ou e-mail comercial" /></label>
    <label>Responsável<select name="owner_id" defaultValue={prospect?.owner_id ?? currentUser} required>{missingOwner && <option value={prospect.owner_id} disabled>Responsável sem acesso ativo — selecione outro</option>}{owners.map(owner => <option value={owner.user_id} key={owner.user_id}>{owner.email}</option>)}</select></label>
    <label>Etapa<select name="stage" defaultValue={prospect?.stage ?? "new"}>{Object.entries(PROSPECT_STAGES).map(([key, label]) => <option value={key} key={key}>{label}</option>)}</select></label>
    <label>Próximo retorno<input type="date" name="next_contact_on" defaultValue={prospect?.next_contact_on ?? ""} /></label>
    <label>Notas comerciais<textarea name="notes" rows={3} defaultValue={prospect?.notes} maxLength={2000} placeholder="Interesse e resultado do contato. Não inclua CPF ou documentos." /></label>
    <PendingSubmit className="button-primary" disabled={owners.length === 0}>{prospect ? "Salvar acompanhamento" : "Cadastrar contato"}</PendingSubmit>
    <p className="form-microcopy">Somente administradores ativos podem ser responsáveis. Encaminhar ao cadastro registra a etapa; o cadastro completo e o convite são feitos separadamente.</p>
  </form>;
}
