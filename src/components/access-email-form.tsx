"use client";

import { useActionState } from "react";
import { requestAccessEmailChange } from "@/app/actions/admin-management";

export function AccessEmailForm() {
  const [state, action, pending] = useActionState(requestAccessEmailChange, { message: "", ok: false });
  return <form action={action} className="decision-form mt-3">
    <label>Novo e-mail de acesso<input name="email" type="email" required maxLength={254} autoComplete="email" /></label>
    <p className="form-microcopy">A alteração exige confirmação enviada pelo Supabase ao novo endereço. Você pode também precisar confirmar no endereço atual.</p>
    {state.message && <p className={state.ok ? "info-banner" : "form-error"} role="status">{state.message}</p>}
    <button type="submit" className="button-secondary" disabled={pending}>{pending ? "Solicitando…" : "Solicitar troca de e-mail"}</button>
  </form>;
}
