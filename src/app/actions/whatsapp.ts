"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { createEvolutionInstance, deleteEvolutionInstance, getConnectionState, getEvolutionApiConfig, getEvolutionConfig, invalidateEvolutionSenderCache, logoutEvolutionInstance, sendTextWithFallback, toWhatsAppNumber } from "@/lib/whatsapp/evolution";

async function requireOperatorAction() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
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
  if (!getEvolutionApiConfig()) redirect("/operador/whatsapp?erro=configuracao");
  const { data } = await context.client.rpc("operator_alert_phones");
  const phones = String(data ?? "").split(",").filter(Boolean);
  if (!phones.length) redirect("/operador/whatsapp?erro=sem-telefone");
  const results = await Promise.all(phones.map((phone) => sendTextWithFallback(phone, "Teste CredCompras Boletos: os avisos de novas solicitações chegarão neste número.")));
  if (results.some((result) => result !== "accepted")) redirect("/operador/whatsapp?erro=envio");
  redirect("/operador/whatsapp?teste=1");
}

const instanceSchema = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
type SenderRow = { instance_name: string; priority: number; created_at: string };

export async function addWhatsAppSender() {
  const context = await requireOperatorAction();
  if (!getEvolutionApiConfig()) redirect("/operador/whatsapp?erro=configuracao");
  const { data: current, error } = await context.client.rpc("operator_whatsapp_senders");
  if (error) redirect("/operador/whatsapp?erro=remetentes");
  const senders = (current ?? []) as SenderRow[];
  const { data: registryManaged, error: registryError } = await context.client.rpc("operator_whatsapp_sender_registry_managed");
  if (registryError) redirect("/operador/whatsapp?erro=remetentes");
  if (senders.length >= 2) redirect("/operador/whatsapp?erro=limite");
  let priority: number = senders.length + 1;
  if (!senders.length && process.env.EVOLUTION_INSTANCE && !registryManaged) {
    const { error: primaryError } = await context.client.rpc("save_operator_whatsapp_sender", { p_instance_name: process.env.EVOLUTION_INSTANCE, p_priority: 1 });
    if (primaryError) redirect("/operador/whatsapp?erro=remetentes");
    priority = 2;
  }
  const instance = `cmp-${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
  try { await createEvolutionInstance(instance); } catch { redirect("/operador/whatsapp?erro=criar"); }
  const { error: saveError } = await context.client.rpc("save_operator_whatsapp_sender", { p_instance_name: instance, p_priority: priority });
  if (saveError) {
    try { await deleteEvolutionInstance(instance); } catch { /* Best effort cleanup if saving the sender failed. */ }
    redirect("/operador/whatsapp?erro=remetentes");
  }
  invalidateEvolutionSenderCache();
  revalidatePath("/operador/whatsapp");
  redirect("/operador/whatsapp?adicionado=1");
}

export async function disconnectWhatsAppSender(formData: FormData) {
  const context = await requireOperatorAction();
  const instance = String(formData.get("instance") ?? "");
  if (!instanceSchema.test(instance)) redirect("/operador/whatsapp?erro=instancia");
  const { data, error } = await context.client.rpc("operator_whatsapp_senders");
  const senders = (data ?? []) as SenderRow[];
  if (error || (!senders.some((sender) => sender.instance_name === instance) && (senders.length > 0 || instance !== process.env.EVOLUTION_INSTANCE))) redirect("/operador/whatsapp?erro=instancia");
  const config = getEvolutionConfig(instance);
  if (!config) redirect("/operador/whatsapp?erro=configuracao");
  try {
    const state = await getConnectionState(config);
    if (state !== "close") await logoutEvolutionInstance(config);
  } catch { redirect("/operador/whatsapp?erro=desconectar"); }
  revalidatePath("/operador/whatsapp");
  redirect("/operador/whatsapp?desconectado=1");
}

export async function removeWhatsAppSender(formData: FormData) {
  const context = await requireOperatorAction();
  const instance = String(formData.get("instance") ?? "");
  if (!instanceSchema.test(instance) || formData.get("confirm") !== "yes") redirect("/operador/whatsapp?erro=confirmar-remocao");
  const { data, error } = await context.client.rpc("operator_whatsapp_senders");
  const senders = (data ?? []) as SenderRow[];
  const sender = senders.find((row) => row.instance_name === instance);
  if (error || !sender) redirect("/operador/whatsapp?erro=instancia");
  if (!getEvolutionApiConfig()) redirect("/operador/whatsapp?erro=configuracao");
  try { await deleteEvolutionInstance(instance); }
  catch { redirect("/operador/whatsapp?erro=remocao"); }
  const { error: removeError } = await context.client.rpc("remove_operator_whatsapp_sender", { p_instance_name: instance });
  if (removeError) redirect("/operador/whatsapp?erro=remocao-registro");
  invalidateEvolutionSenderCache();
  revalidatePath("/operador/whatsapp");
  redirect("/operador/whatsapp?removido=1");
}

export async function makeWhatsAppSenderPrimary(formData: FormData) {
  const context = await requireOperatorAction();
  const instance = String(formData.get("instance") ?? "");
  if (!instanceSchema.test(instance)) redirect("/operador/whatsapp?erro=instancia");
  const { data: current, error } = await context.client.rpc("operator_whatsapp_senders");
  const senders = (current ?? []) as SenderRow[];
  if (error || !senders.some((sender) => sender.instance_name === instance)) redirect("/operador/whatsapp?erro=instancia");
  const { error: saveError } = await context.client.rpc("save_operator_whatsapp_sender", { p_instance_name: instance, p_priority: 1 });
  if (saveError) redirect("/operador/whatsapp?erro=remetentes");
  invalidateEvolutionSenderCache();
  revalidatePath("/operador/whatsapp");
  redirect("/operador/whatsapp?principal=1");
}
