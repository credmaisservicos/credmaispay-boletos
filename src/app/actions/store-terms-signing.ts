"use server";

import { randomInt, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { storeTermsCodeHash } from "@/lib/contracts/store-terms-signing";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const codeSchema = z.string().trim().regex(/^\d{6}$/);
const stateSchema = z.object({ id: z.uuid(), accepted: z.boolean(), challenge_id: z.uuid().nullable() });
const recipientSchema = z.object({ id: z.uuid(), email: z.email(), phone: z.string().regex(/^\d{10,11}$/) });
type SigningState = { message?: string; success?: boolean; challenge?: string | null };
const unavailable = { message: "O aceite está indisponível para esta unidade ou a versão mudou. Atualize a página antes de tentar novamente." };
const activeChallengeMessage = "Os códigos já enviados estão vinculados a este pedido. Se precisar de novos códigos, consulte novamente após 10 minutos.";

async function signingAccess() {
  const context = await requireRole(["store_admin"]);
  if (await isPreviewMode()) return null;
  const { data, error } = await context.client.rpc("store_terms_signing_context");
  const offer = stateSchema.safeParse(data);
  if (error || !offer.success) return null;
  return { ...context, offer: offer.data };
}

export async function requestStoreTermsCodes(previous: SigningState, form: FormData): Promise<SigningState> {
  const access = await signingAccess();
  const retry = { challenge: previous.challenge };
  if (!access || access.offer.accepted || form.get("offer") !== access.offer.id) return { ...retry, ...unavailable };
  if (form.get("intent") === "status") {
    const challenge = access.offer.challenge_id;
    return { success: true, challenge, message: challenge ? activeChallengeMessage : "Confirme a declaração abaixo para solicitar um novo envio." };
  }
  if (form.get("authority") !== "yes") return { ...retry, message: "Confirme a declaração de poderes e a leitura dos documentos." };
  if (access.offer.challenge_id) return { success: true, challenge: access.offer.challenge_id, message: activeChallengeMessage };

  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY;
  const admin = createSupabaseAdminClient();
  if (!secret || !admin) return { ...retry, ...unavailable };
  const id = randomUUID();
  const phoneCode = String(randomInt(100000, 1000000));
  let emailCode = String(randomInt(100000, 1000000));
  while (emailCode === phoneCode) emailCode = String(randomInt(100000, 1000000));
  const { data, error } = await admin.rpc("begin_store_terms_signing", {
    p_offer: access.offer.id, p_actor: access.user.id, p_id: id,
    p_phone_hash: storeTermsCodeHash(secret, id, "phone", phoneCode),
    p_email_hash: storeTermsCodeHash(secret, id, "email", emailCode),
  });
  const recipient = recipientSchema.safeParse(data);
  if (error || !recipient.success || recipient.data.id !== id) return { ...retry, message: "Não foi possível iniciar outro envio. Atualize a página ou aguarde os códigos anteriores expirarem." };

  const [phone, email] = await Promise.allSettled([
    sendCustomerMessage({ phone: recipient.data.phone, whatsappText: `CredMaisPay: código ${phoneCode} para o aceite do contrato da loja. Válido por 10 minutos. Não compartilhe com atendentes.`,
      emailSubject: "", emailText: "", idempotencyKey: `store-terms-${id}-phone` }),
    sendCustomerMessage({ email: recipient.data.email, emailSubject: "Código de aceite do contrato da loja", emailTitle: "Aceite do contrato da loja",
      whatsappText: "", emailText: `Seu código de e-mail é ${emailCode}. Válido por 10 minutos. Não compartilhe com atendentes.`, emailCode,
      idempotencyKey: `store-terms-${id}-email` }),
  ]);
  const success = phone.status === "fulfilled" && phone.value.whatsapp && email.status === "fulfilled" && email.value.email;
  return { challenge: id, success, message: success ? "Envios aceitos. Informe o código do celular e o do e-mail em até 10 minutos."
    : "Um dos envios ainda está sem confirmação. Os códigos podem chegar nesse intervalo. Aguarde a validade terminar antes de pedir novos códigos." };
}

export async function confirmStoreTermsCodes(_previous: SigningState, form: FormData): Promise<SigningState> {
  const access = await signingAccess();
  if (!access || form.get("offer") !== access.offer.id) return unavailable;
  if (access.offer.accepted) redirect("/loja/contratos");
  const id = z.uuid().safeParse(form.get("challenge"));
  const phone = codeSchema.safeParse(form.get("phone_code"));
  const email = codeSchema.safeParse(form.get("email_code"));
  if (!id.success || !phone.success || !email.success) return { message: "Informe os dois códigos de seis números." };
  const [requestHeaders, session] = await Promise.all([headers(), access.client.auth.getClaims()]);
  const ip = requestHeaders.get("cf-connecting-ip") ?? "";
  const aal = session.data?.claims.aal;
  if (!isIP(ip) || session.error || (aal !== "aal1" && aal !== "aal2")) return unavailable;
  const secret = process.env.CRON_SECRET || process.env.SUPABASE_SECRET_KEY;
  const admin = createSupabaseAdminClient();
  if (!secret || !admin) return unavailable;
  const { data, error } = await admin.rpc("finish_store_terms_signing", {
    p_offer: access.offer.id, p_actor: access.user.id, p_id: id.data,
    p_phone_hash: storeTermsCodeHash(secret, id.data, "phone", phone.data),
    p_email_hash: storeTermsCodeHash(secret, id.data, "email", email.data),
    p_ip: ip, p_user_agent: (requestHeaders.get("user-agent") ?? "").slice(0, 512), p_aal: aal,
  });
  if (error) return unavailable;
  if (data === "accepted") redirect("/loja/contratos?aceito=1");
  if (data === "wrong_code") return { message: "Os códigos não conferem. Confira os dois canais." };
  if (data === "expired" || data === "locked") return { message: "O código expirou ou atingiu o limite de tentativas. Consulte a disponibilidade de novos códigos." };
  return unavailable;
}
