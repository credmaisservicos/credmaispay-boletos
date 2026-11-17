"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { sendMessageCode } from "@/lib/auth/mfa-channel";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Method = "app" | "whatsapp" | "email";
/** Second step of the login: a code from the authenticator app, or sent by WhatsApp or e-mail, upgrades the session to aal2. */
export function VerifyForm({ totpId, phoneId, emailHint, phoneHint }: { totpId: string | null; phoneId: string | null; emailHint?: string | null; phoneHint?: string | null }) {
  const router = useRouter();
  const methods = [...(totpId ? ["app" as const] : []), ...(phoneId ? ["whatsapp" as const] : []), ...(phoneId && emailHint ? ["email" as const] : [])];
  const labels: Record<Method, string> = { app: "App autenticador", whatsapp: phoneHint ? `WhatsApp · ${phoneHint}` : "WhatsApp", email: emailHint ? `E-mail · ${emailHint}` : "E-mail" };
  const [method, setMethod] = useState<Method>(methods[0] ?? "app");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function choose(next: Method) { if (busy) return; setMethod(next); setChallengeId(null); setMessage(""); }

  async function send() {
    const client = createSupabaseBrowserClient();
    if (!client || !phoneId || method === "app") return;
    setBusy(true); setMessage("");
    const id = await sendMessageCode(client, phoneId, method).catch(() => null);
    setBusy(false);
    if (!id) { setMessage(`Não foi possível enviar pelo ${labels[method]}. Aguarde 1 minuto ou escolha outra opção.`); return; }
    setChallengeId(id);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const client = createSupabaseBrowserClient();
    if (!client) return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    setBusy(true);
    const { error } = await (method === "app"
      ? client.auth.mfa.challengeAndVerify({ factorId: totpId!, code })
      : client.auth.mfa.verify({ factorId: phoneId!, challengeId: challengeId!, code })).catch(() => ({ error: new Error("network") }));
    setBusy(false);
    if (error) { setMessage(method === "app" ? "Código inválido ou expirado. Use o código atual do aplicativo." : "Código inválido ou expirado. Peça um novo código."); return; }
    router.replace("/inicio");
    router.refresh();
  }

  async function cancel() {
    const client = createSupabaseBrowserClient();
    await client?.auth.signOut();
    router.replace("/entrar");
    router.refresh();
  }

  const askCode = method === "app" || challengeId;
  return <form onSubmit={handleSubmit} aria-busy={busy}>
    {methods.length > 1 && <div className="chip-row !px-0 mb-3" role="group" aria-label="Como receber o código">
      {methods.map((value) => <button key={value} type="button" className="filter-chip" aria-pressed={method === value} disabled={busy} onClick={() => choose(value)}>{labels[value]}</button>)}
    </div>}
    {askCode ? <>
      <div className="form-field">
        <label htmlFor="code">{method === "app" ? "Código do aplicativo autenticador" : `Código enviado pelo ${labels[method]}`}</label>
        <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="000000" />
      </div>
      <button className="button-primary auth-submit" type="submit" disabled={busy}><ShieldCheck size={15} /> {busy ? "Verificando…" : "Verificar e entrar"} <ArrowRight size={15} /></button>
      {method !== "app" && <button className="button-secondary mt-3 w-full" type="button" onClick={send} disabled={busy}>Enviar novo código</button>}
    </> : <button className="button-primary auth-submit" type="button" onClick={send} disabled={busy}>{busy ? "Enviando…" : `Enviar código pelo ${labels[method]}`} <ArrowRight size={15} /></button>}
    {message && <p className="auth-message" role="alert">{message}</p>}
    <button className="button-secondary mt-3 w-full" type="button" onClick={cancel}>Entrar com outra conta</button>
    <p className="form-microcopy mt-3">Sem acesso às opções cadastradas? A recuperação exige que a equipe CredMaisPay confirme sua identidade e redefina o 2FA. Essa proteção não pode ser removida por esta tela.</p>
  </form>;
}
