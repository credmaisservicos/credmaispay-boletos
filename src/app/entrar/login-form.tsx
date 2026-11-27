"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { payoutNoticeLoginStepHref, payoutNoticeUnit } from "@/lib/auth/payout-notice-target";
import { clearBrowserUnitSelection } from "@/lib/store/active-unit.mjs";
import { createSupabaseBrowserClient, supabaseConfigured } from "@/lib/supabase/client";

export function LoginForm({ previewOnly = false, notice, noticeIsError = false, unitNoticeId }: {
  previewOnly?: boolean; notice?: string; noticeIsError?: boolean; unitNoticeId?: string | null;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(notice ?? "");
  const [isError, setIsError] = useState(noticeIsError);
  const messageRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (message && isError) messageRef.current?.focus();
  }, [message, isError]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setIsError(true);
    setShowPassword(false);
    const client = createSupabaseBrowserClient();
    if (!client) {
      setMessage("O serviço de acesso está indisponível. Atualize a página e tente novamente.");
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
        setMessage("E-mail ou senha não conferem. Use o e-mail que recebeu o convite desta loja. Se esqueceu a senha, use “Esqueci minha senha”.");
        return;
      }

      // Accounts with two-factor go to the code step before any page loads.
      const { data: level } = await client.auth.mfa.getAuthenticatorAssuranceLevel().catch(() => ({ data: null }));
      clearBrowserUnitSelection();
      // A new document starts without the previous tab's unit headers.
      const needsVerification = level?.nextLevel === "aal2" && level.currentLevel !== "aal2";
      // If the client check failed, the verification page can recover the notice and check the user's factors.
      const verifyNoticeOnServer = !level && payoutNoticeUnit(unitNoticeId) !== null;
      const destination = needsVerification || verifyNoticeOnServer ? "/entrar/verificar" : "/inicio";
      window.location.assign(payoutNoticeLoginStepHref(destination, unitNoticeId));
    } catch {
      setMessage("Não foi possível concluir o acesso. Confira sua conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={handleSubmit} aria-busy={busy}>
    {message && <p className={isError ? "auth-message" : "auth-notice"} role={isError ? "alert" : "status"} ref={messageRef} tabIndex={isError ? -1 : undefined}>{message}</p>}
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
    {previewOnly && <p className="auth-notice">Esta sessão usa dados de demonstração. Para acessar o painel, use o link de demonstração.</p>}
    {!supabaseConfigured && !previewOnly && !message && <p className="auth-notice" role="status">O serviço de acesso está indisponível. Tente novamente em instantes.</p>}
  </form>;
}
