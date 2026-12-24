"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { effectiveDueOn, lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import { collectionNoticeContact } from "@/lib/messages/collection-contact";
import { operatorCan } from "@/lib/operator/permissions";

type Context = NonNullable<Awaited<ReturnType<typeof getAccessContext>>>;
const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
const day = (iso: string) => iso.split("-").reverse().join("/");
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
const back = (value: string) => /^\/operador(\/[A-Za-z0-9_/?=&%.#+*-]*)?$/.test(value) ? value : "/operador/cobranca-hoje";
const withParam = (path: string, param: string) => { const [base, hash] = path.split("#"); return `${base}${base.includes("?") ? "&" : "?"}${param}${hash ? `#${hash}` : ""}`; };

/**
 * Sends the overdue installments of one sale to the customer right now (WhatsApp when the instance is
 * connected, e-mail when configured), with the updated amount and the boletos, and records the contact.
 */
async function sendOne(context: Context, saleId: string, requested: string[]) {
  let channels = requested;
  const client = context.client;
  const { data: sale } = await client.from("sales").select("id, application_id, store_id, status, late_fee_bps, late_interest_monthly_bps").eq("id", saleId).maybeSingle();
  if (!sale || sale.status !== "active") return { ok: false, reason: "venda inativa" };
  const [{ data: application }, { data: items }, { data: store }, { data: policyRow, error: policyError }] = await Promise.all([
    client.from("applications").select("protocol, customer_id").eq("id", sale.application_id).maybeSingle(),
    client.from("installments").select("installment_number, due_on, amount_cents").eq("sale_id", saleId).not("status", "in", "(paid,cancelled)").is("agreement_id", null).lt("due_on", today()).order("due_on"),
    client.from("stores").select("name").eq("id", sale.store_id).maybeSingle(),
    client.rpc("collection_policy_calendar"),
  ]);
  if (!application || !items?.length) return { ok: false, reason: "sem parcela vencida" };
  if (!policyRow || policyError) return { ok: false, reason: "calendário de cobrança indisponível" };
  const { data: customer } = await client.from("customers").select("full_name, phone, email, cpf").eq("id", application.customer_id).maybeSingle();
  if (!customer) return { ok: false, reason: "cliente não encontrado" };
  const policy = readCollectionPolicy(policyRow, sale);
  const overdue = items.filter((item) => effectiveDueOn(item.due_on, policy) < today());
  if (!overdue.length) return { ok: false, reason: "sem parcela vencida" };
  // Good practice: only between 8h and 20h (Brasília), respecting "do not contact" requests.
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: "America/Sao_Paulo" }).format(new Date()));
  if (hour < 8 || hour >= 20) return { ok: false, reason: "fora do horário permitido para cobrança (8h às 20h)" };
  const { data: optouts, error: optoutError } = await client.from("contact_optouts").select("channel").eq("cpf", customer.cpf);
  if (optoutError) return { ok: false, reason: "preferências de contato indisponíveis" };
  const blocked = new Set((optouts ?? []).map((row) => row.channel));
  channels = channels.filter((channel) => !blocked.has("all") && !blocked.has(channel));
  if (!channels.length) return { ok: false, reason: "cliente pediu para não ser contatado por este canal" };
  // Reserve the send first: another operator or a second click on the same sale/channel/day gets nothing and sends nothing.
  const { data: claimed, error: claimError } = await client.rpc("claim_collection_send", { p_sale_id: saleId, p_channels: channels });
  if (claimError) return { ok: false, reason: "não foi possível reservar o envio" };
  channels = (claimed ?? []) as string[];
  if (!channels.length) return { ok: false, reason: "cobrança já enviada hoje para este cliente" };
  const lines = overdue.map((item) => {
    const updated = Number(item.amount_cents) + lateChargesCents(Number(item.amount_cents), item.due_on, today(), policy);
    return { ...item, updated };
  });
  const total = lines.reduce((sum, item) => sum + item.updated, 0);
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const { data: paymentToken } = base ? await client.rpc("issue_collection_payment_link", { p_sale_id: saleId }) : { data: null };
  const paymentUrl = paymentToken ? `${base}/pagar/${paymentToken}` : `${base}/cliente`;
  const first = customer.full_name.split(" ")[0];
  const detail = lines.map((item) => `• Parcela ${item.installment_number} — venceu ${day(effectiveDueOn(item.due_on, policy))} — ${money(item.updated)} hoje`).join("\n\n");
  const { footer } = await collectionNoticeContact(client);
  const text = `Olá, ${first}! Aqui é a CredCompras, sobre o seu crediário na ${store?.name ?? "loja"} (protocolo ${application.protocol}).\n\nConsta${lines.length > 1 ? "m" : ""} ${lines.length} parcela${lines.length > 1 ? "s" : ""} em aberto, total atualizado hoje de ${money(total)}:\n\n${detail}\n\nConsulte as opções e os recibos desta compra: ${paymentUrl}\n\nSe já pagou, desconsidere. Para negociar, abra Atendimento no app da CredCompras.\n\n${footer}`;
  const emailText = `Olá, ${first}.\n\nConsta${lines.length > 1 ? "m" : ""} ${lines.length} parcela${lines.length > 1 ? "s" : ""} em aberto do seu crediário na ${store?.name ?? "loja"} (protocolo ${application.protocol}), total atualizado hoje de ${money(total)}.\n\n${detail}\n\nConsulte as opções e os recibos desta compra: ${paymentUrl}\n\nSe já pagou, desconsidere. Para negociar, abra Atendimento no app da CredCompras.\n\n${footer}`;
  const sent = await sendCustomerMessageDelivery({
    phone: channels.includes("whatsapp") ? customer.phone : null, email: channels.includes("email") ? customer.email : null,
    whatsappText: text, emailSubject: `Parcela em aberto — protocolo ${application.protocol}`, emailText,
    emailTitle: "Parcela em aberto", emailButton: "Ver pagamentos e recibos", emailTone: "warn",
    idempotencyKey: `credmaispay-cobranca-${saleId}-${today()}-${channels.join("-")}`,
  });
  const status = (channel: string) => channel === "whatsapp" ? sent.whatsapp : channel === "email" ? sent.email : "skipped";
  const used = channels.filter((channel) => status(channel) === "accepted");
  const notSent = channels.filter((channel) => status(channel) === "failed" || status(channel) === "skipped");
  const uncertain = channels.filter((channel) => status(channel) === "unknown");
  if (notSent.length) await client.rpc("release_collection_send", { p_sale_id: saleId, p_channels: notSent });
  for (const channel of used) {
    await client.rpc("record_collection_contact", { p_sale_id: saleId, p_installment_id: null, p_channel: channel, p_outcome: "other", p_promised_on: null, p_note: `Cobrança enviada pelo sistema: ${lines.length} parcela(s), ${money(total)}.` });
  }
  const reason = [...used, ...(uncertain.length ? [`resultado incerto em ${uncertain.join(" e ")}; nova tentativa bloqueada hoje`] : [])].join(" e ");
  return { ok: used.length > 0, reason: reason || "nenhum canal disponível (WhatsApp desconectado ou e-mail não configurado/sem e-mail)" };
}

