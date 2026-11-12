"use server";

import { z } from "zod";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import { MESSAGE_KEYS, renderMessage, sampleValues } from "@/lib/messages/templates";

export type MessageTestState = { tone?: "ok" | "error"; message?: string };

const text = (formData: FormData, key: string) => String(formData.get(key) ?? "").replace(/\r\n/g, "\n").trim();

/**
 * Sends the text on screen (saved or not), filled with sample data, to the signed-in administrator only:
 * the database returns the caller's own e-mail and verified phone and limits it to 5 tests per hour.
 */
export async function sendMessageTemplateTest(_previous: MessageTestState, formData: FormData): Promise<MessageTestState> {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role ?? "admin", "admin")) redirect("/acesso-negado");
  const key = z.enum(MESSAGE_KEYS.map((item) => item.key) as [string, ...string[]]).safeParse(text(formData, "key"));
  if (!key.success) return { tone: "error", message: "Modelo inválido. Atualize a página." };
  const email = key.data.startsWith("email_");
  const body = text(formData, "body"), subject = text(formData, "subject");
  if (body.length < 20 || body.length > 4000 || (email && (subject.length < 3 || subject.length > 200))) {
    return { tone: "error", message: "O texto precisa ter de 20 a 4000 caracteres, e o assunto do e-mail de 3 a 200." };
  }
  const { data, error } = await context.client.rpc("begin_message_template_test", { p_key: key.data });
  if (error) return { tone: "error", message: error.code === "54000" ? "Limite de 5 testes por hora atingido. Tente mais tarde." : "Não foi possível preparar o teste agora." };
  const to = (data ?? {}) as { email?: string | null; phone?: string | null };
  const recipient = email ? to.email : to.phone;
  if (!recipient) return { tone: "error", message: email ? "Sua conta não tem e-mail para receber o teste." : "Cadastre e confirme seu celular na verificação em duas etapas para receber o teste no WhatsApp." };
  const sample = sampleValues();
  const rendered = renderMessage(body, sample);
  const result = await sendCustomerMessageDelivery({
    email: email ? recipient : null, phone: email ? null : recipient,
    whatsappText: `[Teste] ${rendered}`, emailSubject: `[Teste] ${renderMessage(subject, sample)}`, emailText: rendered,
    emailButton: "Abrir boleto", emailNote: "Teste com dados de exemplo. Nenhum cliente recebeu esta mensagem.",
    idempotencyKey: `credmaispay-template-test-${crypto.randomUUID()}`,
  });
  const outcome = email ? result.email : result.whatsapp;
  if (outcome === "accepted") return { tone: "ok", message: email ? `Teste enviado para ${recipient}.` : "Teste enviado para o seu WhatsApp." };
  if (outcome === "unknown") return { tone: "error", message: "O envio não confirmou a tempo. Confira sua caixa antes de tentar de novo." };
  return { tone: "error", message: email ? "O e-mail não está configurado ou recusou o envio." : "O WhatsApp não está conectado ou recusou o envio." };
}
