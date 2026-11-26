"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, LockKeyhole } from "lucide-react";
import { clearBrowserUnitSelection } from "@/lib/store/active-unit.mjs";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * `email` is the account being activated. It is shown read-only and sent as the form's username so the browser saves
 * the new password under THIS e-mail: a person who also runs another store in the same browser would otherwise get the
 * other account's e-mail autofilled at login and a "wrong e-mail or password" error.
 */
export function SetPasswordForm({ email }: { email: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [message, setMessage] = useState("");
  const hintId = useId();
  const messageRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    const confirmation = String(form.get("confirmation") ?? "");
    if (password.length < 12) return setMessage("Use uma senha com pelo menos 12 caracteres.");
    if (password !== confirmation) return setMessage("As senhas não conferem.");
    const client = createSupabaseBrowserClient();
    if (!client) return setMessage("O acesso ainda não está configurado.");
    setBusy(true);
    try {
      const { error } = await client.auth.updateUser({ password });
      if (error) return setMessage("Não foi possível salvar a senha. Tente novamente ou peça um novo convite.");
      setDone(true);
      clearBrowserUnitSelection();
      // Full navigation: the server reads the new session cookie and /inicio sends the person straight to their panel.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a client transition could reuse the pre-password render.
      window.location.assign("/inicio");
    } catch {
      setMessage("Não foi possível conectar para salvar a senha. Confira sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} aria-busy={busy}>
    <div className="form-field">
      <label htmlFor="account-email">E-mail de acesso</label>
      <input id="account-email" name="username" type="email" autoComplete="username" value={email} readOnly aria-describedby={`${hintId}-email`} />
      <p className="form-microcopy" id={`${hintId}-email`}>Use este e-mail para entrar no painel. Ele é o login desta loja.</p>
    </div>
    <div className="form-field">
      <label htmlFor="password">Nova senha</label>
      <p className="form-microcopy" id={hintId}>Use pelo menos 12 caracteres.</p>
      <input id="password" name="password" type="password" autoComplete="new-password" minLength={12} aria-describedby={hintId} required />
    </div>
    <div className="form-field"><label htmlFor="confirmation">Confirme a senha</label><input id="confirmation" name="confirmation" type="password" autoComplete="new-password" minLength={12} required /></div>
    <button className="button-primary auth-submit" type="submit" disabled={busy || done}><LockKeyhole size={15} /> {done ? "Abrindo seu painel…" : busy ? "Salvando…" : "Definir senha"}<Check size={15} /></button>
    {message && <p className="auth-message" role="alert" ref={messageRef} tabIndex={-1}>{message}</p>}
  </form>;
}
