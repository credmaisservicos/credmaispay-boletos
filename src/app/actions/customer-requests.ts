"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { listReturnQuery } from "@/lib/operator/list-return";
import { sendCustomerMessage } from "@/lib/messages/welcome";

/** Operator answers a customer request; the customer is told by WhatsApp and e-mail. */
export async function answerCustomerRequest(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const id = z.uuid().safeParse(formData.get("id"));
  const response = String(formData.get("response") ?? "").trim().slice(0, 2000);
  if (!id.success || response.length < 2) redirect("/operador/atendimentos?erro=1");
  const { data, error } = await context.client.rpc("answer_customer_request", { p_id: id.data, p_response: response, p_close: formData.get("close") === "1" });
  if (error || !data) redirect("/operador/atendimentos?erro=salvar");
  const customer = data as { name: string; phone: string | null; email: string | null };
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const text = `Olá, ${customer.name.split(" ")[0]}! A CredMaisPay respondeu seu pedido: ${response}${base ? `\n\nVeja no app: ${base}/cliente/atendimento` : ""}`;
  const emailText = `Olá, ${customer.name.split(" ")[0]}! A CredMaisPay respondeu o seu pedido:\n\n${response}${base ? `\n\n${base}/cliente/atendimento` : ""}`;
  const sent = await sendCustomerMessage({ phone: customer.phone, email: customer.email, whatsappText: text, emailSubject: "Resposta da CredMaisPay ao seu pedido", emailText, emailTitle: "Resposta ao seu pedido", emailButton: "Abrir o app", idempotencyKey: `credmaispay-request-${id.data}-${Date.now()}` });
  revalidatePath("/operador/atendimentos");
  // The answer is saved and shown in the app either way; say when no WhatsApp/e-mail went out.
  const back = listReturnQuery(formData);
  redirect(`/operador/atendimentos?respondido=${sent.whatsapp || sent.email ? "1" : "app"}${back ? `&${back}` : ""}`);
}
