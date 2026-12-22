"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { normalizeCustomerTag } from "@/lib/store/customer-tags";
import { storeFormReturnHref, storeFormValues, type StoreFormState } from "@/lib/store/form-state";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import { prepareAgreementBoletos } from "@/lib/bank/agreement-boletos";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const safeBack = (value: string, fallback: string) => /^\/(loja|operador|cliente)(\/[A-Za-z0-9_/?=&%.-]*)?$/.test(value) ? value : fallback;
const flag = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;
const tagsOf = (value: string) => [...new Set(value.split(",").map((tag) => tag.trim().toLowerCase()).filter((tag) => tag.length >= 2 && tag.length <= 30))].slice(0, 10);

async function store(adminOnly = false) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  if (adminOnly && role !== "store_admin") redirect("/acesso-negado");
  return context;
}
async function operator() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

// ---- Store: customer notes, tags and favorite ---------------------------------------------------
export async function addStoreCustomerNote(formData: FormData) {
  const context = await store();
  const customerId = z.uuid().safeParse(field(formData, "customer_id"));
  const kind = field(formData, "kind");
  const body = field(formData, "body").slice(0, 1000);
  const remind = /^\d{4}-\d{2}-\d{2}$/.test(field(formData, "remind_on")) ? field(formData, "remind_on") : null;
  const back = customerId.success ? `/loja/clientes/${customerId.data}` : "/loja/clientes";
  if (!customerId.success || !body || !["nota", "ligacao", "whatsapp", "visita", "retorno"].includes(kind)) redirect(flag(back, "erro=nota"));
  const { error } = await context.client.from("store_customer_notes").insert({ store_id: context.membership!.store_id, customer_id: customerId.data, kind, body, remind_on: remind, created_by: context.user.id });
  if (error) redirect(flag(back, "erro=nota"));
  revalidatePath(back);
  redirect(flag(back, "nota=1"));
}

/** Adds or removes one tag, or marks the favorite. The database function checks the permission, the store of the customer and the 8-tag limit. */
export async function updateStoreCustomerTag(formData: FormData) {
  const context = await store();
  const customerId = z.uuid().safeParse(field(formData, "customer_id"));
  if (!customerId.success) redirect("/loja/clientes");
  const back = `/loja/clientes/${customerId.data}`;
  if (!storeCan(context.membership!, "clientes_editar")) redirect(flag(back, "erro=etiquetas-permissao"));
  const action = field(formData, "action");
  const tag = action === "add" ? normalizeCustomerTag(field(formData, "tag")) : field(formData, "tag");
  if (!["add", "remove", "favorite", "unfavorite"].includes(action) || (["add", "remove"].includes(action) && !tag)) redirect(flag(back, "erro=etiquetas"));
  const { error } = await context.client.rpc("store_customer_tag", { p_customer_id: customerId.data, p_action: action, p_tag: tag || undefined });
  if (error) redirect(flag(back, "erro=etiquetas"));
  revalidatePath(back);
  redirect(flag(back, "etiquetas=1"));
}

// ---- Store: delivery data and transfer ----------------------------------------------------------
export async function saveDelivery(formData: FormData) {
  const context = await store();
  if (!storeCan(context.membership!, "pos_venda_editar")) redirect("/acesso-negado");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const back = safeBack(field(formData, "back"), "/loja/solicitacoes");
  if (!saleId.success) redirect(back);
  const date = (key: string) => /^\d{4}-\d{2}-\d{2}$/.test(field(formData, key)) ? field(formData, key) : null;
  const months = field(formData, "warranty_months") ? Number(field(formData, "warranty_months")) : null;
  const checklist = Object.fromEntries(["conferido", "funcionando", "manual", "nota_fiscal"].map((key) => [key, formData.get(`check_${key}`) === "yes"]));
  const { error } = await context.client.from("sale_deliveries").upsert({
    sale_id: saleId.data, store_id: context.membership!.store_id, product_serial: field(formData, "product_serial").slice(0, 120) || null,
    delivered_on: date("delivered_on"), scheduled_on: date("scheduled_on"), warranty_months: months !== null && Number.isInteger(months) && months >= 0 && months <= 120 ? months : null,
    checklist, notes: field(formData, "notes").slice(0, 1000) || null, updated_by: context.user.id, updated_at: new Date().toISOString(),
  });
  if (error) redirect(flag(back, error.code === "P0D01" ? "erro=entrega-aceite" : "erro=entrega"));
  revalidatePath(back.split("?")[0]);
  redirect(flag(back, "entrega=1"));
}

export async function transferApplication(formData: FormData) {
  const context = await store(true);
  const id = z.uuid().safeParse(field(formData, "application_id"));
  const userId = z.uuid().safeParse(field(formData, "user_id"));
  if (!id.success || !userId.success) redirect("/loja/solicitacoes");
  const { error } = await context.client.rpc("transfer_application", { p_application_id: id.data, p_user_id: userId.data });
  redirect(`/loja/solicitacoes/${id.data}?${error ? "erro=transferir" : "transferida=1"}`);
}

