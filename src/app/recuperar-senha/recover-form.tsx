"use client";

import { useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { createSupabaseBrowserClient, supabaseConfigured } from "@/lib/supabase/client";

export function RecoverPasswordForm() {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const client = createSupabaseBrowserClient();
    if (!client) return setMessage("O acesso ainda não está configurado.");
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim().toLowerCase();
    setBusy(true);
    // The link returns through /auth/confirm (type recovery) to /definir-senha.
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/confirm` });
    setBusy(false);
    if (error?.status === 429) return setMessage("Muitas tentativas. Aguarde alguns minutos e tente novamente.");
    // Same answer whether or not the e-mail exists, so accounts cannot be discovered here.
    setSent(true);
  }

  if (sent) return <div className="auth-notice" role="status">Se este e-mail tiver acesso, você receberá um link para definir uma nova senha. Confira também a caixa de spam.</div>;

  return <form onSubmit={submit}>
    <div className="form-field"><label htmlFor="email">E-mail de acesso</label><input id="email" name="email" type="email" autoComplete="username" inputMode="email" required placeholder="voce@sualoja.com.br" /></div>
    <button className="button-primary auth-submit" type="submit" disabled={busy || !supabaseConfigured}><Mail size={15} /> {busy ? "Enviando…" : "Enviar link de recuperação"}</button>
    {message && <p className="auth-message" role="alert">{message}</p>}
  </form>;
}
