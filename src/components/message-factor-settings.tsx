"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { removeAccountFactor } from "@/app/actions/account-security";
import { sendMessageCode, type MessageChannel } from "@/lib/auth/mfa-channel";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { maskPhone } from "@/lib/ui/masks";

type Pending = { factorId: string; challengeId: string; channel: MessageChannel };

/** Two-step code by message: a phone factor whose code arrives by WhatsApp or e-mail, chosen at each sign-in. */
export function MessageFactorSettings({ initialFactor, guided = false }: { initialFactor: { id: string; createdAt: string; phone?: string } | null; guided?: boolean }) {
  const router = useRouter();
  const [verified, setVerified] = useState(initialFactor);
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<MessageChannel>("whatsapp");
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    const digits = String(new FormData(event.currentTarget).get("phone") ?? "").replace(/\D/g, "");
    if (digits.length !== 11) { setMessage({ tone: "error", text: "Informe o celular com DDD (11 dígitos)." }); return; }
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    // Leftover unverified phone factors (abandoned setups) are removed so a new one can be created.
    const { data: factors } = await client.auth.mfa.listFactors();
    for (const factor of factors?.all ?? []) {
      if (factor.status !== "verified" && factor.factor_type === "phone") await client.auth.mfa.unenroll({ factorId: factor.id });
    }
    const { data, error } = await client.auth.mfa.enroll({ factorType: "phone", phone: `+55${digits}`, friendlyName: `Mensagem ${new Date().toISOString().slice(0, 10)}` });
    const challengeId = !error && data ? await sendMessageCode(client, data.id, channel) : null;
    setBusy(false);
    if (!data || !challengeId) { setMessage({ tone: "error", text: "Não foi possível enviar o código. Confira o número e tente novamente." }); return; }
    setPending({ factorId: data.id, challengeId, channel });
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
    setPending(null); setOpen(false);
    setVerified({ id: pending.factorId, createdAt: new Date().toISOString() });
    setMessage({ tone: "ok", text: "Código por mensagem ativado. Na entrada, escolha receber por WhatsApp ou e-mail." });
    router.refresh();
  }

  async function remove() {
    if (!verified || !window.confirm("Desativar o código por WhatsApp ou e-mail?")) return;
    const client = createSupabaseBrowserClient();
    if (!client) return;
    setBusy(true);
    const result = await removeAccountFactor(verified.id).catch(() => null);
    setBusy(false);
    if (!result?.ok) { setMessage({ tone: "error", text: result?.message ?? "Não foi possível remover este método agora." }); return; }
    await client.auth.refreshSession();
    setVerified(null);
    setMessage({ tone: "ok", text: "Código por mensagem desativado." });
    router.refresh();
  }

  const channelPicker = <div className="chip-row !px-0" role="group" aria-label="Receber o código por">
    {(["whatsapp", "email"] as const).map((value) => <button key={value} type="button" className="filter-chip" aria-pressed={channel === value} onClick={() => setChannel(value)}>{value === "whatsapp" ? "WhatsApp" : "E-mail"}</button>)}
  </div>;

  const channelField = <div className="form-field"><span className="form-microcopy">Receber o primeiro código por</span>{channelPicker}</div>;
  // Guided setup (store account page): 1 choose WhatsApp or e-mail, 2 receive the code, 3 confirm. Same flow, only the steps are shown.
  const step = pending ? 3 : open ? 1 : 0;
  const steps = ["Escolha WhatsApp ou e-mail e informe o celular", "Receba o código de 6 dígitos", "Digite o código para confirmar"];

  return <section className="detail-card" id="codigo-mensagem">
    <div className="form-panel-heading"><span className="form-step"><MessageCircle size={15} /></span><div><h2>Código por WhatsApp ou e-mail</h2><p>Outra forma de verificação em duas etapas: na entrada, você escolhe receber o código de 6 dígitos no WhatsApp ou no e-mail da conta.</p></div></div>
    {guided && !verified && <ol className="mf-steps" aria-label="Passos para ativar">{steps.map((label, index) => {
      const number = index + 1;
      const state = step > number ? "done" : step === number ? "current" : "todo";
      return <li key={label} className={`is-${state}`} aria-current={state === "current" ? "step" : undefined}><b aria-hidden>{state === "done" ? "✓" : number}</b>{label}<span className="screen-reader-only">{state === "done" ? " (feito)" : state === "current" ? " (passo atual)" : ""}</span></li>;
    })}</ol>}
    {message &&<p className={message.tone === "error" ? "form-error" : "info-banner"} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>}
    {verified ? <div className="decision-form">
        <p className="sale-complete-note !m-0"><MessageCircle size={16} /> Ativo desde {new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(verified.createdAt))}{verified.phone ? ` · celular final ${verified.phone.slice(-4)}` : ""}.</p>
        <button className="button-secondary button-danger" type="button" onClick={remove} disabled={busy}>Desativar</button>
      </div>
      : pending ? <form className="decision-form" onSubmit={confirm}>
        <p className="form-microcopy !m-0">Enviamos um código para o seu {pending.channel === "whatsapp" ? "WhatsApp" : "e-mail"}. Ele vale 5 minutos.</p>
        <div className="form-field"><label htmlFor="message-code">Código de 6 dígitos</label><input id="message-code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus /></div>
        <div className="inline-actions"><button className="button-primary" type="submit" disabled={busy}>{busy ? "Confirmando…" : "Confirmar e ativar"}</button><button className="button-secondary" type="button" onClick={() => setPending(null)} disabled={busy}>Cancelar</button></div>
      </form>
      : open ? <form className="decision-form" onSubmit={start}>
        {guided && channelField}
        <div className="form-field"><label htmlFor="message-phone">Celular com DDD</label><input id="message-phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" required placeholder="(11) 90000-0000" onChange={(event) => { event.currentTarget.value = maskPhone(event.currentTarget.value); }} /></div>
        {!guided && channelField}
        <div className="inline-actions"><button className="button-primary" type="submit" disabled={busy}>{busy ? "Enviando…" : "Enviar código"}</button><button className="button-secondary" type="button" onClick={() => setOpen(false)} disabled={busy}>Cancelar</button></div>
      </form>
      : <div className="decision-form"><p className="status-explainer !m-0">Desativado.</p><button className="button-primary" type="button" onClick={() => setOpen(true)}>Ativar código por mensagem</button></div>}
  </section>;
}
