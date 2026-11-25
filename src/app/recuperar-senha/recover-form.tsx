"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { createSupabaseBrowserClient, supabaseConfigured } from "@/lib/supabase/client";

export function RecoverPasswordForm() {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const feedbackRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (sent || message) feedbackRef.current?.focus();
  }, [sent, message]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const client = createSupabaseBrowserClient();
    if (!client) return setMessage("A recuperação de senha está indisponível. Tente novamente em alguns minutos.");
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim().toLowerCase();
    setBusy(true);
    try {
      // The link returns through /auth/confirm (type recovery) to /definir-senha.
      const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/confirm` });
      if (error?.status === 429) return setMessage("Muitas tentativas. Aguarde alguns minutos e tente novamente.");
      if (error) return setMessage("Não foi possível solicitar a recuperação agora. Tente novamente.");
      // Same answer whether or not the e-mail exists, so accounts cannot be discovered here.
      setSent(true);
    } catch {
      setMessage("Não foi possível solicitar a recuperação agora. Confira sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  if (sent) return <>
    <p className="auth-notice" role="status" ref={feedbackRef} tabIndex={-1}>Se o e-mail informado tiver acesso, você receberá um link para definir uma nova senha. Confira a caixa de spam. Se a mensagem demorar, aguarde alguns minutos e confira o endereço antes de solicitar outro link.</p>
    <button type="button" className="button-secondary mt-3 w-full" onClick={() => setSent(false)}>Solicitar outro link</button>
  </>;

  return <form onSubmit={submit} aria-busy={busy}>
    <div className="form-field"><label htmlFor="email">E-mail de acesso</label><input id="email" name="email" type="email" autoComplete="username" inputMode="email" spellCheck={false} required placeholder="voce@sualoja.com.br" /></div>
    <button className="button-primary auth-submit" type="submit" disabled={busy || !supabaseConfigured}><Mail size={15} aria-hidden /> {busy ? "Enviando…" : message ? "Tentar novamente" : "Enviar link de recuperação"}</button>
    {message && <p className="auth-message" role="alert" ref={feedbackRef} tabIndex={-1}>{message}</p>}
  </form>;
}
