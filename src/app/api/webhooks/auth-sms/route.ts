import { fetchProvider } from "@/lib/provider-observability";
import { after, NextResponse } from "next/server";
import { emailLayout } from "@/lib/email/layout";
import { logger } from "@/lib/logger";
import { validAuthHookSignature } from "@/lib/security/auth-hook";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendTextWithFallback, toWhatsAppNumber } from "@/lib/whatsapp/evolution";
import { BodyTooLargeError, readBoundedText } from "@/lib/http/bounded-body";
import { settleWithin } from "@/lib/http/settle-within.mjs";

// Supabase Auth drops the hook after 5 s and discards the code, so a slower e-mail is confirmed early and goes on.
const HOOK_ANSWER_MS = 2_500;

const fail = (status: number, message: string) => NextResponse.json({ error: { http_code: status, message } }, { status });

/**
 * Send SMS hook of Supabase Auth, used only for the two-step verification code of a phone factor. The code goes by
 * WhatsApp to the factor phone, or by e-mail to the account address, as the person chose. Without a phone factor
 * nothing is sent, so the hook cannot be used to message arbitrary numbers.
 */
export async function POST(request: Request) {
  const startedAt = Date.now();
  let body: string;
  try { body = await readBoundedText(request, 20_000); }
  catch (error) { return fail(error instanceof BodyTooLargeError ? 413 : 400, "invalid body"); }
  if (!validAuthHookSignature(process.env.AUTH_SMS_HOOK_SECRET, request.headers, body)) return fail(401, "invalid signature");
  let payload: { user?: { id?: string; email?: string }; sms?: { otp?: string } };
  try { payload = JSON.parse(body); } catch { return fail(400, "invalid body"); }
  const userId = payload.user?.id, otp = payload.sms?.otp;
  if (!userId || !otp || !/^\d{6}$/.test(otp)) return fail(400, "invalid payload");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail(503, "unavailable");
  const { data } = await admin.rpc("mfa_message_target", { p_user: userId });
  const target = (data as { phone: string; channel: string }[] | null)?.[0];
  if (!target) return fail(403, "no phone factor");
  const text = `CredMaisPay: seu código de verificação é ${otp}. Ele vale 5 minutos. Não compartilhe com ninguém.`;

  if (target.channel === "email") {
    const apiKey = process.env.RESEND_API_KEY, from = process.env.RESEND_FROM_EMAIL, to = payload.user?.email;
    if (!apiKey || !from || !to) return fail(503, "email unavailable");
    const html = emailLayout({ title: "Código de verificação", preheader: `Seu código é ${otp}`, code: otp, paragraphs: ["Use este código para concluir a entrada no CredMaisPay. Ele vale 5 minutos."], note: "Se não foi você que tentou entrar, troque sua senha." });
    const send = () => fetchProvider("resend", "https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `two-step/${request.headers.get("webhook-id")}` },
      body: JSON.stringify({ from, to: [to], subject: `Código de verificação: ${otp}`, html, text }),
    });
    const deliver = async () => {
      // No answer at all (dropped connection): one more attempt; the key keeps it from sending twice.
      const response = await send().catch(send).catch((error: unknown) => {
        logger.warn({ reason: error instanceof Error ? error.name : "unknown" }, "Two-step code e-mail unreachable");
        return null;
      });
      if (!response?.ok) logger.warn({ status: response?.status }, "Two-step code e-mail failed");
      return response?.ok === true;
    };
    const delivery = deliver();
    after(() => delivery);
    const sent = await settleWithin(delivery, HOOK_ANSWER_MS - (Date.now() - startedAt));
    return sent === false ? fail(502, "email failed") : NextResponse.json({});
  }

  const number = toWhatsAppNumber(target.phone);
  if (!number) return fail(503, "whatsapp unavailable");
  if (await sendTextWithFallback(number, text) !== "accepted") { logger.warn({}, "Two-step code WhatsApp failed"); return fail(502, "whatsapp failed"); }
  return NextResponse.json({});
}
