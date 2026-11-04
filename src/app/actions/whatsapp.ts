"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { getEvolutionConfig, sendText, toWhatsAppNumber } from "@/lib/whatsapp/evolution";

async function requireOperatorAction() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role ?? "admin", "admin")) redirect("/acesso-negado");
  return context;
}

const parsePhones = (raw: string) => raw.split(/[,;\n]/).map((value) => value.trim()).filter(Boolean);

/** Phones (owner/team) that receive WhatsApp alerts of new applications. */
export async function saveAlertPhones(formData: FormData) {
  const context = await requireOperatorAction();
  const raw = String(formData.get("phones") ?? "");
  const phones = parsePhones(raw).map(toWhatsAppNumber);
  if (phones.length > 10 || phones.some((phone) => !phone)) redirect("/operador/whatsapp?erro=telefones");
  const { error } = await context.client.rpc("set_operator_alert_phones", { p_phones: phones.join(",") });
  if (error) redirect("/operador/whatsapp?erro=telefones");
  revalidatePath("/operador/whatsapp");
  redirect("/operador/whatsapp?salvo=1");
}

/** Sends a test message to the alert phones to confirm the connection. */
export async function sendWhatsAppTest() {
  const context = await requireOperatorAction();
  const config = getEvolutionConfig();
  if (!config) redirect("/operador/whatsapp?erro=configuracao");
  const { data } = await context.client.rpc("operator_alert_phones");
  const phones = String(data ?? "").split(",").filter(Boolean);
  if (!phones.length) redirect("/operador/whatsapp?erro=sem-telefone");
  try {
    for (const phone of phones) await sendText(config, phone, "Teste CredMaisPay Boletos: os avisos de novas solicitações chegarão neste número.");
  } catch {
    redirect("/operador/whatsapp?erro=envio");
  }
  redirect("/operador/whatsapp?teste=1");
}
