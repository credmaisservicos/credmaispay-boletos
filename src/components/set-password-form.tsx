"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, LockKeyhole } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function SetPasswordForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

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
      router.replace("/inicio");
      router.refresh();
    } catch {
      setMessage("Não foi possível conectar para salvar a senha. Confira sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} aria-busy={busy}>
    <div className="form-field"><label htmlFor="password">Nova senha</label><input id="password" name="password" type="password" autoComplete="new-password" minLength={12} required /></div>
    <div className="form-field"><label htmlFor="confirmation">Confirme a senha</label><input id="confirmation" name="confirmation" type="password" autoComplete="new-password" minLength={12} required /></div>
    <button className="button-primary auth-submit" type="submit" disabled={busy}><LockKeyhole size={15} /> {busy ? "Salvando…" : "Definir senha"}<Check size={15} /></button>
    {message && <p className="auth-message" role="alert">{message}</p>}
  </form>;
}
