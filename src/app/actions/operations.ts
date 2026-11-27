"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan, type OperatorPermission } from "@/lib/operator/permissions";
import { MESSAGE_KEYS } from "@/lib/messages/templates";
import { supportCategory, supportFormValues, supportId, supportListQuery, supportPriority, type SupportFormState } from "@/lib/support-form-state";
import { storeListPage } from "@/lib/store/list-filters";
import { listReturnQuery } from "@/lib/operator/list-return";

import { addSupportAttachment, MAX_OPENING_ATTACHMENT_BYTES } from "@/lib/support-attachments";
import { inspectUpload } from "@/lib/attachment-file.mjs";
import { storeCan } from "@/lib/store/permissions";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

/** Operator with a permission; the database re-checks the same rule in every function. */
async function requireOperatorAction(permission: OperatorPermission | null) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (permission && !operatorCan(context.membership.operator_role, permission)) redirect("/acesso-negado");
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
  if (!context || !role || !["operator", "store_admin", "store_staff"].includes(role)) redirect("/acesso-negado");
  return { context, area: role === "operator" ? "operador" as const : "loja" as const };
}

async function openingAttachment(data: FormData) {
  const file = data.get("file");
  if (!(file instanceof File) || !file.size) return { attachment: null };
  if (file.size > MAX_OPENING_ATTACHMENT_BYTES) return { message: "O anexo inicial deve ter até 5 MB. Arquivos maiores podem ser enviados pela conversa." };
  if ("error" in await inspectUpload(file)) return { message: "Selecione um arquivo PDF, JPG ou PNG válido." };
  return { attachment: file };
}

export async function openSupportTicket(_previous: SupportFormState, formData: FormData): Promise<SupportFormState> {
  const { context, area } = await requireTicketUser();
  const values = supportFormValues(formData);
  const subject = field(formData, "subject");
  const body = field(formData, "body");
  const applicationId = field(formData, "application_id");
  const storeId = field(formData, "store_id");
  const application = applicationId ? z.uuid().safeParse(applicationId) : null;
  const store = storeId ? z.uuid().safeParse(storeId) : null;
  if (subject.length < 3 || subject.length > 140 || !body || body.length > 4000 || application?.success === false || store?.success === false) {
    return { message: "Informe o assunto (3 a 140 caracteres), a mensagem (até 4000) e confira o vínculo à loja ou solicitação.", values };
  }
  const payoutId = field(formData, "payout_id");
  const feeId = field(formData, "fee_id");
  const rawCategory = field(formData, "category");
  const category = supportCategory(rawCategory);
  if ((rawCategory && !category) || (payoutId && !supportId(payoutId)) || (feeId && !supportId(feeId)) || [applicationId, payoutId, feeId].filter(Boolean).length > 1) {
    return { message: "Confira a categoria e o registro vinculado.", values };
  }
  const { attachment, message } = await openingAttachment(formData);
  if (message) return { message, values };
  let ticketId: string;
  try {
   const { data, error } = await context.client.rpc("open_support_case", {
    p_subject: subject, p_body: body,
    p_application_id: application?.data ?? null,
    p_store_id: area === "operador" ? store?.data ?? null : null,
    p_category: category ?? "outro",
    p_payout_id: payoutId || null,
    p_fee_id: feeId || null,
  });
   if (error || typeof data !== "string") return { message: error?.code === "54000" ? "Há chamados demais em aberto para esta loja. Encerre os resolvidos antes de abrir outro." : "Não foi possível abrir o chamado. Seus campos foram mantidos.", values };
   ticketId = data;
  } catch (error) { unstable_rethrow(error); return { message: "Não conseguimos confirmar a abertura. Confira os chamados antes de tentar novamente. Seus campos foram mantidos.", values }; }
  revalidatePath(`/${area}/suporte`);
  const query = new URLSearchParams({ aberto: "1", retorno: supportListQuery(field(formData, "return_query"), area === "operador") });
  if (attachment) {
    // The ticket already exists. If storage is unavailable, return to its conversation to retry the file only.
    const result = await addSupportAttachment(context.client, ticketId, attachment).catch(() => "erro");
    query.set("anexo", result === "not-found" ? "erro" : result);
  }
  redirect(`/${area}/suporte/${ticketId}?${query}`);
}

