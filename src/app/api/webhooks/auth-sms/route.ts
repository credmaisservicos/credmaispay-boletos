import { NextResponse } from "next/server";
import { emailLayout } from "@/lib/email/layout";
import { logger } from "@/lib/logger";
import { validAuthHookSignature } from "@/lib/security/auth-hook";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getEvolutionConfig, sendText, toWhatsAppNumber } from "@/lib/whatsapp/evolution";

const fail = (status: number, message: string) => NextResponse.json({ error: { http_code: status, message } }, { status });

/**
 * Send SMS hook of Supabase Auth, used only for the two-step verification code of a phone factor. The code goes by
 * WhatsApp to the factor phone, or by e-mail to the account address, as the person chose. Without a phone factor
 * nothing is sent, so the hook cannot be used to message arbitrary numbers.
 */
export async function POST(request: Request) {
  const body = await request.text();
  if (body.length > 20_000 || !validAuthHookSignature(process.env.AUTH_SMS_HOOK_SECRET, request.headers, body)) return fail(401, "invalid signature");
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
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject: `Código de verificação: ${otp}`, html, text }),
    }).catch(() => null);
    if (!response?.ok) { logger.warn({ status: response?.status }, "Two-step code e-mail failed"); return fail(502, "email failed"); }
    return NextResponse.json({});
  }

  const config = getEvolutionConfig(), number = toWhatsAppNumber(target.phone);
  if (!config || !number) return fail(503, "whatsapp unavailable");
  try { await sendText(config, number, text); } catch { logger.warn({}, "Two-step code WhatsApp failed"); return fail(502, "whatsapp failed"); }
  return NextResponse.json({});
}
