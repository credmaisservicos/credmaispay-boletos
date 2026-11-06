"use client";

import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { returnStoreSignupForCorrection } from "@/app/actions/admin-management";

export function SignupCorrectionForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(returnStoreSignupForCorrection, {});
  const router = useRouter();
  return <details className="boleto-details"><summary className="disclosure-button">Devolver para correção</summary>
    <form action={action} className="boleto-form">
      <input type="hidden" name="id" value={id} />
      <label>O que a loja precisa corrigir<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
      <p className="form-microcopy">Gera um link de sete dias. Envie o link e o motivo à loja; o novo envio fica vinculado ao original. Gerar novamente cancela o link anterior.</p>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      {state.link && <p className="info-banner" role="status">Cadastro devolvido. Copie o link para a loja: <a className="table-link break-all" href={state.link}>{state.link}</a></p>}
      {state.link && <button className="button-secondary" type="button" onClick={() => router.refresh()}>Já copiei o link: atualizar fila</button>}
      <button type="submit" className="button-secondary" disabled={pending}>{pending ? "Gerando…" : "Gerar link de correção"}</button>
    </form>
  </details>;
}