export async function openPayoutDispute(_previous: SupportFormState, formData: FormData): Promise<SupportFormState> {
  const { context, area } = await requireTicketUser();
  const membership = context.membership;
  if (area !== "loja" || !membership?.store_id || !storeCan(membership, "suporte_ler")
    || !storeCan(membership, "suporte_editar") || !storeCan(membership, "repasses_ler")) redirect("/acesso-negado");
  const values = supportFormValues(formData);
  const payoutId = supportId(field(formData, "payout_id"));
  const reason = field(formData, "body");
  const expected = parseMoneyCents(field(formData, "expected_value"));
  if (!payoutId || reason.length < 5 || reason.length > 4000 || !Number.isSafeInteger(expected) || expected < 0) {
    return { message: "Informe a antecipação, o valor esperado e o motivo da contestação (5 a 4000 caracteres).", values };
  }
  const { attachment, message } = await openingAttachment(formData);
  if (message) return { message, values };

  const saved = z.object({ id: z.uuid(), created: z.boolean() });
  let ticket: z.infer<typeof saved>;
  try {
    const { data, error } = await context.client.rpc("open_payout_dispute", {
      p_payout_id: payoutId, p_reason: reason, p_expected_cents: expected,
    });
    const parsed = saved.safeParse(data);
    if (error || !parsed.success) return { message: error?.code === "54000" ? "Há chamados demais em aberto para esta loja." : "Não foi possível registrar a contestação. Confira a antecipação e seu acesso.", values };
    ticket = parsed.data;
  } catch (error) {
    unstable_rethrow(error);
    return { message: "Não foi possível confirmar a abertura. Confira os chamados antes de tentar novamente.", values };
  }
  revalidatePath("/loja/suporte");
  const query = new URLSearchParams({ [ticket.created ? "aberto" : "existente"]: "1", retorno: supportListQuery(field(formData, "return_query"), false) });
  if (ticket.created && attachment) {
    const result = await addSupportAttachment(context.client, ticket.id, attachment).catch(() => "erro");
    query.set("anexo", result === "not-found" ? "erro" : result);
  }
  redirect(`/loja/suporte/${ticket.id}?${query}`);
}

export async function replySupportTicket(_previous: SupportFormState, formData: FormData): Promise<SupportFormState> {
  const { context, area } = await requireTicketUser();
  const values = supportFormValues(formData);
  const id = z.uuid().safeParse(field(formData, "ticket_id"));
  const body = field(formData, "body");
  if (!id.success || !body || body.length > 4000) return { message: "Confira o chamado e escreva uma mensagem com até 4000 caracteres.", values };
  try {
   const { error } = await context.client.rpc("reply_support_case", { p_ticket_id: id.data, p_body: body, p_request_reply: area === "operador" && field(formData, "solicitar_resposta") === "1" });
   if (error) return { message: "Não foi possível enviar a mensagem. O texto foi mantido.", values };
  } catch (error) { unstable_rethrow(error); return { message: "Não conseguimos confirmar o envio. Confira a conversa antes de tentar novamente. O texto foi mantido.", values }; }
  revalidatePath(`/${area}/suporte/${id.data}`);
  const query = new URLSearchParams({ enviado: "1", retorno: supportListQuery(field(formData, "return_query"), area === "operador") });
  const page = storeListPage(field(formData, "mensagens"));
  if (page > 1) query.set("mensagens", String(page));
  redirect(`/${area}/suporte/${id.data}?${query}`);
}

/** Read receipts are scoped to the signed-in user and to the conversation actually displayed. */
export async function markSupportRead(ticketId: string, through: string) {
  const { context, area } = await requireTicketUser();
  if (!supportId(ticketId) || !Number.isFinite(Date.parse(through))) return;
  const { data } = await context.client.from("support_tickets").select("id").eq("id", ticketId).maybeSingle();
  if (!data) return;
  await context.client.from("user_notifications").update({ read_at: new Date().toISOString() })
    .eq("user_id", context.user.id).eq("event_type", "support.message")
    .eq("href", `/${area}/suporte/${ticketId}`).is("read_at", null).is("archived_at", null)
    .lte("created_at", through);
}

export async function manageSupportCase(formData: FormData) {
  const { context, area } = await requireTicketUser();
  const id = supportId(field(formData, "ticket_id"));
  if (!id) redirect("/" + area + "/suporte");
  const operation = field(formData, "operation");
  const query = new URLSearchParams({ retorno: supportListQuery(field(formData, "return_query"), area === "operador") });
  const location = "/" + area + "/suporte/" + id;
  const allowed = area === "operador" ? ["pausar_1h", "pausar_24h", "retomar", "escalonar"] : ["avaliar"];
  if (!allowed.includes(operation)) redirect(location + "?erro=permissao&" + query);
  const rating = operation === "avaliar" ? Number(field(formData, "rating")) : null;
  const comment = operation === "avaliar" ? field(formData, "comment") : null;
  if ((rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) || (comment && comment.length > 500)) {
    redirect(location + "?erro=gestao&" + query);
  }
  const { error } = await context.client.rpc("manage_support_case", { p_id: id, p_operation: operation, p_rating: rating, p_comment: comment });
  query.set(error ? "erro" : "gestao", error ? "gestao" : operation);
  revalidatePath("/" + area + "/suporte");
  redirect(location + "?" + query);
}

