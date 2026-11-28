"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, Mail, MessageCircle, ShieldCheck } from "lucide-react";
import { sendMessageCode } from "@/lib/auth/mfa-channel";
import { payoutNoticeLoginStepHref } from "@/lib/auth/payout-notice-target";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const METHODS = {
  app: { label: "Aplicativo autenticador", Icon: ShieldCheck },
  whatsapp: { label: "WhatsApp", Icon: MessageCircle },
  email: { label: "E-mail", Icon: Mail },
};
type Method = keyof typeof METHODS;
type Pending = "sending" | "verifying" | "leaving";
type Feedback = { text: string; field?: boolean; delivery?: boolean };

const ACCESS_UNAVAILABLE = "O serviço de acesso está indisponível. Tente novamente em instantes.";

function verificationFeedback(error: { code?: string; status?: number }, method: Method): Feedback {
  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return { text: "Muitas tentativas em pouco tempo. Aguarde um momento antes de tentar novamente." };
  }
  if (error.code === "session_expired" || error.code === "session_not_found") {
    return { text: "Sua sessão expirou. Volte ao login para iniciar um novo acesso." };
  }
  if (error.code === "mfa_challenge_expired" || error.code === "otp_expired") {
    return { field: true, text: method === "app"
      ? "O código expirou. Use o novo código que aparece no aplicativo."
      : "O código expirou. Selecione Reenviar código para receber um novo." };
  }
  // Older Auth responses can omit the code received by the browser.
  if (!error.code && error.status === 400) {
    return { field: true, text: "O código não confere ou expirou. Confira os dígitos do código mais recente." };
  }
  if (error.code === "mfa_verification_failed" || error.code === "mfa_verification_rejected" || error.status === 422) {
    return { field: true, text: method === "app"
      ? "O código não confere. Confira os 6 dígitos no aplicativo autenticador."
      : "O código não confere. Confira os 6 dígitos da mensagem mais recente." };
  }
  return { text: ACCESS_UNAVAILABLE };
}

