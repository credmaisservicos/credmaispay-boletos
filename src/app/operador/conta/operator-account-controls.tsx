"use client";

import { useActionState, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellOff, Check, LockKeyhole, MessageCircle } from "lucide-react";
import { requestAccessEmailChange } from "@/app/actions/admin-management";
import { beginAccountFactor, changeAccountPassword, removeAccountFactor } from "@/app/actions/account-security";
import { removePushSubscription, savePushSubscription } from "@/app/actions/push";
import { sendMessageCode } from "@/lib/auth/mfa-channel";
import { clearBrowserUnitSelection } from "@/lib/store/active-unit.mjs";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { maskPhone } from "@/lib/ui/masks";

type PhoneFactor = { id: string; createdAt: string; phone?: string } | null;
type PendingFactor = { factorId: string; challengeId: string };

export function AdminMessageFactorSettings({ initialFactor }: { initialFactor: PhoneFactor }) {
  const router = useRouter();
  const [verified, setVerified] = useState(initialFactor);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<PendingFactor | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const digits = String(new FormData(event.currentTarget).get("phone") ?? "").replace(/\D/g, "");
    if (digits.length !== 11) { setMessage({ tone: "error", text: "Informe o celular com DDD (11 dígitos)." }); return; }
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    try {
      const result = await beginAccountFactor(digits);
      const challengeId = result ? await sendMessageCode(client, result.factorId) : null;
      if (result && challengeId) setPending({ factorId: result.factorId, challengeId });
      else setMessage({ tone: "error", text: "Não foi possível enviar o código. Confira o número e tente novamente." });
    } finally { setBusy(false); }
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending) return;
    const code = String(new FormData(event.currentTarget).get("code") ?? "").replace(/\D/g, "");
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    const { error } = await client.auth.mfa.verify({ factorId: pending.factorId, challengeId: pending.challengeId, code });
    setBusy(false);
    if (error) { setMessage({ tone: "error", text: "Código inválido ou expirado. Peça um novo código." }); return; }
    setPending(null); setOpen(false); setVerified({ id: pending.factorId, createdAt: new Date().toISOString() });
    setMessage({ tone: "success", text: "Verificação ativada. O código de entrada chegará pelo WhatsApp." }); router.refresh();
  }

  async function remove() {
    if (!verified || !window.confirm("Desativar o código por WhatsApp?")) return;
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    const result = await removeAccountFactor(verified.id).catch(() => null);
    setBusy(false);
    if (!result?.ok) { setMessage({ tone: "error", text: result?.message ?? "Não foi possível remover este método agora." }); return; }
    await client.auth.refreshSession(); setVerified(null); setMessage({ tone: "success", text: "Código por WhatsApp desativado." }); router.refresh();
  }

  return <section className="a2-account-card" id="conta-mensagem"><header><div><h2>Verificação em duas etapas</h2><p>Além da senha, o acesso pode exigir um código enviado ao seu WhatsApp.</p></div><MessageCircle size={19} aria-hidden="true" /></header>
    {message && <p className={`a2-account-message is-${message.tone}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}
    {verified ? <div className="a2-account-control"><p><strong>Ativa</strong> desde {new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(verified.createdAt))}{verified.phone ? ` · celular final ${verified.phone.slice(-4)}` : ""}.</p><button className="a2-button is-secondary" type="button" onClick={remove} disabled={busy}>{busy ? "Atualizando…" : "Desativar"}</button></div>
      : pending ? <form className="a2-account-form" onSubmit={confirm}><p>Enviamos um código de 6 dígitos para o WhatsApp. Ele vale 5 minutos.</p><label className="a2-field" htmlFor="operator-message-code">Código de confirmação<input id="operator-message-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus /></label><div><button className="a2-button is-primary" type="submit" disabled={busy}>{busy ? "Confirmando…" : "Confirmar e ativar"}</button> <button className="a2-button is-secondary" type="button" onClick={() => setPending(null)} disabled={busy}>Cancelar</button></div></form>
      : open ? <form className="a2-account-form" onSubmit={start}><label className="a2-field" htmlFor="operator-message-phone">Celular com WhatsApp e DDD<input id="operator-message-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="(11) 90000-0000" onChange={(event) => { event.currentTarget.value = maskPhone(event.currentTarget.value); }} /></label><div><button className="a2-button is-primary" type="submit" disabled={busy}>{busy ? "Enviando…" : "Enviar código"}</button> <button className="a2-button is-secondary" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancelar</button></div></form>
      : <div className="a2-account-control"><p>Desativada neste acesso.</p><button className="a2-button is-primary" type="button" onClick={() => setOpen(true)}>Ativar código por WhatsApp</button></div>}
  </section>;
}

type PushState = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "busy" | "error";
const pushWorker = { url: "/painel-sw.js", scope: "/" };
const keyBytes = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

export function AdminPushToggle({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<PushState>("loading");
  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let next: Promise<PushState>;
    if (ios && !standalone) next = Promise.resolve("ios-install");
    else if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) next = Promise.resolve("unsupported");
    else if (Notification.permission === "denied") next = Promise.resolve("denied");
    else next = navigator.serviceWorker.getRegistration(pushWorker.scope).then(async (registration) => (await registration?.pushManager.getSubscription()) ? "on" as const : "off" as const).catch(() => "off" as const);
    let alive = true;
    next.then((value) => { if (alive) setState(value); });
    return () => { alive = false; };
  }, []);
  async function enable() {
    setState("busy");
    try {
      if (await Notification.requestPermission() !== "granted") { setState(Notification.permission === "denied" ? "denied" : "off"); return; }
      await navigator.serviceWorker.register(pushWorker.url, { scope: pushWorker.scope });
      const registration = await navigator.serviceWorker.ready;
      const subscription = (await registration.pushManager.getSubscription()) ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      setState(await savePushSubscription("operator", subscription.toJSON()) ? "on" : "error");
    } catch { setState("error"); }
  }
  async function disable() {
    setState("busy");
    try { const subscription = await (await navigator.serviceWorker.getRegistration(pushWorker.scope))?.pushManager.getSubscription(); if (subscription) { await removePushSubscription("operator", subscription.endpoint); await subscription.unsubscribe(); } setState("off"); }
    catch { setState("error"); }
  }
  if (state === "loading") return null;
  const hint: Record<PushState, string> = { "ios-install": "No iPhone, os avisos funcionam no app instalado à tela inicial.", unsupported: "Este navegador não recebe avisos. Use Chrome, Edge ou o app instalado.", denied: "Libere as notificações nas configurações do navegador e tente de novo.", error: "Não foi possível atualizar os avisos. Tente novamente.", on: "Ativados neste aparelho.", off: "Desativados neste aparelho.", busy: "Atualizando…", loading: "" };
  const available = ["on", "off", "busy", "error"].includes(state);
  const enabled = state === "on";
  return <div className="a2-account-control"><p role="status"><span>{hint[state]}</span></p>{available && <button className="a2-button is-secondary" type="button" disabled={state === "busy"} aria-pressed={enabled} onClick={enabled ? disable : enable}>{enabled ? <><BellOff size={15} /> Desativar</> : <><Bell size={15} /> Ativar avisos</>}</button>}</div>;
}

export function AdminAccessEmailForm() {
  const [state, action, pending] = useActionState(requestAccessEmailChange, { message: "", ok: false });
  const [open, setOpen] = useState(false);
  return <div className="a2-account-disclosure"><div className="a2-account-action"><div><strong>E-mail de acesso</strong><span>A troca exige confirmação no novo endereço.</span></div><button className="a2-button is-secondary" type="button" aria-expanded={open} disabled={pending} onClick={() => setOpen((value) => !value)}>{open ? "Fechar" : "Alterar e-mail"}</button></div>{open && <form action={action} className="a2-account-form"><label className="a2-field">Novo e-mail de acesso<input name="email" type="email" required maxLength={254} autoComplete="email" /></label><p>A alteração exige confirmação enviada pelo Supabase ao novo endereço. Talvez também seja necessário confirmar no e-mail atual.</p>{state.message && <p className={`a2-account-message is-${state.ok ? "success" : "error"}`} role="status">{state.message}</p>}<div className="a2-account-form-actions"><button className="a2-button is-secondary" type="submit" disabled={pending}>{pending ? "Solicitando…" : "Solicitar troca de e-mail"}</button></div></form>}</div>;
}

export function AdminSetPasswordForm({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [codeRequired, setCodeRequired] = useState(false);
  const [message, setMessage] = useState("");
  const hintId = useId();
  const messageRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (message) messageRef.current?.focus(); }, [message]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setMessage("");
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password.length < 12) { setMessage("Use uma senha com pelo menos 12 caracteres."); return; }
    if (password !== String(form.get("confirmation") ?? "")) { setMessage("As senhas não conferem."); return; }
    setBusy(true);
    try {
      const result = await changeAccountPassword(password, codeRequired ? String(form.get("code") ?? "") : undefined);
      if (!result.ok) { if (result.needsCode) setCodeRequired(true); setMessage(result.message ?? "Não foi possível salvar a senha."); return; }
      setDone(true); clearBrowserUnitSelection();
      // A full navigation lets the server read the renewed cookie before choosing the operator panel.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- avoid reusing the pre-password render.
      window.location.assign("/inicio");
    } catch { setMessage("Não foi possível conectar para salvar a senha. Confira a conexão e tente novamente."); }
    finally { setBusy(false); }
  }
  function toggleForm() {
    if (open) { setCodeRequired(false); setMessage(""); }
    setOpen((value) => !value);
  }
  return <div className="a2-account-disclosure"><div className="a2-account-action"><div><strong>Senha</strong><span>Use esta ação para atualizar a senha de acesso.</span></div><button className="a2-button is-secondary" type="button" aria-expanded={open} disabled={busy} onClick={toggleForm}>{open ? "Fechar" : "Trocar senha"}</button></div>{open && <form className="a2-account-form" onSubmit={submit} aria-busy={busy}><label className="a2-field">E-mail de acesso<input name="username" type="email" autoComplete="username" value={email} readOnly aria-describedby={`${hintId}-email`} /></label><small id={`${hintId}-email`}>Este é o login usado para entrar no painel.</small><label className="a2-field">Nova senha<input name="password" type="password" autoComplete="new-password" minLength={12} aria-describedby={hintId} required /></label><small id={hintId}>Use pelo menos 12 caracteres.</small><label className="a2-field">Confirme a senha<input name="confirmation" type="password" autoComplete="new-password" minLength={12} required /></label>{codeRequired && <label className="a2-field">Código de confirmação<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required /><button className="a2-button is-secondary" type="button" disabled={busy} onClick={() => { setCodeRequired(false); setMessage("Selecione Trocar senha para receber outro código."); }}>Solicitar outro código</button></label>}<div className="a2-account-form-actions"><button className="a2-button is-primary" type="submit" disabled={busy || done}><LockKeyhole size={15} />{done ? "Abrindo painel…" : busy ? "Salvando…" : "Trocar senha"}<Check size={15} /></button></div>{message && <p className="a2-account-message is-error" role="alert" ref={messageRef} tabIndex={-1}>{message}</p>}</form>}</div>;
}
