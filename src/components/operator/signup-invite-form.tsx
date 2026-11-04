"use client";

import { useActionState } from "react";
import { Link2, MessageCircle } from "lucide-react";
import { createStoreSignupInvite, type InviteState } from "@/app/actions/store-signup";
import { CopyButton } from "@/components/copy-button";

/** Generates a single-use signup link; the link is shown only here, right after it is created. */
export function SignupInviteForm() {
  const [state, action, pending] = useActionState<InviteState, FormData>(createStoreSignupInvite, {});
  const message = state.link ? `Olá! Segue o link para cadastrar sua loja no crediário CredMaisPay: ${state.link}` : "";
  return <div className="grid gap-3">
    <form action={action} className="decision-form">
      <div className="rates-grid">
        <div className="form-field"><label htmlFor="invite-label">Para quem (opcional)</label><input id="invite-label" name="label" maxLength={120} placeholder="Ex.: Loja do Centro, João" /></div>
        <div className="form-field"><label htmlFor="invite-days">Validade</label>
          <select id="invite-days" name="days" defaultValue="7"><option value="1">1 dia</option><option value="3">3 dias</option><option value="7">7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option></select></div>
      </div>
      <div><button className="button-primary" type="submit" disabled={pending}><Link2 size={14} /> {pending ? "Gerando…" : "Gerar link de cadastro"}</button></div>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
    </form>
    {state.link && <div className="info-banner" role="status">
      <p><strong>Link gerado{state.label ? ` para ${state.label}` : ""}.</strong> Ele aparece só agora e vale para um cadastro.</p>
      <p className="break-all"><code>{state.link}</code></p>
      <div className="inline-actions mt-2">
        <CopyButton value={state.link} label="Copiar link" fallback />
        <a className="button-secondary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Enviar pelo WhatsApp</a>
      </div>
    </div>}
  </div>;
}
