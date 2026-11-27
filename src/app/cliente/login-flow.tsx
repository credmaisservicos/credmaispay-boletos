"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, Link2, LoaderCircle } from "lucide-react";
import { maskCpf } from "@/lib/ui/masks";
import { LAST_CODE_KEY } from "@/components/copy-button";
import { TurnstileChallenge } from "@/components/turnstile-challenge";
import { CONTACT_PREFERENCES_PATH } from "@/lib/customer/contact-preferences";

const ERRORS: Record<string, string> = {
  invalid_cpf: "CPF inválido. Confira os números.", too_many: "Limite de solicitações atingido. Aguarde uma hora antes de tentar novamente.",
  wrong_code: "Código incorreto. Confira os seis números na mensagem mais recente.", expired: "O código venceu. Peça um novo abaixo.", locked: "Limite de tentativas atingido. Peça um novo código abaixo.",
  locked_daily: "O acesso por código foi bloqueado por 24 horas. Você pode usar o link de acesso ou a biometria já cadastrada.",
  unavailable: "Não foi possível validar o código agora. O serviço está temporariamente indisponível; tente novamente em instantes.",
  delivery_unavailable: "O envio está indisponível agora. Tente mais tarde, use a biometria já ativada ou procure a loja onde comprou.",
  challenge_required: "Conclua a verificação de segurança para receber o código ou link.",
  challenge_unavailable: "A verificação de segurança está temporariamente indisponível. Tente novamente em instantes.",
};

/** CPF remembered on this device by choice (only the digits, needed to ask for the code; shown masked). */
const CPF_KEY = "cmp-cpf";
const hiddenCpf = (cpf: string) => `***.***.${cpf.slice(6, 9)}-${cpf.slice(9, 11)}`;

