"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { returnStoreSignupForCorrection } from "@/app/actions/admin-management";
import { AdminAlert, AdminPanel } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

export function OperatorSignupCorrection({ id }: { id: string }) {
  const [state, action] = useActionState(returnStoreSignupForCorrection, {});
  const router = useRouter();
  return <details className="osr-correction"><summary className="a2-button is-secondary">Devolver para correção</summary>
    <form action={action} className="osr-correction-form"><input type="hidden" name="id" value={id} /><label>O que a loja precisa corrigir<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label><label className="osr-check"><input type="checkbox" name="send_email" value="yes" defaultChecked /> Enviar link por e-mail ao responsável</label><p>O link vale 7 dias e permite um envio. CPF, e-mails, chave Pix e documento devem ser informados novamente.</p>
      {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}{state.link && <AdminPanel title="Link de correção criado" description={state.emailedTo ? `Envio solicitado para ${state.emailedTo}` : "Envie este link por outro canal."}><a className="osr-correction-link" href={state.link}>{state.link}</a><button className="a2-button is-secondary" type="button" onClick={() => router.refresh()}>Atualizar cadastro</button></AdminPanel>}
      <AdminSubmit className="is-secondary" pendingLabel="Gerando link…">Gerar link</AdminSubmit>
    </form>
  </details>;
}
