"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { removeAccountFactor } from "@/app/actions/account-security";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Enrollment = { factorId: string; qrCode: string; secret: string };

/** Two-factor (TOTP app) setup in "Minha conta": enroll with a QR code, confirm with a code, or remove. */
export function TwoFactorSettings({ initialFactor }: { initialFactor: { id: string; createdAt: string } | null }) {
  const router = useRouter();
  const [verified, setVerified] = useState(initialFactor);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  async function load() {
    const client = createSupabaseBrowserClient();
    if (!client) return;
    const { data } = await client.auth.mfa.listFactors();
    const factor = data?.totp?.find((item) => item.status === "verified");
    setVerified(factor ? { id: factor.id, createdAt: factor.created_at } : null);
  }

  async function start() {
    setMessage(null);
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    // Leftover unverified factors (abandoned setups) are removed so a new one can be created.
    const { data: factors } = await client.auth.mfa.listFactors();
    for (const factor of factors?.all ?? []) {
      if (factor.status !== "verified") await client.auth.mfa.unenroll({ factorId: factor.id });
    }
    const { data, error } = await client.auth.mfa.enroll({ factorType: "totp", friendlyName: `App autenticador ${new Date().toISOString().slice(0, 10)}` });
    setBusy(false);
    if (error || !data) { setMessage({ tone: "error", text: "Não foi possível iniciar a configuração. Tente novamente." }); return; }
    setEnrollment({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enrollment) return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    const { error } = await client.auth.mfa.challengeAndVerify({ factorId: enrollment.factorId, code });
    setBusy(false);
    if (error) { setMessage({ tone: "error", text: "Código inválido ou expirado. Confira o horário do celular e tente o código atual." }); return; }
    setEnrollment(null);
    setMessage({ tone: "ok", text: "Verificação em duas etapas ativada. Nos próximos acessos o código do aplicativo será pedido." });
    await load();
    router.refresh();
  }

  async function remove() {
    if (!verified || !window.confirm("Remover a verificação pelo aplicativo autenticador?")) return;
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    const result = await removeAccountFactor(verified.id).catch(() => null);
    setBusy(false);
    if (!result?.ok) { setMessage({ tone: "error", text: result?.message ?? "Não foi possível remover este método agora." }); return; }
    await client.auth.refreshSession();
    setMessage({ tone: "ok", text: "Verificação pelo aplicativo autenticador removida." });
    await load();
    router.refresh();
  }

  return <section className="detail-card" id="app-autenticador">
    <div className="form-panel-heading"><span className="form-step"><ShieldCheck size={15} /></span><div><h2>Verificação em duas etapas</h2><p>Além da senha, pede um código de 6 dígitos de um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy).</p></div></div>
    {message && <p className={message.tone === "error" ? "form-error" : "info-banner"} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}
    {verified ? <div className="decision-form">
        <p className="sale-complete-note !m-0"><ShieldCheck size={16} /> Ativa desde {new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(verified.createdAt))}.</p>
        <button className="button-secondary button-danger" type="button" onClick={remove} disabled={busy}>Desativar</button>
      </div>
      : enrollment ? <form className="decision-form" onSubmit={confirm}>
        <p className="form-microcopy !m-0">1. No aplicativo autenticador, leia o QR code (ou digite a chave). 2. Informe o código de 6 dígitos que aparecer.</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- QR code is an inline SVG data URI from the auth server */}
        <img src={enrollment.qrCode} alt="QR code para o aplicativo autenticador" width={180} height={180} className="rounded-lg border border-line bg-white p-2" />
        <p className="text-[11px] text-muted">Chave: <code className="select-all break-all">{enrollment.secret}</code></p>
        <div className="form-field"><label htmlFor="mfa-code">Código de 6 dígitos</label><input id="mfa-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required /></div>
        <div className="inline-actions"><button className="button-primary" type="submit" disabled={busy}>{busy ? "Confirmando…" : "Confirmar e ativar"}</button><button className="button-secondary" type="button" onClick={() => setEnrollment(null)} disabled={busy}>Cancelar</button></div>
      </form>
      : <div className="decision-form"><p className="status-explainer !m-0">Desativada. Recomendado para todos, obrigatório na prática para quem aprova crédito e faz baixas.</p><button className="button-primary" type="button" onClick={start} disabled={busy}>{busy ? "Preparando…" : "Ativar verificação em 2 etapas"}</button></div>}
  </section>;
}
