"use client";

import { useActionState, useState } from "react";
import { finishCustomerContactChange, startCustomerContactChange, type ContactChangeState } from "@/app/actions/customer-contacts";
import type { ContactChangeSummary } from "@/lib/customer/contact-verification";
import { AdminAlert } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

function ContactChangeConfirmation({ change, customerId }: { change: ContactChangeState; customerId: string }) {
  const [result, action, pending] = useActionState<ContactChangeState, FormData>(finishCustomerContactChange, {});
  if (result.complete) return <AdminAlert tone="success">{result.message}</AdminAlert>;
  return <form action={action} className="a2-contact-confirm">
    <input type="hidden" name="change_id" value={change.id} /><input type="hidden" name="customer_id" value={customerId} />
    <p>{change.expiresAt ? `Os códigos expiram às ${new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(change.expiresAt))}. ` : ""}O cliente confirma pelo link recebido. Não peça que compartilhe códigos com o atendimento.</p>
    <p>O operador não deve receber nem digitar os códigos do cliente. O titular confirma a posse pelo link enviado.</p>
    <button className="a2-button" type="submit" name="operation" value="cancel" formNoValidate disabled={pending}>Cancelar esta troca</button>
    {result.message && <AdminAlert tone="danger">{result.message}</AdminAlert>}
  </form>;
}

export function OperatorCustomerContactControls({ customerId, active }: { customerId: string; active?: ContactChangeSummary }) {
  const [state, action, pending] = useActionState<ContactChangeState, FormData>(startCustomerContactChange, {});
  const [channel, setChannel] = useState("phone");
  const change = state.id ? state : active ? { id: active.id, channel: active.channel, expiresAt: active.expires_at, requiresOld: active.requires_old } : null;
  return <div className="a2-contact-controls">
    <form action={action} className="a2-contact-start">
      <input type="hidden" name="customer_id" value={customerId} />
      <label>Contato que será trocado<select name="channel" value={channel} onChange={(event) => setChannel(event.target.value)} disabled={pending}><option value="phone">Telefone / WhatsApp</option><option value="email">E-mail</option></select></label>
      <label>{channel === "phone" ? "Novo telefone com DDD" : "Novo e-mail"}<input key={channel} name="value" type={channel === "phone" ? "tel" : "email"} inputMode={channel === "phone" ? "tel" : "email"} maxLength={channel === "phone" ? 18 : 254} required disabled={pending} autoComplete="off" /></label>
      <p>A recuperação confirma posse do contato novo e atualiza o acesso em todas as lojas. Ela encerra sessões e invalida acessos biométricos e links antigos de pagamento. Dívidas e contratos permanecem.</p>
      <label>Motivo da recuperação<textarea name="reason" minLength={10} maxLength={1000} rows={3} required disabled={pending} placeholder="Explique a perda ou correção solicitada." /></label>
      <label>Como a identidade foi conferida?<select name="method" required disabled={pending} defaultValue=""><option value="" disabled>Selecione a conferência</option><option value="documento_presencial">Documento original conferido presencialmente</option><option value="video_documento">Titular e documento conferidos por vídeo</option><option value="atendimento_documentado">Conferência em atendimento documentado</option></select></label>
      <label>Referência da prova ou atendimento<textarea name="evidence" minLength={10} maxLength={500} rows={2} required disabled={pending} placeholder="Protocolo ou local da prova e como ela vincula a identidade ao CPF. Não copie o documento." /></label>
      <label className="a2-contact-check"><input type="checkbox" name="identity_confirmed" value="yes" required disabled={pending} />Conferi a identidade deste CPF e registrei uma prova localizável. O número novo, sozinho, não comprova a identidade.</label>
      <AdminSubmit pendingLabel="Preparando confirmação…">{change ? "Solicitar novos códigos" : "Iniciar recuperação"}</AdminSubmit>
      <small>Validade de 10 minutos, até cinco tentativas e três envios por hora. Novo envio cancela os códigos anteriores.</small>
      {state.message && <AdminAlert tone={state.error ? "danger" : "success"}>{state.message}</AdminAlert>}
    </form>
    {change && <ContactChangeConfirmation key={change.id} change={change} customerId={customerId} />}
  </div>;
}

export function OperatorCustomerContactHistory({ history }: { history: ContactChangeSummary[] }) {
  if (!history.length) return null;
  const method: Record<string, string> = { documento_presencial: "Documento presencial", video_documento: "Vídeo e documento", atendimento_documentado: "Atendimento documentado" };
  return <details className="a2-contact-history"><summary>Histórico de alterações · {history.length}</summary><ol>{history.map((change) => {
    const status = change.status === "verified" ? "Confirmado" : change.status === "cancelled" ? "Cancelado" : change.expired ? "Expirado" : change.delivery !== "accepted" ? "Envio sem confirmação" : "Aguardando confirmação";
    return <li key={change.id}><strong>{change.channel === "phone" ? "Telefone" : "E-mail"} · {change.target}</strong><small>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(change.created_at))} · {change.requires_old ? "Solicitada pelo cliente" : "Recuperação pelo administrador"}</small><span>{status}</span>
      {change.reason && <p>Motivo: {change.reason}<br />Conferência: {method[change.verification_method ?? ""] ?? "—"}<br />Prova: {change.evidence_reference}<br />Administrador: {change.actor_id}</p>}
    </li>;
  })}</ol></details>;
}
