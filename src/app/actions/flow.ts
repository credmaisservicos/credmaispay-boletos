"use server";

import { createHmac, randomInt } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { usableCustomerEmail } from "@/lib/customer/email";
import { storeCan } from "@/lib/store/permissions";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { parseMoneyCents } from "@/lib/ui/money";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item.trim() : "";
};

// Settings -------------------------------------------------------------------------------------------

export async function saveApprovalValidity(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || context.membership.operator_role !== "admin") redirect("/acesso-negado");
  const days = Number(field(formData, "approval_valid_days"));
  if (!Number.isInteger(days) || days < 1 || days > 30) redirect("/operador/configuracoes/validade?erro=validade");
  await requireFreshMfa(context.client, "/operador/configuracoes/validade");
  const { error } = await context.client.rpc("set_approval_validity", { p_days: days });
  if (error) redirect("/operador/configuracoes/validade?erro=validade");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/validade?validade=1");
}

export async function saveAutoApproval(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || context.membership.operator_role !== "admin") redirect("/acesso-negado");
  const maxCents = parseMoneyCents(field(formData, "auto_max_reais"));
  const minPaid = Number(field(formData, "auto_min_paid"));
  if (!Number.isSafeInteger(maxCents) || maxCents > 10_000_000 || !Number.isInteger(minPaid) || minPaid < 1 || minPaid > 100) redirect("/operador/configuracoes/aprovacao-automatica?erro=automatica");
  await requireFreshMfa(context.client, "/operador/configuracoes/aprovacao-automatica");
  const { data, error } = await context.client.rpc("set_auto_approval", { p_enabled: formData.get("auto_enabled") === "on", p_max_cents: maxCents, p_min_paid: minPaid });
  if (error) redirect("/operador/configuracoes/aprovacao-automatica?erro=automatica");
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/aprovacao-automatica?automatica=1");
}

export async function saveCreditSecondReviewThreshold(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || context.membership.operator_role !== "admin") redirect("/acesso-negado");
  const back = "/operador/configuracoes/aprovacao-automatica";
  const value = field(formData, "second_review_reais");
  const cents = parseMoneyCents(value);
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(value) || !Number.isSafeInteger(cents) || cents < 0 || cents > 100_000_000) {
    redirect(`${back}?erro=revisao2#revisao2`);
  }
  await requireFreshMfa(context.client, back);
  const { error } = await context.client.rpc("set_credit_second_review_threshold", { p_cents: cents });
  if (error) redirect(`${back}?erro=revisao2#revisao2`);
  revalidatePath(back);
  redirect(`${back}?revisao2=1#revisao2`);
}

// Phone upload session (QR code) -----------------------------------------------------------------------

export async function createUploadSession(): Promise<{ ok: boolean; url?: string; sessionId?: string; message?: string }> {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role)) return { ok: false, message: "Sessão expirada." };
  const { data, error } = await context.client.rpc("create_upload_session");
  if (error || !data?.token) return { ok: false, message: error?.code === "54000" ? "Muitos QR codes na última hora. Aguarde um pouco." : "Não foi possível gerar o QR code." };
  const base = (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");
  return { ok: true, url: `${base}/enviar/${data.token}`, sessionId: data.id };
}

// Customer verification by code ------------------------------------------------------------------------

/** Code hash bound to the application with a server secret (the browser never sees or chooses it). */
function codeHash(applicationId: string, code: string) {
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY;
  // Never hash with an empty key: a missing secret must stop the verification instead of making codes guessable offline.
  if (!secret) throw new Error("Customer verification secret is not configured");
  return createHmac("sha256", secret).update(`${applicationId}:${code}`).digest("hex");
}

async function storeApplication(applicationId: string) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff", "operator"].includes(context.membership.role)) redirect("/acesso-negado");
  // Selling steps need the "propostas_complementar" staff profile (the page hides them; this is the real check).
  if (context.membership?.role !== "operator" && !storeCan(context.membership!, "propostas_complementar")) redirect("/acesso-negado");
  const id = z.uuid().safeParse(applicationId);
  if (!id.success) redirect("/inicio");
  // Access proven with the user session (RLS): only the store of the application or an operator reads it.
  const { data: application } = await context.client.from("applications").select("id, status, customer_id").eq("id", id.data).maybeSingle();
  const back = context.membership.role === "operator" ? `/operador/solicitacoes/${id.data}` : `/loja/solicitacoes/${id.data}`;
  if (!application) redirect(back);
  const { data: customer } = await context.client.from("customers").select("full_name, phone, email").eq("id", application.customer_id).maybeSingle();
  return { context, application, customer, back };
}

export async function sendVerificationCode(formData: FormData) {
  const { context, application, customer, back } = await storeApplication(field(formData, "application_id"));
  if (!customer || !["approved", "sale_completed"].includes(application.status)) redirect(`${back}?erro=verificacao#verificacao`);
  const admin = createSupabaseAdminClient();
  if (!admin) redirect(`${back}?erro=verificacao#verificacao`);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const phoneDigits = customer.phone.replace(/\D/g, "");
  const email = usableCustomerEmail(customer.email);
  const hint = `celular final ${phoneDigits.slice(-4)}${email ? ` e e-mail ${email.replace(/^(.).*(@.*)$/, "$1***$2")}` : ""}`;
  // Admin key only after the session check above: the code row must not be writable by the browser.
  const { error } = await admin.rpc("start_customer_verification", { p_application_id: application.id, p_channel: "whatsapp", p_hint: hint, p_code_hash: codeHash(application.id, code), p_user_id: context.user.id });
  if (error) redirect(`${back}?erro=${error.code === "54000" ? "verificacao-limite" : "verificacao"}#verificacao`);
  const text = `CredMaisPay: seu código de confirmação é ${code}. Informe ao atendente da loja. Válido por 15 minutos. Se você não está fazendo uma compra, ignore.`;
  const sent = await sendCustomerMessage({ phone: customer.phone, email, whatsappText: text, emailSubject: "Seu código de confirmação CredMaisPay", emailText: "Informe o código abaixo ao atendente da loja para confirmar a sua compra no crediário. Ele vale por 15 minutos.", emailTitle: "Confirme sua compra", emailCode: code, emailNote: "Se você não está fazendo uma compra, ignore este e-mail.", idempotencyKey: `credmaispay-verify-${application.id}-${Date.now()}` });
  if (!sent.whatsapp && !sent.email) redirect(`${back}?erro=verificacao-envio#verificacao`);
  redirect(`${back}?codigo=${sent.whatsapp ? "whatsapp" : "email"}#verificacao`);
}

export async function confirmVerificationCode(formData: FormData) {
  const { context, application, back } = await storeApplication(field(formData, "application_id"));
  const code = field(formData, "code").replace(/\D/g, "");
  if (!/^\d{6}$/.test(code)) redirect(`${back}?erro=codigo#verificacao`);
  const admin = createSupabaseAdminClient();
  if (!admin) redirect(`${back}?erro=verificacao#verificacao`);
  const { data } = await admin.rpc("confirm_customer_verification", { p_application_id: application.id, p_code_hash: codeHash(application.id, code), p_user_id: context.user.id });
  revalidatePath(back);
  redirect(data === "verified" ? `${back}?verificado=1#verificacao` : `${back}?erro=${data === "expired" ? "codigo-expirado" : data === "locked" ? "codigo-bloqueado" : "codigo"}#verificacao`);
}
