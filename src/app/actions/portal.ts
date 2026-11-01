"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { logger } from "@/lib/logger";

export type PortalLinkState = { url?: string; emailed?: boolean; message?: string };

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]!);

function portalBase() {
  return (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");
}

/**
 * Store (own sale) or operator creates the customer link. The database checks access, revokes the
 * previous link and returns the token once; only its hash is stored. Optionally e-mails the customer.
 */
export async function createCustomerPortalLink(_previous: PortalLinkState, formData: FormData): Promise<PortalLinkState> {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !role) return { message: "Sua sessão terminou. Entre novamente." };
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success) return { message: "Venda inválida." };
  const { data: token, error } = await context.client.rpc("create_portal_link", { p_sale_id: saleId.data });
  if (error || typeof token !== "string") {
    return { message: error?.code === "22023" ? "Venda cancelada: não há link para o cliente." : "Não foi possível gerar o link agora." };
  }
  const url = `${portalBase()}/c/${token}`;
  revalidatePath(role === "operator" ? "/operador/solicitacoes/[id]" : "/loja/solicitacoes/[id]", "page");

  if (field(formData, "send_email") !== "yes") return { url };
  const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) return { url, emailed: false, message: "Link gerado, mas o envio de e-mail não está configurado." };
  // Customer read with the user session (RLS proves the sale belongs to this store or operator).
  const { data: sale } = await context.client.from("sales").select("application_id").eq("id", saleId.data).maybeSingle();
  const { data: application } = sale ? await context.client.from("applications").select("customer_id, protocol").eq("id", sale.application_id).maybeSingle() : { data: null };
  const { data: customer } = application ? await context.client.from("customers").select("full_name, email").eq("id", application.customer_id).maybeSingle() : { data: null };
  if (!customer?.email) return { url, emailed: false, message: "Link gerado, mas o cliente não tem e-mail cadastrado." };
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [customer.email],
        subject: "Seu carnê CredMaisPay",
        html: `<div style="font-family:Arial,sans-serif;color:#18202a;line-height:1.6;max-width:600px;margin:auto"><h2 style="color:#0867f2">Seu carnê CredMaisPay</h2><p>Olá, ${escapeHtml(customer.full_name.split(" ")[0] || "cliente")}.</p><p>Acompanhe as parcelas da sua compra (protocolo ${escapeHtml(application?.protocol ?? "")}), abra os boletos e veja a linha digitável pelo link abaixo:</p><p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 18px;border-radius:10px;background:#0867f2;color:#fff;text-decoration:none">Abrir meu carnê</a></p><p style="color:#6b7078;font-size:12px">Este link é pessoal. Não compartilhe.</p></div>`,
      }),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Portal link e-mail failed");
      return { url, emailed: false, message: "Link gerado, mas o e-mail não foi enviado. Copie e envie ao cliente." };
    }
    return { url, emailed: true };
  } catch {
    return { url, emailed: false, message: "Link gerado, mas o e-mail não foi enviado. Copie e envie ao cliente." };
  }
}

/** Revokes every active link of the sale (e.g. sent to the wrong person). */
export async function revokeCustomerPortalLinks(_previous: PortalLinkState, formData: FormData): Promise<PortalLinkState> {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  if (!context?.membership?.active || !role) return { message: "Sua sessão terminou. Entre novamente." };
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  if (!saleId.success) return { message: "Venda inválida." };
  const { error } = await context.client.rpc("revoke_portal_links", { p_sale_id: saleId.data });
  if (error) return { message: "Não foi possível revogar o link." };
  revalidatePath(role === "operator" ? "/operador/solicitacoes/[id]" : "/loja/solicitacoes/[id]", "page");
  return { message: "Link revogado. O endereço anterior deixou de funcionar." };
}