// ---- Store: team board --------------------------------------------------------------------------
export async function postBoard(_previous: StoreFormState, formData: FormData): Promise<StoreFormState> {
  const context = await store();
  const values = storeFormValues(formData, ["body", "pinned"]), body = field(formData, "body");
  if (!body || body.length > 1000) return { values, message: "Escreva um recado de até 1.000 caracteres." };
  try {
    const { error } = await context.client.from("store_board_posts").insert({ store_id: context.membership!.store_id, body, pinned: field(formData, "pinned") === "yes" && context.membership!.role === "store_admin", created_by: context.user.id });
    if (error) return { values, message: "Não foi possível publicar o recado. Tente novamente." };
  } catch {
    return { values, message: "A conexão falhou. Seu recado foi preservado; tente novamente." };
  }
  revalidatePath("/loja/mural");
  revalidatePath("/loja");
  redirect(storeFormReturnHref("/loja/mural", formData));
}

// ---- Operator: customer notes, tags and opt-outs -----------------------------------------------
export async function addOperatorCustomerNote(formData: FormData) {
  const context = await operator();
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  const body = field(formData, "body").slice(0, 2000);
  if (cpf.length !== 11) redirect("/operador/clientes");
  if (!body) redirect(`${cpfHref(cpf)}?erro=nota`);
  const { error } = await context.client.from("operator_customer_notes").insert({ cpf, body, created_by: context.user.id });
  if (error) redirect(`${cpfHref(cpf)}?erro=nota`);
  revalidatePath("/operador/cpf/r/[ref]", "page");
  redirect(`${cpfHref(cpf)}?nota=1`);
}

export async function saveOperatorCustomerTags(formData: FormData) {
  const context = await operator();
  const cpf = field(formData, "cpf").replace(/\D/g, "");
  if (cpf.length !== 11) redirect("/operador/clientes");
  const back = cpfHref(cpf);
  const { error: tagsError } = await context.client.from("operator_customer_tags").upsert({ cpf, tags: tagsOf(field(formData, "tags")), updated_at: new Date().toISOString() });
  if (tagsError) redirect(`${back}?erro=etiquetas`);
  const channels = formData.getAll("optout").map(String).filter((channel) => ["whatsapp", "email", "all"].includes(channel));
  const { error: clearError } = await context.client.from("contact_optouts").delete().eq("cpf", cpf);
  if (clearError) redirect(`${back}?erro=etiquetas`);
  if (channels.length) {
    const { error } = await context.client.from("contact_optouts").insert(channels.map((channel) => ({ cpf, channel, created_by: context.user.id, reason: field(formData, "optout_reason").slice(0, 300) || null })));
    // The old opt-outs are already gone: say so, so the operator saves again instead of contacting the customer.
    if (error) redirect(`${back}?erro=naocontatar`);
  }
  revalidatePath("/operador/cpf/r/[ref]", "page");
  redirect(`${cpfHref(cpf)}?etiquetas=1`);
}

// ---- Operator: agreement proposals ------------------------------------------------------------
export async function confirmAgreementProposal(formData: FormData) {
  const context = await operator();
  const id = z.uuid().safeParse(field(formData, "id"));
  const back = safeBack(field(formData, "back"), "/operador/cobranca-hoje");
  if (!id.success) redirect(back);
  if (!operatorCan(context.membership?.operator_role, "finance")) redirect(flag(back, "erro=proposta"));
  const claim = await prepareAgreementBoletos(context.client, { p_proposal_id: id.data });
  if (!claim) redirect(flag(back, "erro=acordo-cobranca"));
  let failed;
  try {
    const { error } = await context.client.rpc("confirm_agreement_proposal", { p_id: id.data, p_reservation_id: claim.id });
    failed = Boolean(error);
  } catch {
    failed = true;
  } finally {
    await claim.release().catch(() => undefined);
  }
  revalidatePath(back);
  redirect(flag(back, failed ? "erro=proposta" : "acordo=1"));
}

// ---- Operator: queue pause, holidays, notify store about a late customer -------------------------
export async function setQueuePause(formData: FormData) {
  const context = await operator();
  const minutes = Number(field(formData, "minutes"));
  const { error } = await context.client.rpc("set_queue_pause", { p_minutes: Number.isFinite(minutes) ? minutes : 0, p_message: field(formData, "message").slice(0, 200) });
  if (error) redirect("/operador/fila?erro=pausa");
  revalidatePath("/operador/fila");
  redirect("/operador/fila?pausa=1");
}

