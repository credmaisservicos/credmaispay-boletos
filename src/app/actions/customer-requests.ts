"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { listReturnQuery } from "@/lib/operator/list-return";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { fillReply } from "@/lib/operator/service-rules.mjs";
import { BULK_REPLY_LIMIT } from "@/lib/operator/bulk-reply";

type OperatorContext = NonNullable<Awaited<ReturnType<typeof getAccessContext>>>;

/** Saves one answer and tells the customer (WhatsApp/e-mail). Returns null when the request cannot be answered. */
async function answerOne(context: OperatorContext, id: string, response: string, close: boolean) {
  const { data, error } = await context.client.rpc("answer_customer_request", { p_id: id, p_response: response, p_close: close });
  if (error || !data) return null;
  const customer = data as { name: string; phone: string | null; email: string | null };
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const text = `Olá, ${customer.name.split(" ")[0]}! A CredCompras respondeu seu pedido: ${response}${base ? `\n\nVeja no app: ${base}/cliente/atendimento` : ""}`;
  const emailText = `Olá, ${customer.name.split(" ")[0]}! A CredCompras respondeu o seu pedido:\n\n${response}${base ? `\n\n${base}/cliente/atendimento` : ""}`;
  return sendCustomerMessage({ phone: customer.phone, email: customer.email, whatsappText: text, emailSubject: "Resposta da CredCompras ao seu pedido", emailText, emailTitle: "Resposta ao seu pedido", emailButton: "Abrir o app", idempotencyKey: `credmaispay-request-${id}-${Date.now()}` });
}

/** Operator answers a customer request; the customer is told by WhatsApp and e-mail. */
export async function answerCustomerRequest(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(formData.get("id"));
  const response = String(formData.get("response") ?? "").trim().slice(0, 2000);
  if (!id.success || response.length < 2) redirect("/operador/atendimentos?erro=1");
  const sent = await answerOne(context, id.data, response, formData.get("close") === "1");
  if (!sent) redirect("/operador/atendimentos?erro=salvar");
  revalidatePath("/operador/atendimentos");
  // The answer is saved and shown in the app either way; say when no WhatsApp/e-mail went out.
  const back = listReturnQuery(formData);
  redirect(`/operador/atendimentos?respondido=${sent.whatsapp || sent.email ? "1" : "app"}${back ? `&${back}` : ""}`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = ["renegociacao", "segunda_via", "atualizar_dados", "duvida", "outro", "mudar_vencimento", "cancelamento", "comprovante", "golpe", "nao_reconheco"] as const;

/** Operator takes a request ("mine"), hands it to another active operator, or changes its kind. The database re-checks the operator and the assignee. */
export async function updateCustomerRequest(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(formData.get("id"));
  const assignee = formData.get("mine") ? context.user.id : String(formData.get("assignee") ?? "");
  const kind = z.enum(KINDS).safeParse(formData.get("kind"));
  const back = listReturnQuery(formData);
  if (!id.success || (assignee && !UUID.test(assignee)) || (formData.get("kind") && !kind.success)) redirect("/operador/atendimentos?erro=1");
  const { error } = await context.client.rpc("operator_update_customer_request", { p_id: id.data, p_assignee: assignee || null, p_kind: kind.success ? kind.data : null });
  if (error) redirect(`/operador/atendimentos?erro=salvar${back ? `&${back}` : ""}`);
  revalidatePath("/operador/atendimentos");
  const next = new URLSearchParams(back);
  next.set("pedido", id.data);
  next.set("equipe", "1");
  redirect(`/operador/atendimentos?${next}#detalhe`);
}

/** Answers several open requests with one saved reply; {nome} and {loja} are filled for each customer. */
export async function answerSelectedRequests(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const ids = [...new Set(formData.getAll("ids").map(String))].filter((id) => UUID.test(id));
  const template = z.uuid().safeParse(formData.get("template"));
  const back = listReturnQuery(formData);
  const fail = `/operador/atendimentos?erro=lote${back ? `&${back}` : ""}`;
  if (ids.length > BULK_REPLY_LIMIT) redirect(`/operador/atendimentos?erro=lote_limite${back ? `&${back}` : ""}`);
  if (!ids.length || !template.success) redirect(fail);
  const [{ data: reply }, { data: rows }] = await Promise.all([
    context.client.from("reply_templates").select("body").eq("id", template.data).maybeSingle(),
    context.client.from("customer_requests").select("id, customer_name, store_id").in("id", ids).eq("status", "open"),
  ]);
  const storeIds = [...new Set((rows ?? []).flatMap((row) => row.store_id ? [row.store_id] : []))];
  const { data: stores } = storeIds.length ? await context.client.from("stores").select("id, name").in("id", storeIds) : { data: [] };
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name]));
  if (!reply || !rows?.length) redirect(fail);
  let done = 0, failed = 0, unnotified = 0;
  for (const row of rows) {
    const text = fillReply(reply.body, { nome: row.customer_name, loja: row.store_id ? storeName.get(row.store_id) : undefined })?.trim().slice(0, 2000);
    const sent = text && text.length >= 2 ? await answerOne(context, row.id, text, false) : null;
    // The answer is saved (and visible in the app) whenever answerOne returns; WhatsApp/e-mail are counted apart.
    if (!sent) failed++; else { done++; if (!sent.whatsapp && !sent.email) unnotified++; }
  }
  revalidatePath("/operador/atendimentos");
  redirect(`/operador/atendimentos?lote=${done}&falhas=${failed}&sem_aviso=${unnotified}${back ? `&${back}` : ""}`);
}
