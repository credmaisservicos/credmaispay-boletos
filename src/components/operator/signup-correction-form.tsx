"use client";

import { useActionState } from "react";
import { ModalAction } from "@/components/modal-action";
import { useRouter } from "next/navigation";
import { returnStoreSignupForCorrection } from "@/app/actions/admin-management";

export function SignupCorrectionForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(returnStoreSignupForCorrection, {});
  const router = useRouter();
  return <ModalAction label="Devolver para correção" title="Devolver para correção">
    <form action={action} className="boleto-form">
      <input type="hidden" name="id" value={id} />
      <label>O que a loja precisa corrigir<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
      <label className="cancel-confirm"><input type="checkbox" name="send_email" value="yes" defaultChecked /> Enviar o link por e-mail ao responsável (desmarque se o e-mail do cadastro estiver errado)</label>
      <p className="form-microcopy">O link vale sete dias e abre o formulário com os dados da loja; CPF, e-mails e chave Pix são digitados de novo. O novo envio fica vinculado ao original. Gerar novamente cancela o link anterior.</p>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      {state.link && <p className="info-banner" role="status">Cadastro devolvido. {state.emailedTo ? `E-mail enviado para ${state.emailedTo}. Se preferir, envie também este link:` : "Não há e-mail válido no cadastro: envie este link à loja:"} <a className="table-link break-all" href={state.link}>{state.link}</a></p>}
      {state.link && <button className="button-secondary" type="button" onClick={() => router.refresh()}>Pronto: atualizar</button>}
      <button type="submit" className="button-secondary" disabled={pending}>{pending ? "Gerando…" : "Gerar link de correção"}</button>
    </form>
  </ModalAction>;
}
