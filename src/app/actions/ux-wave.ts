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
import { storeCan, type StoreCapability } from "@/lib/store/permissions";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const portalBase = () => (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");

/** Active store member with the capability needed for this action. */
async function storeContext(capability: StoreCapability) {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !context.membership.store_id || !(role === "store_admin" || role === "store_staff")) return null;
  if (!storeCan(context.membership, capability)) return null;
  return { ...context, membership: context.membership };
}

/** AI pre-check of one attached document (advisory; called by the store page right after the upload). */
export async function precheckDocument(documentId: string): Promise<PrecheckOutcome> {
  if (!z.uuid().safeParse(documentId).success) return "not_allowed";
  const context = await storeContext("propostas_complementar");
  if (!context) return "not_allowed";
  const outcome = await runDocumentPrecheck(context.client, documentId);
  return outcome;
}

/** Sale screen: Pix of the entry (same rules as the detail page), back to the sale screen. */
export async function createSaleEntryPix(formData: FormData) {
  const context = await storeContext("vendas_concluir");
  if (!context) redirect("/acesso-negado");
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
  const context = await storeContext("propostas_aceite");
  if (!context) return { message: "Sua sessão terminou ou seu perfil não pode enviar o link de aceite." };
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success) return { message: "Venda inválida." };
  const channel = field(formData, "send");
  if (channel !== "qr" && channel !== "whatsapp" && channel !== "email") return { message: "Escolha como compartilhar o link de aceite." };
  const base = portalBase();
  if (!base) return { message: "O endereço do portal do cliente ainda não foi configurado." };
  const { data: blocked, error: billingError } = await context.client.rpc("store_billing_block", { p_store_id: null });
  if (billingError || typeof blocked !== "boolean") return { message: "Não foi possível verificar o acesso da loja. Atualize a tela e tente novamente." };
  if (blocked) return { message: "A unidade está com acesso bloqueado. Consulte a mensalidade antes de enviar o link." };
  const { data: sale, error: saleError } = await context.client.from("sales")
    .select("application_id, sale_contracts!inner(status)").eq("id", saleId.data)
    .eq("status", "active").eq("sale_contracts.status", "pending").maybeSingle();
  if (saleError) return { message: "Não foi possível carregar esta venda. Atualize a tela e tente novamente." };
  if (!sale) return { message: "O link de aceite está disponível para vendas ativas com contrato pendente." };
  const { data: activeLink, error: linkError } = await context.client.from("customer_portal_links").select("token_hash")
    .eq("sale_id", saleId.data).is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (linkError) return { message: "Não foi possível confirmar o link ativo. Atualize a tela e tente novamente." };
  const cookieStore = await cookies();
  const savedToken = cookieStore.get(portalLinkCookieName(sale.application_id))?.value;
  const savedHash = portalLinkTokenHash(savedToken);
  const replace = field(formData, "replace") === "yes";
  let token = savedHash && savedHash === activeLink?.token_hash && !replace ? savedToken : undefined;
  if (!token && activeLink && !replace) {
    return { message: "Já existe um link ativo em outro acesso. Atualize a tela ou confirme a substituição." };
  }
  if (channel !== "qr") {
    // Check the rate limit before creating a link, but after confirming this send can proceed.
    const { error } = await context.client.rpc("record_sale_links_sent", { p_sale_id: saleId.data, p_channels: [channel] });
    if (error) return { url: token ? `${base}/c/${token}` : undefined, message: error.message?.includes("limite_envio") ? "Você já tentou enviar 3 vezes nos últimos 10 minutos. Aguarde um pouco." : "Não foi possível enviar para esta venda." };
  }
  if (!token) {
    const { data, error } = await context.client.rpc("create_portal_link", { p_sale_id: saleId.data });
    if (error || typeof data !== "string") return { message: error?.code === "55P03" ? "Outro pedido gerou o link agora. Atualize a tela antes de solicitar outro." : error?.code === "22023" ? "Venda cancelada: não há link para o cliente." : "Não foi possível gerar o link agora." };
    token = data;
  }
  await rememberPortalLink(sale.application_id, token);
  const url = `${base}/c/${token}`;
  if (channel === "qr") return { url };
  const result = await sendSaleLinks(context.client, saleId.data, url, base, channel);
  const label = channel === "whatsapp" ? "WhatsApp" : "e-mail";
  const message = {
    accepted: `O provedor aceitou o envio por ${label}. Isso não confirma a entrega da mensagem nem a assinatura do contrato.`,
    unknown: `O envio por ${label} ficou sem confirmação. Confira com o cliente antes de reenviar.`,
    failed: `O link foi gerado, mas o envio por ${label} falhou.`,
    skipped: `A venda não tem ${label} cadastrado para este cliente.`,
  }[result];
  return { url, sent: result === "accepted", message };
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
  if (!operatorCan(context.membership.operator_role, "admin")) redirect("/operador/fila?sem-permissao=1");
  const quick = bundleItems.safeParse(formData.getAll("quick"));
  const full = bundleItems.safeParse(formData.getAll("full"));
  if (!quick.success || !full.success) redirect("/operador/configuracoes/consultas?erro=bureau");
  const { error } = await context.client.rpc("set_bureau_bundles", { p_quick: quick.data, p_full: full.data });
  if (error) redirect("/operador/configuracoes/consultas?erro=bureau");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/consultas?bureau=1");
}
