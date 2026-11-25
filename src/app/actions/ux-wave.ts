"use server";

import { applicationListQuery, applicationReturnParam } from "@/lib/store/application-list-return";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { portalLinkCookieName, portalLinkTokenHash, rememberPortalLink } from "@/lib/billing/portal-link";
import { getAccessContext } from "@/lib/auth/access";
import { runDocumentPrecheck, type PrecheckOutcome } from "@/lib/ai/document-precheck";
import { ENTRY_METHODS, issueEntryCharge } from "@/lib/bank/entry-charge";
import { startEntryAuthorization } from "@/lib/bank/pix-automatic";
import { sendSaleLinks } from "@/lib/messages/welcome";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const portalBase = () => (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");

/** Active store member allowed to sell (role re-checked here; the database checks it again). */
async function sellerContext() {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) return null;
  if (!storeCan(context.membership, "vender")) return null;
  return { ...context, membership: context.membership };
}

/** AI pre-check of one attached document (advisory; called by the store page right after the upload). */
export async function precheckDocument(documentId: string): Promise<PrecheckOutcome> {
  if (!z.uuid().safeParse(documentId).success) return "not_allowed";
  const context = await sellerContext();
  if (!context) return "not_allowed";
  const outcome = await runDocumentPrecheck(context.client, documentId);
  return outcome;
}

/** Sale screen: Pix of the entry (same rules as the detail page), back to the sale screen. */
export async function createSaleEntryPix(formData: FormData) {
  const context = await sellerContext();
  if (!context || !storeCan(context.membership, "vendas_sensiveis")) redirect("/acesso-negado");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!saleId.success || !applicationId.success) redirect("/loja/solicitacoes");
  const { data: blocked, error: blockedError } = await context.client.rpc("store_billing_block", { p_store_id: null });
  if (blockedError || typeof blocked !== "boolean") redirect("/loja/mensalidade?erro=verificacao");
  if (blocked === true) redirect("/loja/mensalidade?bloqueado=1");
  const back = `/loja/solicitacoes/${applicationId.data}/venda`;
  const returnParam = applicationReturnParam(applicationListQuery(formData.get("voltar")));
  const method = ENTRY_METHODS.find((item) => item === field(formData, "method")) ?? "customer_pix";
  const result = field(formData, "method") === "pix_auto" ? await startEntryAuthorization(context.client, saleId.data) : await issueEntryCharge(context.client, saleId.data, method);
  revalidatePath(back);
  const query = [result === "created" || result === "active" ? "" : `erro=entrada-${result}`, returnParam].filter(Boolean).join("&");
  redirect(query ? `${back}?${query}` : back);
}

export type SaleLinksState = { url?: string; message?: string; sent?: boolean };