/** CPF → code sent by WhatsApp/e-mail (or a one-time WhatsApp link, or biometrics) → session. No password to remember. */
export function LoginFlow({ returnTo, turnstileSiteKey }: { returnTo?: string | null; turnstileSiteKey?: string }) {
  const router = useRouter();
  const openPreferences = returnTo === CONTACT_PREFERENCES_PATH;
  const confirmContract = Boolean(returnTo && !openPreferences);
  const [cpf, setCpf] = useState("");
  const [remember, setRemember] = useState(false);
  // CPF saved on this device: the field stays hidden and only the masked end is shown.
  const [saved, setSaved] = useState<string | null>(null);
  const [code, setCode] = useState("");
  // "Keep me signed in on this device for 30 days"; otherwise the session lasts 12 hours.
  const [stay, setStay] = useState(false);
  const codeForm = useRef<HTMLFormElement>(null);
  const cpfInputRef = useRef<HTMLInputElement>(null);
  const savedCpfRef = useRef<HTMLButtonElement>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);
  const linkStatusRef = useRef<HTMLParagraphElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // Signed out (or session gone): drop the last copied payment code kept for the offline page.
    try { window.localStorage.removeItem(LAST_CODE_KEY); } catch { /* storage blocked */ }
    let value: string | null = null;
    try { value = window.localStorage.getItem(CPF_KEY); } catch { /* storage blocked */ }
    if (!value || !/^\d{11}$/.test(value)) return;
    const timer = window.setTimeout(() => { setSaved(value); setCpf(maskCpf(value)); setRemember(true); }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const forget = () => {
    try { window.localStorage.removeItem(CPF_KEY); } catch { /* storage blocked */ }
    setSaved(null); setCpf(""); setRemember(false);
  };
  const [step, setStep] = useState<"cpf" | "code" | "link">("cpf");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [codeNeedsResend, setCodeNeedsResend] = useState(false);
  const [resent, setResent] = useState(false);
  const [challenge, setChallenge] = useState("");
  const [challengeAttempt, setChallengeAttempt] = useState(0);
  // Seconds until a new code can be asked for on the code screen (no going back to the CPF).
  const [wait, setWait] = useState(0);
  const previousStep = useRef(step);
  const previousSaved = useRef(saved);
  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    if (step === "code") codeInputRef.current?.focus({ preventScroll: true });
    else if (step === "link") linkStatusRef.current?.focus({ preventScroll: true });
    else (cpfInputRef.current ?? savedCpfRef.current)?.focus({ preventScroll: true });
  }, [step]);
  useEffect(() => {
    if (previousSaved.current && !saved) cpfInputRef.current?.focus({ preventScroll: true });
    previousSaved.current = saved;
  }, [saved]);
  useEffect(() => { if (message) messageRef.current?.focus({ preventScroll: true }); }, [message]);
  useEffect(() => { if (wait <= 0) return; const timer = window.setTimeout(() => setWait((value) => value - 1), 1000); return () => window.clearTimeout(timer); }, [wait]);

  async function requestCode(event?: FormEvent, via: "code" | "link" = "code") {
    event?.preventDefault();
    if (busy || (step === via && wait > 0)) return;
    if (via === "link" && !/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(cpf)) { setMessage(ERRORS.invalid_cpf); return; }
    if (turnstileSiteKey && !challenge) { setMessage(ERRORS.challenge_required); return; }
    setBusy(true); setMessage("");
    let data: { ok?: boolean; error?: string };
    try {
      const response = await fetch(via === "link" ? "/api/cliente/link" : "/api/cliente/codigo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cpf, challenge, ...(via === "link" && openPreferences ? { preferencias: true } : {}) }) });
      data = await response.json().catch(() => ({}));
    } catch {
      setBusy(false); setMessage("Sem conexão. Confira a internet e toque de novo."); return;
    } finally {
      if (turnstileSiteKey) { setChallenge(""); setChallengeAttempt(attempt => attempt + 1); }
    }
    setBusy(false);
    if (!data.ok) { setMessage(ERRORS[data.error ?? ""] ?? (via === "link" ? "Não foi possível enviar o link agora." : "Não foi possível enviar o código agora.")); return; }
    try { if (remember) window.localStorage.setItem(CPF_KEY, cpf.replace(/\D/g, "")); else window.localStorage.removeItem(CPF_KEY); } catch { /* storage blocked */ }
    setCode("");
    setCodeNeedsResend(false);
    setResent(step === via);
    setStep(via);
    setWait(60);
  }

  async function passkey() {
    if (typeof globalThis.PublicKeyCredential !== "function") { setMessage("Este aparelho não aceita entrar com biometria. Use o código."); return; }
    setBusy(true); setMessage("");
    try {
      const [{ startAuthentication }, options] = await Promise.all([
        import("@simplewebauthn/browser"),
        fetch("/api/cliente/biometria", { cache: "no-store" }).then((response) => response.json()),
      ]);
      if (options.error) throw new Error(options.error);
      const response = await startAuthentication({ optionsJSON: options });
      const data = await (await fetch("/api/cliente/biometria", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ response, remember: stay }) })).json() as { ok?: boolean };
      if (!data.ok) throw new Error("invalid");
      router.replace(returnTo ?? "/cliente/inicio");
      router.refresh();
    } catch (error) {
      setBusy(false);
      setMessage(error instanceof Error && error.name === "NotAllowedError" ? "Biometria cancelada." : "Não foi possível entrar com biometria. Use o código e ative de novo em Segurança.");
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || codeNeedsResend || !/^\d{6}$/.test(code)) return;
    setBusy(true); setMessage("");
    let data: { ok?: boolean; error?: string };
    try {
      const response = await fetch("/api/cliente/entrar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cpf, code, remember: stay }) });
      data = await response.json().catch(() => ({}));
    } catch {
      setBusy(false); setMessage("Sem conexão. Confira a internet e toque de novo."); return;
    }
    if (!data.ok) {
      setBusy(false);
      setCodeNeedsResend(data.error === "expired" || data.error === "locked");
      setMessage(data.error === "too_many" ? "Muitas tentativas. Aguarde alguns minutos antes de validar o código novamente."
        : ERRORS[data.error ?? ""] ?? "Não foi possível entrar. Tente novamente.");
      return;
    }
    router.replace(returnTo ?? "/cliente/inicio");
    router.refresh();
  }

  const error = message && <p className="form-error" role="alert" ref={messageRef} tabIndex={-1}>{message}</p>;
  const challengeWidget = turnstileSiteKey && <TurnstileChallenge key={challengeAttempt} siteKey={turnstileSiteKey} action="customer_login" onToken={setChallenge} />;
  const recovery = <p className="capp-hint">Se você perdeu o contato cadastrado, <a className="table-link action-control" href="/lojas">localize a loja onde comprou</a> e peça ajuda para recuperar o acesso. A loja vai confirmar sua identidade.</p>;
  const back = <button type="button" className="table-link" onClick={() => { setStep("cpf"); setCode(""); setMessage(""); }} disabled={busy}>Voltar ao CPF</button>;
  const resendLabel = step === "link" ? "Reenviar link" : "Reenviar código";
  const resend = <button type="button" className={codeNeedsResend ? "capp-button" : "capp-button is-secondary"}
    onClick={() => requestCode(undefined, step === "link" ? "link" : "code")} disabled={busy || wait > 0}>
    {wait > 0 ? `${resendLabel} em ${wait} s` : resendLabel}
  </button>;

  if (step === "link") return <div className="capp-form">
    <h2 className="capp-login-step">Abra o link no WhatsApp</h2>
    <p className="capp-toast" role="status" ref={linkStatusRef} tabIndex={-1}>{resent ? "Reenvio solicitado." : "Envio solicitado."} Se houver WhatsApp cadastrado para esse CPF, tentaremos enviar o link por lá. Ele vale por 10 minutos e só pode ser usado uma vez.</p>
    {error}
    {challengeWidget}
    {resend}
    <button type="button" className="capp-button is-secondary" onClick={() => requestCode()} disabled={busy}>Receber código de acesso</button>
    {back}
    {recovery}
  </div>;

  return step === "cpf"
    ? <form onSubmit={requestCode} className="capp-form">
      <p className="capp-hint">Use o WhatsApp ou e-mail que você informou na compra.</p>
      {saved
        ? <p className="capp-toast" role="status">Entrar com o CPF {hiddenCpf(saved)} · <button ref={savedCpfRef} type="button" className="table-link" onClick={forget}>Usar outro CPF</button></p>
        : <>
          <label htmlFor="cliente-cpf">Seu CPF</label>
          <input ref={cpfInputRef} id="cliente-cpf" inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" value={cpf} onChange={(event) => setCpf(maskCpf(event.target.value))} required minLength={14} maxLength={14} />
        </>}
      <fieldset className="capp-personal-device">
        <legend>Somente se este aparelho for seu</legend>
        {!saved && <label className="capp-hint capp-check-line"><input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} /> Lembrar meu CPF neste aparelho</label>}
        <label className="capp-hint capp-check-line"><input type="checkbox" checked={stay} onChange={(event) => setStay(event.target.checked)} /> Manter conectado neste aparelho por 30 dias</label>
      </fieldset>
      {challengeWidget}
      <button className="capp-button" type="submit" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : null} Receber código de acesso</button>
      {!confirmContract && <>
        <button className="capp-button is-secondary" type="button" onClick={() => requestCode(undefined, "link")} disabled={busy}><Link2 size={16} aria-hidden /> Receber link no WhatsApp</button>
        <button className="capp-button is-secondary" type="button" onClick={passkey} disabled={busy}><Fingerprint size={16} /> Entrar com biometria</button>
      </>}
      {error}
      {recovery}
    </form>
    : <form ref={codeForm} onSubmit={verify} className="capp-form">
      <h2 className="capp-login-step">{codeNeedsResend ? "Peça um novo código" : "Digite o código de acesso"}</h2>
      {!codeNeedsResend && <p className="capp-toast" role="status">{resent ? "Reenvio solicitado." : "Envio solicitado."} Se houver contato cadastrado para esse CPF, tentaremos enviar o código. Confira o WhatsApp, o e-mail e a pasta de spam.</p>}
      {!codeNeedsResend && <><label htmlFor="cliente-codigo">Código de 6 números</label>
      <input ref={codeInputRef} id="cliente-codigo" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" placeholder="000000" className="capp-code" required
        value={code} onChange={(event) => {
          // Accepts typing and pasting ("123 456", "123-456"); six digits submit on their own.
          const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
          setCode(digits);
          if (digits.length === 6 && !busy) window.setTimeout(() => codeForm.current?.requestSubmit(), 0);
        }} />
      <button className="capp-button" type="submit" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : null} {busy ? "Aguarde…" : confirmContract ? "Confirmar e voltar ao contrato" : openPreferences ? "Entrar e abrir preferências" : "Entrar no crediário"}</button></>}
      {error}
      {challengeWidget}
      {resend}
      {back}
      {recovery}
    </form>;
}
