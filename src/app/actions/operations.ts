"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";
import { MESSAGE_KEYS } from "@/lib/messages/templates";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

/** Operator with a permission; the database re-checks the same rule in every function. */
async function requireOperatorAction(permission: OperatorPermission | null) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (permission && !operatorCan(context.membership.operator_role ?? "admin", permission)) redirect("/acesso-negado");
  return context;
}

// CPF restriction list -----------------------------------------------------------------------

export async function addCpfRestriction(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const reason = field(formData, "reason");
  if (!/^\d{11}$/.test(cpf) || reason.length < 5 || reason.length > 500) redirect("/operador/restricoes?erro=dados");
  const { error } = await context.client.rpc("add_cpf_restriction", { p_cpf: cpf, p_reason: reason });
  if (error) redirect(`/operador/restricoes?erro=${error.code === "23505" ? "duplicado" : "salvar"}`);
  revalidatePath("/operador/restricoes");
  redirect("/operador/restricoes?salvo=1");
}

export async function removeCpfRestriction(formData: FormData) {
  const context = await requireOperatorAction("credit");
  const id = z.uuid().safeParse(field(formData, "id"));
  const reason = field(formData, "reason");
  if (!id.success || reason.length < 5 || reason.length > 500) redirect("/operador/restricoes?erro=motivo");
  const { error } = await context.client.rpc("remove_cpf_restriction", { p_id: id.data, p_reason: reason });
  if (error) redirect("/operador/restricoes?erro=remover");
  revalidatePath("/operador/restricoes");
  redirect("/operador/restricoes?removido=1");
}

// Support tickets (store members and operators) --------------------------------------------

async function requireTicketUser() {
  const context = await getAccessContext();
  const role = context?.membership?.active ? context.membership.role : null;
  if (!context || !role) redirect("/acesso-negado");
  return { context, area: role === "operator" ? "operador" as const : "loja" as const };
}

export async function openSupportTicket(formData: FormData) {
  const { context, area } = await requireTicketUser();
  const subject = field(formData, "subject");
  const body = field(formData, "body");
  const applicationId = field(formData, "application_id");
  const storeId = field(formData, "store_id");
  const application = applicationId ? z.uuid().safeParse(applicationId) : null;
  const store = storeId ? z.uuid().safeParse(storeId) : null;
  if (subject.length < 3 || subject.length > 140 || !body || body.length > 4000 || application?.success === false || store?.success === false) {
    redirect(`/${area}/suporte?erro=dados`);
  }
  const { data, error } = await context.client.rpc("open_support_ticket", {
    p_subject: subject, p_body: body,
    p_application_id: application?.data ?? null,
    p_store_id: area === "operador" ? store?.data ?? null : null,
  });
  if (error || typeof data !== "string") redirect(`/${area}/suporte?erro=${error?.code === "54000" ? "limite" : "abrir"}`);
  revalidatePath(`/${area}/suporte`);
  redirect(`/${area}/suporte/${data}?aberto=1`);
}

export async function replySupportTicket(formData: FormData) {
  const { context, area } = await requireTicketUser();
  const id = z.uuid().safeParse(field(formData, "ticket_id"));
  const body = field(formData, "body");
  if (!id.success) redirect(`/${area}/suporte`);
  if (!body || body.length > 4000) redirect(`/${area}/suporte/${id.data}?erro=mensagem`);
  const { error } = await context.client.rpc("reply_support_ticket", { p_ticket_id: id.data, p_body: body });
  if (error) redirect(`/${area}/suporte/${id.data}?erro=mensagem`);
  revalidatePath(`/${area}/suporte/${id.data}`);
  redirect(`/${area}/suporte/${id.data}?enviado=1`);
}

export async function closeSupportTicket(formData: FormData) {
  const { context, area } = await requireTicketUser();
  const id = z.uuid().safeParse(field(formData, "ticket_id"));
  if (!id.success) redirect(`/${area}/suporte`);
  const { error } = await context.client.rpc("close_support_ticket", { p_ticket_id: id.data });
  if (error) redirect(`/${area}/suporte/${id.data}?erro=fechar`);
  revalidatePath(`/${area}/suporte`);
  redirect(`/${area}/suporte/${id.data}?fechado=1`);
}

// Collection contacts ------------------------------------------------------------------------

const CHANNELS = ["phone", "whatsapp", "email", "sms", "in_person", "other"] as const;
const OUTCOMES = ["no_answer", "promised", "refused", "wrong_contact", "paid_reported", "callback", "other"] as const;

/** Only relative operator paths are accepted as the return address. */
const safeReturn = (value: string) => /^\/operador\/[A-Za-z0-9_./?=&%-]*$/.test(value) && !value.startsWith("//") ? value : "/operador/vencidas";

export async function recordCollectionContact(formData: FormData): Promise<{ error?: string; success?: boolean }> {
  const context = await requireOperatorAction("finance");
  const back = safeReturn(field(formData, "return_to"));
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const installmentRaw = field(formData, "installment_id");
  const installment = installmentRaw ? z.uuid().safeParse(installmentRaw) : null;
  const channel = z.enum(CHANNELS).safeParse(field(formData, "channel"));
  const outcome = z.enum(OUTCOMES).safeParse(field(formData, "outcome"));
  const promisedRaw = field(formData, "promised_on");
  const note = field(formData, "note").slice(0, 1000);
  if (!saleId.success || installment?.success === false || !channel.success || !outcome.success || (promisedRaw && !/^\d{4}-\d{2}-\d{2}$/.test(promisedRaw))) {
    return { error: "Confira os dados do contato e tente novamente." };
  }
  const needsDate = outcome.data === "promised" || outcome.data === "callback";
  if (needsDate && !promisedRaw) return { error: "Informe a data prometida ou do retorno." };
  const { error } = await context.client.rpc("record_collection_contact", {
    p_sale_id: saleId.data, p_installment_id: installment?.data ?? null, p_channel: channel.data, p_outcome: outcome.data,
    p_promised_on: needsDate ? promisedRaw || null : null, p_note: note || null,
  });
  if (error) return { error: "Não foi possível registrar o contato. Confira a data (entre hoje e 60 dias) e tente novamente." };
  revalidatePath("/operador/vencidas");
  revalidatePath("/operador/cobranca-hoje");
  revalidatePath(back.split("?")[0]);
  return { success: true };
}

// Message templates --------------------------------------------------------------------------

export async function saveMessageTemplate(formData: FormData) {
  const context = await requireOperatorAction("admin");
  const key = z.enum(MESSAGE_KEYS.map((item) => item.key) as [string, ...string[]]).safeParse(field(formData, "key"));
  if (!key.success) redirect("/operador/mensagens?erro=dados");
  const reset = field(formData, "reset") === "1";
  const subject = field(formData, "subject");
  const body = (formData.get("body") as string | null ?? "").replace(/\r\n/g, "\n").trim();
  const isEmail = key.data.startsWith("email_");
  if (!reset && (body.length < 20 || body.length > 4000 || (isEmail && (subject.length < 3 || subject.length > 200)))) {
    redirect(`/operador/mensagens?erro=dados#${key.data}`);
  }
  const { error } = await context.client.rpc("save_message_template", { p_key: key.data, p_subject: isEmail && !reset ? subject : null, p_body: reset ? null : body });
  if (error) redirect(`/operador/mensagens?erro=salvar#${key.data}`);
  revalidatePath("/operador/mensagens");
  redirect(`/operador/mensagens?salvo=${key.data}#${key.data}`);
}