/** Sale screen: reuse the current link to send; creating a replacement requires explicit confirmation. */
export async function shareSaleLinks(_previous: SaleLinksState, formData: FormData): Promise<SaleLinksState> {
  const context = await sellerContext();
  if (!context) return { message: "Sua sessão terminou ou seu perfil não pode vender. Entre novamente." };
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success) return { message: "Venda inválida." };
  const send = field(formData, "send") === "whatsapp";
  const { data: sale } = await context.client.from("sales").select("application_id, entry_cents, entry_status, entry_pix_copy_paste, entry_charge_expires_at, entry_charge_method").eq("id", saleId.data).maybeSingle();
  if (!sale) return { message: "Não foi possível carregar esta venda." };
  const { data: activeLink, error: linkError } = await context.client.from("customer_portal_links").select("token_hash")
    .eq("sale_id", saleId.data).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (linkError) return { message: "Não foi possível confirmar o link ativo. Atualize a tela e tente novamente." };
  const cookieStore = await cookies();
  const savedToken = cookieStore.get(portalLinkCookieName(sale.application_id))?.value;
  const savedHash = portalLinkTokenHash(savedToken);
  let token = savedHash && savedHash === activeLink?.token_hash && field(formData, "replace") !== "yes" ? savedToken : undefined;
  if (!token && activeLink && field(formData, "replace") !== "yes") {
    return { message: send ? "Já existe um link ativo em outro acesso. Atualize a tela; para substituí-lo, confirme antes." : "Marque a confirmação para substituir o link ativo e gerar outro QR." };
  }
  if (send) {
    // Check the rate limit before creating a link, but after confirming this send can proceed.
    const { error } = await context.client.rpc("record_sale_links_sent", { p_sale_id: saleId.data, p_channels: ["whatsapp", "email"] });
    if (error) return { message: error.message?.includes("limite_envio") ? "Você já tentou enviar 3 vezes nos últimos 10 minutos. Aguarde um pouco." : "Não foi possível enviar para esta venda." };
  }
  if (!token) {
    const { data, error } = await context.client.rpc("create_portal_link", { p_sale_id: saleId.data });
    if (error || typeof data !== "string") return { message: error?.code === "55P03" ? "Outro pedido gerou o link agora. Atualize a tela antes de solicitar outro." : error?.code === "22023" ? "Venda cancelada: não há link para o cliente." : "Não foi possível gerar o link agora." };
    token = data;
  }
  await rememberPortalLink(sale.application_id, token);
  const url = `${portalBase()}/c/${token}`;
  if (!send) return { url };
  // Only a customer Pix goes in the message; a card link or the store's own Pix is not for the customer to copy.
  const pixActive = sale?.entry_status === "pending" && (sale.entry_charge_method ?? "customer_pix") === "customer_pix" && sale.entry_pix_copy_paste && sale.entry_charge_expires_at && Date.parse(sale.entry_charge_expires_at) > Date.now();
  const result = await sendSaleLinks(context.client, saleId.data, url, portalBase(), pixActive ? { cents: Number(sale.entry_cents), pix: sale.entry_pix_copy_paste! } : null);
  const label = (name: string, status: string) => `${name}: ${status === "accepted" ? "provedor aceitou" : status === "unknown" ? "sem confirmação" : status === "failed" ? "não enviado" : "sem contato cadastrado"}`;
  const details = [label("WhatsApp", result.whatsapp), label("E-mail", result.email)].join(" · ");
  const accepted = result.whatsapp === "accepted" || result.email === "accepted";
  return { url, sent: accepted, message: `${accepted ? `Link aceito por ${[result.whatsapp === "accepted" ? "WhatsApp" : null, result.email === "accepted" ? "e-mail" : null].filter(Boolean).join(" e ")}` : "Link gerado, mas nenhum canal confirmou o envio"}${pixActive ? " com o Pix da entrada" : ""}. ${details}.` };
}

/** Store: low-balance alert threshold of the consultation balance (R$ 0 turns the alert off). */
export async function saveLowBalanceAlert(formData: FormData) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !(role === "store_admin" || role === "store_staff")) redirect("/entrar");
  const cents = parseMoneyCents(field(formData, "threshold"));
  if (!Number.isInteger(cents) || cents < 0 || cents > 1_000_000) redirect("/loja/consultas?erro=alerta");
  const { error } = await context.client.rpc("set_store_credit_alert", { p_cents: cents });
  if (error) redirect("/loja/consultas?erro=alerta");
  revalidatePath("/loja/consultas");
  redirect("/loja/consultas?alerta=1");
}

const bundleItems = z.array(z.string().regex(/^[a-z0-9_]{2,60}$/)).max(15);

/** Admin: items of the "Análise rápida" and "Completa" bundles offered to the stores. */
export async function saveBureauBundles(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership.operator_role ?? "admin", "admin")) redirect("/operador/fila?sem-permissao=1");
  const quick = bundleItems.safeParse(formData.getAll("quick"));
  const full = bundleItems.safeParse(formData.getAll("full"));
  if (!quick.success || !full.success) redirect("/operador/configuracoes/consultas?erro=bureau");
  const { error } = await context.client.rpc("set_bureau_bundles", { p_quick: quick.data, p_full: full.data });
  if (error) redirect("/operador/configuracoes/consultas?erro=bureau");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/consultas?bureau=1");
}
