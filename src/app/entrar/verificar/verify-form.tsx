"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/** Second step of the login: the TOTP code upgrades the session to aal2. */
export function VerifyForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const client = createSupabaseBrowserClient();
    if (!client) return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    setBusy(true);
    const { data } = await client.auth.mfa.listFactors();
    const factor = data?.totp?.find((item) => item.status === "verified");
    if (!factor) { router.replace("/inicio"); return; }
    const { error } = await client.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    setBusy(false);
    if (error) { setMessage("Código inválido ou expirado. Use o código atual do aplicativo."); return; }
    router.replace("/inicio");
    router.refresh();
  }

  async function cancel() {
    const client = createSupabaseBrowserClient();
    await client?.auth.signOut();
    router.replace("/entrar");
    router.refresh();
  }

  return <form onSubmit={handleSubmit}>
    <div className="form-field">
      <label htmlFor="code">Código do aplicativo autenticador</label>
      <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus placeholder="000000" />
    </div>
    <button className="button-primary auth-submit" type="submit" disabled={busy}><ShieldCheck size={15} /> {busy ? "Verificando…" : "Verificar e entrar"} <ArrowRight size={15} /></button>
    {message && <p className="auth-message" role="alert">{message}</p>}
    <button className="button-secondary mt-3 w-full" type="button" onClick={cancel}>Entrar com outra conta</button>
    <p className="form-microcopy mt-3">Perdeu o acesso ao aplicativo? Peça à CredMaisPay para redefinir a verificação da sua conta.</p>
  </form>;
}