export function VerifyForm({ totpId, phoneId, emailHint, returnTo, unitNoticeId }: {
  totpId: string | null; phoneId: string | null; emailHint?: string | null; returnTo?: string | null; unitNoticeId?: string | null;
}) {
  const router = useRouter();
  const methods: Method[] = [];
  if (totpId) methods.push("app");
  if (phoneId) methods.push("whatsapp");
  if (phoneId && emailHint) methods.push("email");

  const [method, setMethod] = useState<Method>(methods[0] ?? "app");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const inFlight = useRef(false);
  const codeRef = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLParagraphElement>(null);
  const selectedMethodRef = useRef<HTMLButtonElement>(null);
  const returnToPicker = useRef(false);
  const busy = pending !== null;
  const askCode = method === "app" || challengeId !== null;
  const chooseMethod = methods.length > 1 && challengeId === null;
  const destinations = { app: "Código que aparece no aplicativo", whatsapp: "Celular cadastrado para verificação", email: emailHint ?? "E-mail da conta" };
  const channel = method === "email" ? "por e-mail" : "pelo WhatsApp";

  useEffect(() => {
    if (challengeId) codeRef.current?.focus();
  }, [challengeId]);

  useEffect(() => {
    if (chooseMethod && returnToPicker.current) {
      returnToPicker.current = false;
      selectedMethodRef.current?.focus();
    }
  }, [chooseMethod]);

  useEffect(() => {
    if (feedback?.field) {
      codeRef.current?.focus();
      codeRef.current?.select();
    } else if (feedback) feedbackRef.current?.focus();
  }, [feedback]);

  function choose(next: Method) {
    if (inFlight.current || next === method) return;
    setMethod(next);
    setChallengeId(null);
    setFeedback(null);
  }

  function changeMethod() {
    if (inFlight.current) return;
    returnToPicker.current = true;
    setChallengeId(null);
    setFeedback(null);
  }

  function start(next: Pending) {
    inFlight.current = true;
    setPending(next);
    setFeedback(null);
  }

  function finish() {
    inFlight.current = false;
    setPending(null);
  }

  async function send() {
    if (inFlight.current || !phoneId || method === "app") return;
    const client = createSupabaseBrowserClient();
    if (!client) { setFeedback({ text: ACCESS_UNAVAILABLE }); return; }
    start("sending");
    try {
      const id = await sendMessageCode(client, phoneId, method);
      if (!id) throw new Error("send_failed");
      setChallengeId(id);
    } catch {
      setFeedback({ delivery: true, text: challengeId
        ? "Não foi possível reenviar o código " + channel + ". Se o código anterior ainda estiver válido, você pode usá-lo."
        : "Não foi possível enviar o código " + channel + ". Aguarde um minuto para tentar novamente ou use outro método disponível." });
    } finally {
      finish();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !askCode) return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim().replace(/[\s-]/g, "");
    if (!/^\d{6}$/.test(code)) {
      setFeedback({ field: true, text: "Digite os 6 dígitos do código para continuar." });
      return;
    }
    const client = createSupabaseBrowserClient();
    if (!client) { setFeedback({ text: ACCESS_UNAVAILABLE }); return; }
    if (method === "app" ? !totpId : !phoneId || !challengeId) return;

    start("verifying");
    try {
      const { error } = await (method === "app"
        ? client.auth.mfa.challengeAndVerify({ factorId: totpId!, code })
        : client.auth.mfa.verify({ factorId: phoneId!, challengeId: challengeId!, code }));
      if (error) { setFeedback(verificationFeedback(error, method)); finish(); return; }
    } catch {
      setFeedback({ text: "Não foi possível verificar o código. Confira a conexão e tente novamente." });
      finish();
      return;
    }
    if (returnTo) { window.location.assign(returnTo); return; }
    router.replace(payoutNoticeLoginStepHref("/inicio", unitNoticeId));
    router.refresh();
  }

  async function cancel() {
    if (inFlight.current) return;
    const client = createSupabaseBrowserClient();
    if (!client) { setFeedback({ text: ACCESS_UNAVAILABLE }); return; }
    start("leaving");
    try {
      const { error } = await client.auth.signOut();
      if (error) throw error;
    } catch {
      setFeedback({ text: "Não foi possível sair desta conta. Confira a conexão e tente novamente." });
      finish();
      return;
    }
    router.replace("/entrar");
    router.refresh();
  }

  return <form className="verify-form" onSubmit={handleSubmit} aria-busy={busy} noValidate>
    {chooseMethod && <fieldset className="verify-methods">
      <legend>Método de verificação</legend>
      {methods.map((value) => {
        const { Icon, label } = METHODS[value];
        const selected = method === value;
        return <button key={value} ref={selected ? selectedMethodRef : undefined} type="button" className="verify-method" aria-pressed={selected} disabled={busy} onClick={() => choose(value)}>
          <span className="verify-method-icon"><Icon size={18} aria-hidden /></span>
          <span className="verify-method-copy"><strong>{label}</strong><small>{destinations[value]}</small></span>
          <span className="verify-method-mark" aria-hidden />
        </button>;
      })}
    </fieldset>}

    <div className="verify-challenge">
      <p id="verification-destination" className="verify-instruction" role="status">
        {pending === "sending" ? "Enviando " + channel + "…"
          : method === "app" ? "Abra o aplicativo autenticador e use o código atual."
          : challengeId && feedback?.delivery ? "Use o código mais recente que recebeu " + channel + "."
          : challengeId ? <><CheckCircle2 size={16} aria-hidden /> <span>Código enviado {channel}{method === "email" && emailHint && <> para <strong>{emailHint}</strong></>}.</span></>
          : "Enviaremos o código " + channel + " para " + (method === "email" ? emailHint ?? "o e-mail da conta" : "o celular cadastrado") + "."}
      </p>

      {askCode && <>
        <div className="form-field verify-field">
          <label htmlFor="code">Código de 6 dígitos</label>
          <input key={challengeId ?? method} ref={codeRef} id="code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required
            placeholder="000000" readOnly={busy} aria-invalid={feedback?.field || undefined} aria-describedby={feedback?.field ? "verification-destination verify-feedback" : "verification-destination"}
            onChange={(event) => {
              const input = event.currentTarget;
              input.value = input.value.replace(/\D/g, "");
              if (feedback?.field) setFeedback(null);
            }}
            onPaste={(event) => {
              const code = event.clipboardData.getData("text").trim().replace(/[\s-]/g, "");
              if (!/^\d{6}$/.test(code) || busy) return;
              event.preventDefault();
              event.currentTarget.value = code;
              if (feedback?.field) setFeedback(null);
            }} />
        </div>
      </>}
      {feedback && <p id="verify-feedback" className="verify-feedback" role="alert" tabIndex={-1} ref={feedbackRef}>{feedback.text}</p>}

      {askCode
        ? <button className="button-primary auth-submit" type="submit" disabled={busy}>{pending === "verifying" ? "Verificando…" : returnTo ? "Confirmar e continuar" : "Verificar e entrar"} <ArrowRight size={16} aria-hidden /></button>
        : <button className="button-primary auth-submit" type="button" onClick={send} disabled={busy}>{pending === "sending" ? "Enviando…" : "Enviar código " + channel} <ArrowRight size={16} aria-hidden /></button>}

      {challengeId && <div className="verify-secondary">
        <p>{method === "email" ? "Confira também a caixa de spam." : "Abra a conversa com a CredMaisPay."} Use o código da mensagem mais recente.</p>
        <div className="verify-actions">
          <button className="verify-link" type="button" onClick={send} disabled={busy}>{pending === "sending" ? "Reenviando…" : "Reenviar código"}</button>
          {methods.length > 1 && <button className="verify-link" type="button" onClick={changeMethod} disabled={busy}>Trocar método</button>}
        </div>
      </div>}
    </div>

    <div className="verify-footer">
      <button className="verify-link" type="button" onClick={cancel} disabled={busy}>{pending === "leaving" ? "Saindo…" : "Entrar com outra conta"}</button>
      <details>
        <summary>Preciso de ajuda</summary>
        <p>Sem acesso ao aplicativo ou aos contatos cadastrados? Procure a equipe CredMaisPay para que ela confirme sua identidade e redefina o 2FA.</p>
      </details>
    </div>
  </form>;
}
