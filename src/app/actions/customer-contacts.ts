"use server";

import { randomInt, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { customerRpc, customerToken, newSessionToken, requireCustomerOverview, sha256 } from "@/lib/customer/session";
import { contactCodeHash, type CustomerContactInfo } from "@/lib/customer/contact-verification";
import { usableCustomerEmail } from "@/lib/customer/email";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isPreviewMode } from "@/lib/preview/client";
import { sendCustomerMessage } from "@/lib/messages/welcome";

export type ContactChangeState = {
  message?: string; error?: boolean; id?: string; channel?: "phone" | "email"; requiresOld?: boolean; expiresAt?: string; complete?: boolean;
};
type Started = { status: string; id: string; channel: "phone" | "email"; new_value: string; old_contacts: { phone: string; email: string | null }[]; expires_at: string; requires_old: boolean };
const field = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const unavailable = { error: true, message: "Não foi possível concluir agora. Atualize a página e confira a solicitação antes de tentar novamente." };
const RESULTS: Record<string, string> = {
  denied: "A autorização expirou ou pertence a outro acesso. Atualize a página e tente novamente.",
  invalid: "Informe o novo telefone com DDD ou um e-mail válido.",
  cooldown: "Aguarde pelo menos um minuto entre solicitações.",
  unresolved: "Um envio anterior ainda pode chegar. Confira o código ou aguarde os 10 minutos de validade antes de solicitar outro.",
  too_many: "O limite é de três envios por hora para este CPF. Aguarde e tente novamente.",
  unchanged: "Este já é o contato atual. Escolha o contato que deseja alterar.",
  recovery_required: "O contato antigo não está disponível. Peça recuperação de acesso ao atendimento.",
  expired: "O código expirou. Solicite novos códigos.",
  locked: "O limite de cinco tentativas foi atingido. Aguarde a validade terminar e solicite novos códigos.",
  wrong_code: "Um dos códigos não confere. Confira os códigos do contato antigo e do novo.",
  closed: "Esta solicitação já foi encerrada. Atualize a página para conferir o histórico.",
};

async function adminAccess(customerId: string) {
  const context = await requireRole(["operator"]);
  if (!operatorCan(context.membership.operator_role, "admin") || await isPreviewMode()) return null;
  const { data, error } = await context.client.rpc("operator_customer_contact_info", { p_customer_id: customerId });
  return !error && data ? context : null;
}

/** All actions reauthorize before constructing a service client; the SQL repeats session/author checks. */
async function access(data: FormData) {
  const customerId = field(data, "customer_id");
  if (customerId) {
    if (!z.uuid().safeParse(customerId).success) return null;
    const context = await adminAccess(customerId);
    return context ? { token: null, actor: context.user.id, customerId, context } : null;
  }
  const token = await customerToken();
  if (!token) return null;
  const info = await customerRpc<CustomerContactInfo>("customer_contact_info", { p_token: token });
  return info ? { token, actor: null, customerId: null, context: null } : null;
}

function refreshContacts(customerId: string | null) {
  revalidatePath("/cliente/seguranca");
  revalidatePath("/loja/clientes");
  revalidatePath("/operador/clientes");
  if (customerId) revalidatePath(`/operador/clientes/${customerId}/contatos`);
}