async function operator() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  // Collection messages go to customers: finance or admin, checked before anything is sent.
  if (!operatorCan(context.membership.operator_role, "finance")) redirect("/operador/cobranca-hoje?cobranca=permissao");
  return context;
}

const channelsOf = (formData: FormData) => formData.getAll("channel").map(String).filter((channel) => channel === "whatsapp" || channel === "email");

export async function sendCollectionNow(formData: FormData) {
  const context = await operator();
  const saleId = z.uuid().safeParse(String(formData.get("sale_id") ?? ""));
  const path = back(String(formData.get("return_to") ?? ""));
  const channels = channelsOf(formData);
  if (!saleId.success || !channels.length) redirect(withParam(path, "cobranca=erro"));
  const result = await sendOne(context, saleId.data, channels);
  revalidatePath("/operador/cobranca-hoje");
  redirect(withParam(path, result.ok ? `cobranca=enviada&via=${encodeURIComponent(result.reason)}` : `cobranca=falhou&motivo=${encodeURIComponent(result.reason)}`));
}

/** Sends to everyone in today's collection list not contacted today (up to 40 per click). */
export async function sendCollectionToAll(formData: FormData) {
  const context = await operator();
  const channels = channelsOf(formData);
  const path = back(String(formData.get("return_to") ?? ""));
  if (!channels.length) redirect(withParam(path, "cobranca=erro"));
  const { data, error } = await context.client.rpc("collection_queue_today");
  if (error) redirect(withParam(path, "cobranca=falhou&motivo=indisponivel"));
  const startOfDay = new Date(`${today()}T00:00:00-03:00`).getTime();
  const targets = ((data ?? []) as { sale_id: string; last_contact_at: string | null }[])
    .filter((row) => !row.last_contact_at || Date.parse(row.last_contact_at) < startOfDay).slice(0, 40);
  let ok = 0;
  for (const row of targets) if ((await sendOne(context, row.sale_id, channels)).ok) ok++;
  revalidatePath("/operador/cobranca-hoje");
  redirect(withParam(path, `cobranca=lote&enviadas=${ok}&total=${targets.length}`));
}
