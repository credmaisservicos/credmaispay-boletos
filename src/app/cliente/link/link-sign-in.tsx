"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, LogIn } from "lucide-react";

const ERRORS: Record<string, string> = {
  used: "Este link já foi usado. Peça um novo na tela de entrada.", expired: "O link expirou (vale 10 minutos). Peça um novo.",
  invalid: "Link inválido. Peça um novo na tela de entrada.",
};

/**
 * Reads the one-time token from the URL fragment (then removes it from the address bar) and signs in on a tap,
 * so a WhatsApp link preview never consumes the link.
 */
export function LinkSignIn() {
  const router = useRouter();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const value = window.location.hash.slice(1);
    window.history.replaceState(null, "", window.location.pathname);
    const timer = window.setTimeout(() => setToken(/^[A-Za-z0-9_-]{43}$/.test(value) ? value : null), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function signIn() {
    if (!token || busy) return;
    setBusy(true); setMessage("");
    let data: { ok?: boolean; error?: string };
    try {
      const response = await fetch("/api/cliente/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, remember }) });
      data = await response.json().catch(() => ({}));
    } catch {
      setBusy(false); setMessage("Sem conexão. Confira a internet e toque de novo."); return;
    }
    if (!data.ok) { setBusy(false); setToken(null); setMessage(ERRORS[data.error ?? ""] ?? ERRORS.invalid); return; }
    router.replace("/cliente/inicio");
    router.refresh();
  }

  if (token === undefined) return <p className="capp-hint"><LoaderCircle size={14} className="spin" /> Abrindo o link…</p>;
  if (!token) return <div className="capp-form">
    <p className="form-error" role="alert">{message || ERRORS.invalid}</p>
    <a className="capp-button" href="/cliente">Ir para a tela de entrada</a>
  </div>;
  return <div className="capp-form">
    <p>Toque em Entrar para abrir o app do cliente. O link funciona uma vez só.</p>
    <label className="capp-hint"><input type="checkbox" style={{ width: "auto", minHeight: 0 }} checked={remember} onChange={(event) => setRemember(event.target.checked)} /> Manter conectado neste aparelho por 30 dias</label>
    <button className="capp-button" type="button" onClick={signIn} disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <LogIn size={16} />} Entrar</button>
    <p className="capp-hint">Não pediu este link? Não toque em Entrar e feche esta página.</p>
    {message && <p className="form-error" role="alert">{message}</p>}
  </div>;
}
