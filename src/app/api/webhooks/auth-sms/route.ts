import { after, NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { validAuthHookSignature } from "@/lib/security/auth-hook";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendTextWithFallback, toWhatsAppNumber } from "@/lib/whatsapp/evolution";
import { BodyTooLargeError, readBoundedText } from "@/lib/http/bounded-body";
import { settleWithin } from "@/lib/http/settle-within.mjs";

// Supabase Auth drops the hook after 5 s and discards the code, so a slower delivery is confirmed early and goes on.
const HOOK_ANSWER_MS = 2_500;

const noStore = { "Cache-Control": "no-store" };
const fail = (status: number, message: string) => NextResponse.json({ error: { http_code: status, message } }, { status, headers: noStore });

/**
 * Send SMS hook of Supabase Auth, used only for the two-step verification code of a phone factor. The code goes
 * only by WhatsApp, to the factor phone. Without a phone factor nothing is sent, so the hook cannot be used to message arbitrary numbers.
 */
export async function POST(request: Request) {
  const startedAt = Date.now();
  let body: string;
  try { body = await readBoundedText(request, 20_000); }
  catch (error) { return fail(error instanceof BodyTooLargeError ? 413 : 400, "invalid body"); }
  if (!validAuthHookSignature(process.env.AUTH_SMS_HOOK_SECRET, request.headers, body)) return fail(401, "invalid signature");
  let payload: { user?: { id?: string }; sms?: { otp?: string } };
  try { payload = JSON.parse(body); } catch { return fail(400, "invalid body"); }
  const userId = payload.user?.id, otp = payload.sms?.otp;
  if (!userId || !otp || !/^\d{6}$/.test(otp)) return fail(400, "invalid payload");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail(503, "unavailable");
  let data: unknown;
  let error: { code?: string } | null;
  try {
    ({ data, error } = await admin.rpc("mfa_message_target", { p_user: userId }));
  } catch (caught) {
    logger.error({ code: caught instanceof Error ? caught.name : "unknown" }, "Two-step code target lookup failed");
    return fail(503, "unavailable");
  }
  if (error) {
    logger.error({ code: error.code }, "Two-step code target lookup failed");
    return fail(503, "unavailable");
  }
  const target = (data as { phone: string }[] | null)?.[0];
  if (!target) return fail(403, "no phone factor");
  const text = `CredCompras: seu código de verificação é ${otp}. Ele vale 5 minutos. Não compartilhe com ninguém.`;

  const number = toWhatsAppNumber(target.phone);
  if (!number) return fail(503, "whatsapp unavailable");
  const deliver = async () => {
    const accepted = await sendTextWithFallback(number, text).catch(() => "failed") === "accepted";
    if (!accepted) logger.warn({}, "Two-step code WhatsApp failed");
    return accepted;
  };
  const delivery = deliver();
  after(() => delivery);
  const sent = await settleWithin(delivery, HOOK_ANSWER_MS - (Date.now() - startedAt));
  return sent === false ? fail(502, "whatsapp failed") : NextResponse.json({}, { headers: noStore });
}
