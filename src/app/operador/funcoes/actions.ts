"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireOperatorFunction } from "@/lib/operator/context";
import { OPERATOR_FUNCTION_HOME } from "@/lib/operator/function-roles";

const uuid = z.uuid();
const channel = z.enum(["phone", "whatsapp", "email", "sms", "in_person", "other"]);
const outcome = z.enum(["no_answer", "promised", "refused", "wrong_contact", "paid_reported", "callback", "other"]);

export async function recordOperatorFunctionContact(form: FormData) {
  const { client } = await requireOperatorFunction("collection");
  const sale = uuid.safeParse(form.get("sale_id"));
  const part = uuid.safeParse(form.get("installment_id"));
  const via = channel.safeParse(form.get("channel"));
  const result = outcome.safeParse(form.get("outcome"));
  const promised = z.union([z.literal(""), z.iso.date()]).safeParse(form.get("promised_on"));
  const note = z.string().trim().max(1000).safeParse(form.get("note"));
  const page = Math.max(1, Math.min(1_000_000, Number.parseInt(String(form.get("pagina") ?? "1"), 10) || 1));
  const back = `${OPERATOR_FUNCTION_HOME}?pagina=${page}`;
  if (!sale.success || !part.success || !via.success || !result.success || !promised.success || !note.success) redirect(`${back}&erro=1`);
  const { data, error } = await client.rpc("record_collection_contact", {
    p_sale_id: sale.data, p_installment_id: part.data, p_channel: via.data, p_outcome: result.data,
    p_promised_on: promised.data || null, p_note: note.data || null,
  });
  redirect(`${back}&${error || !data ? "erro=1" : "salvo=1"}`);
}

export async function replyOperatorFunctionSupport(form: FormData) {
  const { client } = await requireOperatorFunction("support");
  const ticket = uuid.safeParse(form.get("ticket_id"));
  if (!ticket.success) redirect(`${OPERATOR_FUNCTION_HOME}?erro=1`);
  const back = `${OPERATOR_FUNCTION_HOME}?chamado=${ticket.data}`;
  const message = z.string().trim().min(1).max(4000).safeParse(form.get("body"));
  if (!message.success) redirect(`${back}&erro=1`);
  const { data, error } = await client.rpc("operator_function_reply_support", { p_ticket_id: ticket.data, p_body: message.data });
  redirect(`${back}&${error || data !== true ? "erro=1" : "salvo=1"}`);
}
