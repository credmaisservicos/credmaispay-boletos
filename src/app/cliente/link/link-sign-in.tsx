"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, LogIn } from "lucide-react";
import { CONTACT_PREFERENCES_ENTRY } from "@/lib/customer/contact-preferences";

const ERRORS: Record<string, string> = {
  used: "Este link já foi usado.", expired: "Este link venceu. Cada link vale por 10 minutos.",
  invalid: "Este link é inválido ou está incompleto.",
};
/** Temporary failures: the link was not consumed, so the token stays in memory and the button stays. */
const RETRY: Record<string, string> = {
  too_many: "Muitas tentativas. Aguarde alguns minutos antes de tentar entrar novamente.",
  unavailable: "O serviço está instável. Tente entrar novamente em instantes.",
};

/**
 * Reads the one-time token from the URL fragment (then removes it from the address bar) and signs in on a tap,
 * so a WhatsApp link preview never consumes the link.
 */
export function LinkSignIn({ returnTo }: { returnTo?: string }) {
  const router = useRouter();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const value = window.location.hash.slice(1);
    const timer = window.setTimeout(() => {
      window.history.replaceState(null, "", window.location.pathname);
      setToken(/^[A-Za-z0-9_-]{43}$/.test(value) ? value : null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function signIn() {
    if (!token || busy) return;
    setBusy(true); setMessage("");
    let data: { ok?: boolean; error?: string };
    let status = 0;
    try {
      const response = await fetch("/api/cliente/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, remember }) });
      status = response.status;
      data = await response.json().catch(() => ({}));
    } catch {
      setBusy(false); setMessage("Sem conexão. Confira a internet e toque de novo."); return;
    }
    if (!data.ok) {
      setBusy(false);
      if ((data.error && ERRORS[data.error]) || status === 401) { setToken(null); setMessage(ERRORS[data.error ?? ""] ?? ERRORS.invalid); return; }
      setMessage(RETRY[data.error ?? ""] ?? RETRY.unavailable);
      return;
    }
    router.replace(returnTo ?? "/cliente/inicio");
    router.refresh();
  }

  if (token === undefined) return <p className="capp-hint" role="status"><LoaderCircle size={14} className="spin" aria-hidden /> Abrindo o link…</p>;
  if (!token) return <div className="capp-form">
    <p className="form-error" role="alert">{message || ERRORS.invalid}</p>
    <p className="capp-hint">Informe seu CPF na tela de entrada para receber outro link ou um código.</p>
    <a className="capp-button" href={returnTo ? CONTACT_PREFERENCES_ENTRY : "/cliente"}>Pedir novo link ou código</a>
  </div>;
  return <div className="capp-form">
    <p>Confirme para entrar no crediário. O link funciona uma vez só. Só escolha manter a sessão se este aparelho for seu.</p>
    <label className="capp-hint capp-check-line"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> Manter conectado neste aparelho por 30 dias</label>
    <button className="capp-button" type="button" onClick={signIn} disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" aria-hidden /> : <LogIn size={16} aria-hidden />} {busy ? "Entrando…" : "Entrar no crediário"}</button>
    <p className="capp-hint">Se você não pediu este link, feche esta página.</p>
    {message && <p className="form-error" role="alert">{message}</p>}
    <a className="table-link action-control" href={returnTo ? CONTACT_PREFERENCES_ENTRY : "/cliente"}>Voltar à tela de entrada</a>
  </div>;
}