export async function closeSupportTicket(formData: FormData) {
  const { context, area } = await requireTicketUser();
  const id = z.uuid().safeParse(field(formData, "ticket_id"));
  if (!id.success) redirect(`/${area}/suporte`);
  const { error } = await context.client.rpc("close_support_ticket", { p_ticket_id: id.data });
  if (error) redirect(`/${area}/suporte/${id.data}?erro=fechar&retorno=${encodeURIComponent(supportListQuery(field(formData, "return_query"), area === "operador"))}`);
  revalidatePath(`/${area}/suporte`);
  redirect(`/${area}/suporte/${id.data}?fechado=1&retorno=${encodeURIComponent(supportListQuery(field(formData, "return_query"), area === "operador"))}`);
}

export async function reopenSupportTicket(formData: FormData) {
  const { context, area } = await requireTicketUser();
  const id = z.uuid().safeParse(field(formData, "ticket_id"));
  if (!id.success) redirect(`/${area}/suporte`);
  const { error } = await context.client.rpc("reopen_support_ticket", { p_id: id.data });
  if (error) redirect(`/${area}/suporte/${id.data}?erro=reabrir&retorno=${encodeURIComponent(supportListQuery(field(formData, "return_query"), area === "operador"))}`);
  revalidatePath(`/${area}/suporte`);
  redirect(`/${area}/suporte/${id.data}?reaberto=1&retorno=${encodeURIComponent(supportListQuery(field(formData, "return_query"), area === "operador"))}`);
}

/** Operator assigns, categorises and prioritises a ticket ("mine" assigns to the caller); the database re-checks everything. */
export async function updateSupportTicket(formData: FormData) {
  const context = await requireOperatorAction(null);
  const id = z.uuid().safeParse(field(formData, "ticket_id"));
  const category = supportCategory(field(formData, "category"));
  const priority = supportPriority(field(formData, "priority"));
  const assignee = formData.get("mine") ? { success: true as const, data: context.user.id } : field(formData, "assignee") ? z.uuid().safeParse(field(formData, "assignee")) : { success: true as const, data: null };
  if (!id.success || !category || !priority || !assignee.success) redirect("/operador/suporte?erro=dados");
  const { error } = await context.client.rpc("operator_update_support_ticket", { p_id: id.data, p_assignee: assignee.data, p_category: category, p_priority: priority });
  if (error) redirect(`/operador/suporte/${id.data}?erro=classificar&retorno=${encodeURIComponent(supportListQuery(field(formData, "return_query"), true))}`);
  revalidatePath("/operador/suporte");
  redirect(`/operador/suporte/${id.data}?${new URLSearchParams({ equipe: "1", retorno: supportListQuery(field(formData, "return_query"), true) })}`);
}

/** Internal note on a customer request or support ticket: only operators can write or read it. */
export async function addInternalNote(formData: FormData) {
  const context = await requireOperatorAction(null);
  const entity = z.enum(["customer_request", "support_ticket"]).safeParse(field(formData, "entity"));
  const id = z.uuid().safeParse(field(formData, "entity_id"));
  const body = field(formData, "body");
  if (!entity.success || !id.success) redirect("/operador/fila");
  const ticket = entity.data === "support_ticket";
  const target = (flag: string) => {
    if (ticket) return `/operador/suporte/${id.data}?${new URLSearchParams({ nota: flag, retorno: supportListQuery(field(formData, "return_query"), true) })}#notas`;
    const back = new URLSearchParams(listReturnQuery(formData));
    back.set("pedido", id.data);
    back.set("nota", flag);
    return `/operador/atendimentos?${back}#detalhe`;
  };
  if (!body || body.length > 2000) redirect(target("erro"));
  // The note must point at something the operator can read.
  const { data: found } = await context.client.from(ticket ? "support_tickets" : "customer_requests").select("id").eq("id", id.data).maybeSingle();
  if (!found) redirect(target("erro"));
  const { error } = await context.client.from("operator_internal_notes").insert({ entity: entity.data, entity_id: id.data, body });
  if (error) redirect(target("erro"));
  revalidatePath(ticket ? `/operador/suporte/${id.data}` : "/operador/atendimentos");
  redirect(target("1"));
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
