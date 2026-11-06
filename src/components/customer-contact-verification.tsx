"use client";

import { useActionState, useState } from "react";
import { finishCustomerContactChange, startCustomerContactChange, type ContactChangeState } from "@/app/actions/customer-contacts";
import type { ContactChangeSummary } from "@/lib/customer/contact-verification";

function ConfirmContactChange({ change, customerId, canConfirm }: { change: ContactChangeState; customerId?: string; canConfirm: boolean }) {
  const [result, action, pending] = useActionState<ContactChangeState, FormData>(finishCustomerContactChange, {});
  if (result.complete) return <p className="form-success capp-toast is-good" role="status">{result.message}</p>;
  return <form action={action} className={customerId ? "decision-form" : "capp-form"}>
    <input type="hidden" name="change_id" value={change.id} />
    {customerId && <input type="hidden" name="customer_id" value={customerId} />}
    <p className={customerId ? "form-microcopy" : "capp-muted"}>{change.expiresAt ? `Códigos válidos até ${new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(change.expiresAt))}. ` : ""}{customerId ? "O cliente confirma pessoalmente pelo link recebido. Não peça que compartilhe o código com o atendimento." : canConfirm ? "Use os códigos diferentes enviados para o contato antigo e o novo." : "A confirmação está em outro aparelho ou no link recebido. Se não reconhece o pedido, cancele esta troca."}</p>
    {!customerId && canConfirm && <>
      <label htmlFor={`old-code-${change.id}`}>Código do contato antigo</label>
      <input id={`old-code-${change.id}`} name="old_code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="off" required disabled={pending} />
      <label htmlFor={`new-code-${change.id}`}>Código do novo contato</label>
      <input id={`new-code-${change.id}`} name="code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="one-time-code" required disabled={pending} />
      <button className="capp-button" type="submit" disabled={pending}>{pending ? "Conferindo…" : "Confirmar contato novo"}</button>
    </>}
    <button className={customerId ? "button-secondary" : "capp-button is-secondary"} type="submit" name="operation" value="cancel" formNoValidate disabled={pending}>{pending ? "Aguarde…" : "Cancelar esta troca"}</button>
    {result.message && <p className="form-error capp-toast is-bad" role="alert">{result.message}</p>}
  </form>;
}

export function CustomerContactVerification({ customerId, active }: { customerId?: string; active?: ContactChangeSummary }) {
  const [state, action, pending] = useActionState<ContactChangeState, FormData>(startCustomerContactChange, {});
  const [channel, setChannel] = useState("phone");
  const change = state.id ? state : active ? { id: active.id, channel: active.channel, expiresAt: active.expires_at, requiresOld: active.requires_old } : null;
  return <>
    <form action={action} className={customerId ? "decision-form" : "capp-form"}>
      {customerId && <input type="hidden" name="customer_id" value={customerId} />}
      <label htmlFor="contact-channel">Contato a trocar</label>
      <select id="contact-channel" name="channel" value={channel} onChange={(event) => setChannel(event.target.value)} disabled={pending}><option value="phone">Telefone / WhatsApp</option><option value="email">E-mail</option></select>
      <label htmlFor="contact-value">{channel === "phone" ? "Novo telefone com DDD" : "Novo e-mail"}</label>
      <input key={channel} id="contact-value" name="value" type={channel === "phone" ? "tel" : "email"} inputMode={channel === "phone" ? "tel" : "email"} maxLength={channel === "phone" ? 18 : 254} required disabled={pending} autoComplete="off" aria-describedby="contact-verification-help" />
      <p id="contact-verification-help" className={customerId ? "form-microcopy" : "capp-muted"}>{customerId
        ? "A conferência de identidade é sua responsabilidade. O cliente confirma a posse pelo link e código enviados ao contato novo. A confirmação troca o contato em todas as lojas, encerra todas as sessões, remove os acessos por biometria e invalida links antigos de carnê e pagamento. As dívidas e contratos aceitos permanecem."
        : "A troca vale em todas as suas lojas. Você confirma a posse do contato antigo e do novo. Os outros aparelhos serão desconectados. Se perdeu o contato antigo, peça recuperação ao atendimento."}</p>
      {customerId && <>
        <label htmlFor="contact-reason">Motivo da recuperação</label>
        <textarea id="contact-reason" name="reason" minLength={10} maxLength={1000} rows={3} required disabled={pending} placeholder="Explique a perda do contato ou a correção solicitada." />
        <label htmlFor="contact-method">Como a identidade foi conferida?</label>
        <select id="contact-method" name="method" required disabled={pending} defaultValue=""><option value="" disabled>Selecione a conferência realizada</option><option value="documento_presencial">Documento original conferido presencialmente</option><option value="video_documento">Titular e documento conferidos por vídeo</option><option value="atendimento_documentado">Conferência em atendimento documentado</option></select>
        <label htmlFor="contact-evidence">Referência da prova ou do atendimento</label>
        <textarea id="contact-evidence" name="evidence" minLength={10} maxLength={500} rows={2} required disabled={pending} placeholder="Protocolo/local da prova e como ela vincula a identidade ao CPF. Não copie o documento nem dados sensíveis aqui." />
        <label className="form-microcopy"><input type="checkbox" name="identity_confirmed" value="yes" required disabled={pending} /> Conferi a identidade do titular deste CPF e registrei uma prova localizável. O número novo, sozinho, não comprova a identidade.</label>
      </>}
      <button className={customerId ? "button-primary" : "capp-button is-secondary"} disabled={pending} type="submit">{pending ? "Preparando confirmação…" : change ? "Solicitar novos códigos" : "Verificar novo contato"}</button>
      <p className={customerId ? "form-microcopy" : "capp-muted"}>Validade de 10 minutos, até cinco tentativas por pedido e três envios por hora. Novo envio cancela os códigos anteriores. Se a entrega ficar sem confirmação, aguarde a validade terminar.</p>
      {state.message && <p className={state.error ? "form-error capp-toast is-bad" : "form-success capp-toast is-good"} role={state.error ? "alert" : "status"}>{state.message}</p>}
    </form>
    {change && <ConfirmContactChange key={change.id} change={change} customerId={customerId} canConfirm={Boolean(state.id) || Boolean(active?.own && active?.requires_old)} />}
  </>;
}