export async function startCustomerContactChange(_previous: ContactChangeState, data: FormData): Promise<ContactChangeState> {
  const authorized = await access(data);
  if (!authorized) return { error: true, message: RESULTS.denied };
  const channel = z.enum(["phone", "email"]).safeParse(field(data, "channel"));
  if (!channel.success) return { error: true, message: RESULTS.invalid };
  const value = channel.data === "phone" ? field(data, "value").replace(/\D/g, "") : field(data, "value").toLowerCase();
  if (!(channel.data === "phone" ? /^\d{10,11}$/.test(value) : usableCustomerEmail(value) && z.email().max(254).safeParse(value).success)) return { error: true, message: RESULTS.invalid };
  const base = (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");
  if (authorized.actor && !base) return { error: true, message: "O endereço público do app precisa estar configurado para enviar a confirmação ao cliente." };
  let id: string = randomUUID();
  if (authorized.context) {
    const reason = field(data, "reason"), evidence = field(data, "evidence"), method = field(data, "method");
    if (reason.length < 10 || reason.length > 1000 || evidence.length < 10 || evidence.length > 500 ||
      !["documento_presencial", "video_documento", "atendimento_documentado"].includes(method) || data.get("identity_confirmed") !== "yes") {
      return { error: true, message: "Registre motivo, método e referência da prova. Confirme que conferiu a identidade do titular do CPF." };
    }
    const permit = await authorized.context.client.rpc("authorize_customer_contact_recovery", { p_customer_id: authorized.customerId, p_reason: reason, p_method: method, p_evidence: evidence });
    if (permit.error || typeof permit.data !== "string") return unavailable;
    id = permit.data;
  }
  const recoveryToken = authorized.actor ? newSessionToken() : null;
  const recoveryLink = recoveryToken ? `${base}/cliente/confirmar-contato#id=${id}&token=${recoveryToken}` : null;
  const admin = createSupabaseAdminClient();
  if (!admin) return unavailable;
  const code = String(randomInt(100000, 1000000)), oldCode = String(randomInt(100000, 1000000));
  let started: Started;
  try {
    const result = await admin.rpc("start_customer_contact_change", {
      p_id: id, p_token: authorized.token, p_actor: authorized.actor, p_channel: channel.data, p_value: value,
      p_code_hash: contactCodeHash(id, "new", code), p_old_code_hash: authorized.actor ? null : contactCodeHash(id, "old", oldCode),
      p_recovery_token_hash: recoveryToken ? sha256(recoveryToken) : null,
    });
    if (result.error || !result.data) return unavailable;
    started = result.data as Started;
  } catch { return unavailable; }
  if (started.status !== "ok") return { error: true, message: RESULTS[started.status] ?? unavailable.message };
  const sendCode = (target: { phone?: string; email?: string }, otp: string, purpose: string) => sendCustomerMessage({
    ...target, whatsappText: `CredCompras: código ${otp} para confirmar ${purpose}. Válido por 10 minutos. Não compartilhe com atendentes. Se não pediu a troca, ignore e fale com o atendimento.${recoveryLink ? `\nConfirme pessoalmente: ${recoveryLink}` : ""}`,
    emailSubject: "Confirme a troca do seu contato CredCompras", emailText: `Seu código para confirmar ${purpose} é ${otp}. Válido por 10 minutos. Não compartilhe com atendentes. Se não pediu a troca, ignore e fale com o atendimento.${recoveryLink ? `\nConfirme pessoalmente: ${recoveryLink}` : ""}`,
    emailCode: otp, emailTitle: "Confirme seu contato", idempotencyKey: `contact-${id}-${purpose === "o novo contato" ? "new" : "old"}-${sha256(target.phone ?? target.email ?? "")}`,
  });
  const state: ContactChangeState = { id, channel: started.channel, requiresOld: started.requires_old, expiresAt: started.expires_at };
  let accepted = false;
  try {
    const next = await sendCode(channel.data === "phone" ? { phone: value } : { email: value }, code, "o novo contato");
    const nextAccepted = channel.data === "phone" ? next.whatsapp : next.email;
    if (started.requires_old) {
      const oldTargets = [...new Set(started.old_contacts.map((target) => channel.data === "phone" ? target.phone : usableCustomerEmail(target.email)).filter((target): target is string => Boolean(target)))];
      const oldResults = await Promise.all(oldTargets.map((target) => sendCode(channel.data === "phone" ? { phone: target } : { email: target }, oldCode, "o contato antigo")));
      accepted = nextAccepted && oldResults.some((result) => channel.data === "phone" ? result.whatsapp : result.email);
    } else {
      // Recovery alerts contain no OTP, new destination, CPF or purchase data.
      const oldTargets = [
        ...[...new Set(started.old_contacts.map((target) => target.phone).filter((phone) => /^\d{10,11}$/.test(phone)))].map((phone) => ({ phone, email: undefined })),
        ...[...new Set(started.old_contacts.map((target) => usableCustomerEmail(target.email)).filter((email): email is string => email !== null))].map((email) => ({ email, phone: undefined })),
      ];
      const alerts = await Promise.all(oldTargets.map((target) => sendCustomerMessage({ ...target,
        whatsappText: "CredCompras: foi iniciada uma recuperação do seu contato de acesso pelo atendimento. Se não reconhece o pedido, fale com a CredCompras imediatamente.",
        emailSubject: "Recuperação do contato de acesso CredCompras", emailText: "Foi iniciada uma recuperação do seu contato de acesso pelo atendimento. Se não reconhece o pedido, fale com a CredCompras imediatamente.",
        idempotencyKey: `contact-recovery-alert-${id}-${sha256(target.phone ?? target.email ?? "")}`,
      })));
      accepted = nextAccepted && alerts.every((result, index) => oldTargets[index].phone ? result.whatsapp : result.email);
    }
  } catch { accepted = false; }
  const marked = await admin.rpc("mark_customer_contact_delivery", { p_id: id, p_accepted: accepted });
  refreshContacts(authorized.customerId);
  return { ...state, error: !accepted || Boolean(marked.error), message: accepted && !marked.error
    ? started.requires_old ? "Envios aceitos pelos canais. Informe o código do contato antigo e o do novo. Validade: 10 minutos." : "Envio aceito pelo canal. O próprio cliente confirma pelo link recebido no novo contato, em até 10 minutos. Atualize a página para acompanhar."
    : authorized.actor
      ? "Não foi possível confirmar todos os envios, incluindo o aviso ao contato antigo. O cliente ainda pode receber o link e confirmar. Aguarde 10 minutos antes de iniciar outro pedido."
      : "Não foi possível confirmar todos os envios. Os códigos ainda podem chegar. Se recebeu, confira abaixo; aguarde 10 minutos antes de solicitar outro envio." };
}

export async function finishCustomerContactChange(_previous: ContactChangeState, data: FormData): Promise<ContactChangeState> {
  const authorized = await access(data);
  if (!authorized) return { error: true, message: RESULTS.denied };
  const id = field(data, "change_id"), cancel = data.get("operation") === "cancel";
  if (!z.uuid().safeParse(id).success) return unavailable;
  if (authorized.actor && !cancel) return { error: true, message: "A confirmação deve ser feita pelo cliente no link enviado ao novo contato." };
  const code = field(data, "code"), oldCode = field(data, "old_code");
  if (!cancel && (!/^\d{6}$/.test(code) || (!authorized.actor && !/^\d{6}$/.test(oldCode)))) return { error: true, message: "Informe os códigos de seis números." };
  const admin = createSupabaseAdminClient();
  if (!admin) return unavailable;
  let result;
  try {
    result = await admin.rpc("finish_customer_contact_change", { p_id: id, p_token: authorized.token, p_actor: authorized.actor,
      p_code_hash: cancel ? null : contactCodeHash(id, "new", code), p_old_code_hash: cancel || authorized.actor ? null : contactCodeHash(id, "old", oldCode), p_cancel: cancel });
  } catch { return unavailable; }
  if (result.error) return unavailable;
  refreshContacts(authorized.customerId);
  if (result.data === "cancelled") return { complete: true, message: "Troca cancelada. Os contatos atuais foram preservados. Envios sem confirmação mantêm a espera até expirar." };
  if (result.data !== "ok") return { error: true, message: RESULTS[String(result.data)] ?? unavailable.message };
  return { complete: true, message: authorized.actor
    ? "Contato confirmado em todas as lojas. As sessões e os acessos por biometria anteriores foram encerrados. O cliente pode entrar com o novo contato."
    : "Contato confirmado em todas as lojas. Os outros aparelhos foram desconectados. Este aparelho continua conectado." };
}

/** The recovery bearer is delivered only to the new contact and is checked before service-key access. */
export async function confirmCustomerContactRecovery(_previous: ContactChangeState, data: FormData): Promise<ContactChangeState> {
  const id = field(data, "change_id"), token = field(data, "recovery_token"), code = field(data, "code");
  const cancel = data.get("operation") === "cancel";
  if (!z.uuid().safeParse(id).success || !/^[A-Za-z0-9_-]{43}$/.test(token) || (!cancel && !/^\d{6}$/.test(code))) return { error: true, message: "Abra o link recebido e informe o código de seis números." };
  const info = await customerRpc<{ channel: string; expires_at: string }>("customer_contact_recovery_info", { p_id: id, p_recovery_token: token });
  if (!info) return { error: true, message: "O link expirou, foi cancelado ou já foi usado. Procure o atendimento para conferir o pedido." };
  const admin = createSupabaseAdminClient();
  if (!admin) return unavailable;
  let result;
  try {
    result = await admin.rpc("finish_customer_contact_change", { p_id: id, p_token: null, p_actor: null,
      p_code_hash: cancel ? null : contactCodeHash(id, "new", code), p_old_code_hash: null, p_cancel: cancel, p_recovery_token: token });
  } catch { return unavailable; }
  if (result.error) return unavailable;
  refreshContacts(null);
  if (result.data === "cancelled") return { complete: true, message: "Pedido cancelado. Seu contato anterior continua valendo." };
  if (result.data !== "ok") return { error: true, message: RESULTS[String(result.data)] ?? unavailable.message };
  return { complete: true, message: "Contato confirmado. Os acessos anteriores foram encerrados. Agora você pode entrar com o novo contato." };
}

/** Page-level customer authorization is repeated here instead of relying on the surrounding layout. */
export async function loadCustomerContacts() {
  await requireCustomerOverview();
  const token = await customerToken();
  return token ? customerRpc<CustomerContactInfo>("customer_contact_info", { p_token: token }) : null;
}
