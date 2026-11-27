"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { sendMessageCode } from "@/lib/auth/mfa-channel";
import { payoutNoticeLoginStepHref } from "@/lib/auth/payout-notice-target";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type Method = "app" | "whatsapp" | "email";
const METHOD_LABELS: Record<Method, string> = { app: "Aplicativo autenticador", whatsapp: "WhatsApp", email: "E-mail" };

/** Second step of the login: a code from the authenticator app, or sent by WhatsApp or e-mail, upgrades the session to aal2. */
export function VerifyForm({ totpId, phoneId, emailHint, phoneHint, returnTo, unitNoticeId }: {
  totpId: string | null; phoneId: string | null; emailHint?: string | null; phoneHint?: string | null; returnTo?: string | null; unitNoticeId?: string | null;
}) {
  const router = useRouter();
  const methods = [...(totpId ? ["app" as const] : []), ...(phoneId ? ["whatsapp" as const] : []), ...(phoneId && emailHint ? ["email" as const] : [])];
  const [method, setMethod] = useState<Method>(methods[0] ?? "app");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [pending, setPending] = useState<"sending" | "verifying" | null>(null);
  const [message, setMessage] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const busy = pending !== null;
  const destination = method === "whatsapp" ? phoneHint : method === "email" ? emailHint : null;

  useEffect(() => {
    if (challengeId) codeRef.current?.focus();
  }, [challengeId]);

  useEffect(() => {
    if (message) messageRef.current?.focus();
  }, [message]);

  function choose(next: Method) { if (busy) return; setMethod(next); setChallengeId(null); setMessage(""); }

  async function send() {
    const client = createSupabaseBrowserClient();
    if (!client || !phoneId || method === "app") return;
    setPending("sending");
    setMessage("");
    const id = await sendMessageCode(client, phoneId, method).catch(() => null);
    setPending(null);
    if (!id) { setMessage("Não foi possível enviar o código. Aguarde um minuto antes de tentar novamente ou troque de método, se disponível."); return; }
    setChallengeId(id);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const client = createSupabaseBrowserClient();
    if (!client) return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    setPending("verifying");
    const { error } = await (method === "app"
      ? client.auth.mfa.challengeAndVerify({ factorId: totpId!, code })
      : client.auth.mfa.verify({ factorId: phoneId!, challengeId: challengeId!, code })).catch(() => ({ error: new Error("network") }));
    setPending(null);
    if (error) { setMessage(method === "app" ? "Código inválido ou expirado. Use o código atual do aplicativo." : "Código inválido ou expirado. Peça um novo código."); return; }
    if (returnTo) { window.location.assign(returnTo); return; }
    router.replace(payoutNoticeLoginStepHref("/inicio", unitNoticeId));
    router.refresh();
  }

  async function cancel() {
    const client = createSupabaseBrowserClient();
    await client?.auth.signOut();
    router.replace("/entrar");
    router.refresh();
  }

  const askCode = method === "app" || challengeId !== null;
  return <form onSubmit={handleSubmit} aria-busy={busy}>
    {methods.length > 1 && <div className="chip-row !px-0 mb-3" role="group" aria-label="Método de verificação">
      {methods.map((value) => <button key={value} type="button" className="filter-chip" aria-pressed={method === value} disabled={busy} onClick={() => choose(value)}>{METHOD_LABELS[value]}</button>)}
    </div>}
    {methods.length === 1 && <p className="mt-3 text-sm font-semibold">{METHOD_LABELS[method]}</p>}
    <p id="verification-destination" className="form-microcopy mt-2">{method === "app" ? "Use o código atual do aplicativo autenticador." : destination ? `Destino cadastrado: ${destination}` : "O código vai para o contato cadastrado."}</p>
    <p role="status" className="form-microcopy mt-2">
      {pending === "sending" ? "Enviando código…" : challengeId && !message ? `Código enviado ${method === "whatsapp" ? "pelo WhatsApp" : "por e-mail"}. Confira o contato cadastrado.` : ""}
    </p>
    {askCode ? <>
      <div className="form-field">
        <label htmlFor="code">Código de 6 dígitos</label>
        <input key={challengeId ?? method} ref={codeRef} id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} aria-describedby="verification-destination" required placeholder="000000" onPaste={(event) => {
          const code = event.clipboardData.getData("text").trim().replace(/[\s-]/g, "");
          if (/^\d{6}$/.test(code)) {
            event.preventDefault();
            event.currentTarget.value = code;
          }
        }} />
      </div>
      <button className="button-primary auth-submit" type="submit" disabled={busy}><ShieldCheck size={15} /> {pending === "verifying" ? "Verificando…" : returnTo ? "Confirmar e continuar" : "Verificar e entrar"} <ArrowRight size={15} /></button>
      {method !== "app" && <button className="button-secondary mt-3 w-full" type="button" onClick={send} disabled={busy}>{pending === "sending" ? "Reenviando…" : "Enviar novo código"}</button>}
    </> : <button className="button-primary auth-submit" type="button" onClick={send} disabled={busy}>{pending === "sending" ? "Enviando…" : "Enviar código"} <ArrowRight size={15} /></button>}
    {message && <p className="auth-message" role="alert" ref={messageRef} tabIndex={-1}>{message}</p>}
    <button className="button-secondary mt-3 w-full" type="button" onClick={cancel} disabled={busy}>Entrar com outra conta</button>
    <p className="form-microcopy mt-3">Sem acesso aos contatos cadastrados? Procure a equipe CredMaisPay para que ela confirme sua identidade e redefina o 2FA.</p>
  </form>;
}