export async function addHoliday(formData: FormData) {
  const context = await operator();
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/acesso-negado");
  const day = field(formData, "day"), name = field(formData, "name").slice(0, 80);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || name.length < 2) redirect("/operador/configuracoes/feriados?erro=1");
  const { error } = await context.client.from("holidays").insert({ day, name });
  if (error) redirect("/operador/configuracoes/feriados?erro=1");
  revalidatePath("/operador/configuracoes/feriados");
  redirect("/operador/configuracoes/feriados?salvo=1");
}

export async function removeHoliday(formData: FormData) {
  const context = await operator();
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/acesso-negado");
  const day = field(formData, "day");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) redirect("/operador/configuracoes/feriados?erro=1");
  const { error } = await context.client.from("holidays").delete().eq("day", day);
  if (error) redirect("/operador/configuracoes/feriados?erro=1");
  revalidatePath("/operador/configuracoes/feriados");
  redirect("/operador/configuracoes/feriados?salvo=1");
}

export async function notifyStoreAboutLateCustomer(formData: FormData) {
  const context = await operator();
  const id = z.uuid().safeParse(field(formData, "application_id"));
  if (!id.success) redirect("/operador/cobranca-hoje");
  await context.client.rpc("post_application_message", { p_application_id: id.data, p_body: "Olá! Este cliente está com parcela em atraso. A CredCompras já está cobrando; se ele aparecer na loja, oriente a pagar pelo app do cliente ou a pedir um acordo. Obrigado!" });
  redirect(`/operador/solicitacoes/${id.data}?mensagem=1#conversa`);
}

// ---- Customer: proposals, ratings, request feedback, sessions ---------------------------------
async function customer() {
  const token = await customerToken();
  if (!token) redirect("/cliente");
  return token;
}

export async function answerProposal(formData: FormData) {
  const token = await customer();
  const id = z.uuid().safeParse(field(formData, "id"));
  const choice = field(formData, "accept");
  if (!id.success || (choice !== "true" && choice !== "false")) redirect("/cliente/inicio?acordo=erro");
  const result = await customerRpc<string>("customer_answer_agreement_proposal", { p_token: token, p_id: id.data, p_accept: choice === "true" });
  revalidatePath("/cliente/inicio");
  redirect(`/cliente/inicio?acordo=${result ?? "erro"}`);
}

export async function ratePurchase(formData: FormData) {
  const token = await customer();
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success) redirect("/cliente/compras");
  const result = await customerRpc<string>("customer_rate_purchase", { p_token: token, p_sale_id: saleId.data, p_store_stars: Number(field(formData, "store_stars")), p_service_stars: Number(field(formData, "service_stars")), p_comment: field(formData, "comment").slice(0, 1000) });
  redirect(`/cliente/compras/${saleId.data}?avaliacao=${result === "ok" ? "1" : "erro"}`);
}

export async function requestFeedback(formData: FormData) {
  const token = await customer();
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/cliente/atendimento");
  const reopen = field(formData, "reopen") === "true";
  const result = await customerRpc<string>("customer_request_feedback", { p_token: token, p_id: id.data, p_stars: Number(field(formData, "stars")) || 0, p_reopen: reopen, p_message: field(formData, "message").slice(0, 1000) });
  revalidatePath("/cliente/atendimento");
  redirect(`/cliente/atendimento?${result === "ok" ? (reopen ? "reaberto=1" : "avaliado=1") : "erro=invalid"}`);
}

export async function logoutOtherDevices() {
  const token = await customer();
  // Null = outage or refusal; 0 is a valid "no other device".
  if ((await customerRpc<number>("customer_logout_others", { p_token: token })) === null) redirect("/cliente/seguranca?erro=1");
  redirect("/cliente/seguranca?saiu=1");
}

/** Sends an agreement proposal message to the customer (used right after the operator creates it). */
export async function notifyProposal(saleId: string) {
  const context = await operator();
  const { data: sale } = await context.client.from("sales").select("application_id").eq("id", saleId).maybeSingle();
  if (!sale) return;
  const { data: app } = await context.client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle();
  const { data: person } = app ? await context.client.from("customers").select("full_name, phone, email").eq("id", app.customer_id).maybeSingle() : { data: null };
  if (!person) return;
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const text = `Olá, ${person.full_name.split(" ")[0]}! A CredCompras preparou uma proposta de acordo para regularizar sua compra (protocolo ${app!.protocol}). Veja os valores e aceite pelo app do cliente:\n\n${base}/cliente/inicio\n\nA proposta vale por 5 dias.`;
  await sendCustomerMessage({ phone: person.phone, email: person.email, whatsappText: text, emailSubject: "Proposta de acordo CredCompras", emailText: text, emailTitle: "Proposta de acordo", emailButton: "Ver a proposta", idempotencyKey: `credmaispay-proposta-${saleId}-${Date.now()}` });
}
