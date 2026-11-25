"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { createSupabaseBrowserClient, supabaseConfigured } from "@/lib/supabase/client";

export function LoginForm({ previewOnly = false }: { previewOnly?: boolean }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setShowPassword(false);
    const client = createSupabaseBrowserClient();
    if (!client) {
      setMessage("O serviço de acesso está indisponível. Tente novamente mais tarde.");
      return;
    }

    setBusy(true);
    try {
      const form = new FormData(event.currentTarget);
      const { error } = await client.auth.signInWithPassword({
        email: String(form.get("email") ?? "").trim().toLowerCase(),
        password: String(form.get("password")),
      });
      if (error) {
        setMessage("E-mail ou senha não conferem. Use o e-mail que recebeu o convite desta loja (cada loja ou filial tem o seu). Se esqueceu a senha, use “Esqueci minha senha”.");
        return;
      }

      // Accounts with two-factor go to the code step before any page loads.
      const { data: level } = await client.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => ({ data: null }));
      router.replace(level?.nextLevel === "aal2" && level.currentLevel !== "aal2" ? "/entrar/verificar" : "/inicio");
      router.refresh();
    } catch {
      setMessage("Não foi possível concluir o acesso. Confira sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={handleSubmit} aria-busy={busy}>
    <div className="form-field">
      <label htmlFor="email">E-mail</label>
      <input id="email" name="email" type="email" autoComplete="username" inputMode="email" spellCheck={false} required placeholder="voce@sualoja.com.br" />
    </div>
    <div className="form-field">
      <label htmlFor="password">Senha</label>
      <div className="auth-password">
        <input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required placeholder="Sua senha" />
        <button type="button" className="action-control" aria-controls="password" onClick={() => setShowPassword(!showPassword)}>{showPassword ? "Ocultar senha" : "Mostrar senha"}</button>
      </div>
    </div>
    <button className="button-primary auth-submit" type="submit" disabled={busy || !supabaseConfigured || previewOnly}>
      <LockKeyhole size={15} aria-hidden /> {busy ? "Entrando…" : "Entrar"} <ArrowRight size={15} aria-hidden />
    </button>
    {previewOnly && <div className="auth-notice">Esta sessão é de demonstração. Use os acessos fictícios abaixo; o login real está desativado.</div>}
    {!supabaseConfigured && !previewOnly && <div className="auth-notice">O Supabase ainda não foi conectado. A prévia interativa abaixo usa apenas dados fictícios e não salva informações.</div>}
    {message && <p className="auth-message" role="alert">{message}</p>}
  </form>;
}
