import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { finishCustomerLogin, loginCodeHash, newSessionToken, sha256 } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";
import { sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import { logger } from "@/lib/logger";

/** Customer app login, step 2: checks the code and opens the session (httpOnly cookie; 30 days only when remembered). */
export async function POST(request: Request) {
  let body: { cpf?: string; code?: string; remember?: boolean };
  try { body = await readBoundedJson(request, 4_096) as typeof body; }
  catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ error: "too_large" }, { status: 413 });
    body = {};
  }
  const cpf = String(body?.cpf ?? "").replace(/\D/g, "");
  const code = String(body?.code ?? "").replace(/\D/g, "");
  if (cpf.length !== 11 || code.length !== 6) return NextResponse.json({ error: "wrong_code" }, { status: 400 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const originLimit = await checkCustomerRequestOrigin(admin, request, "verify");
  if (originLimit !== "ok") return NextResponse.json({ error: originLimit }, { status: originLimit === "too_many" ? 429 : 503 });
  const token = newSessionToken();
  const result = await Promise.resolve(admin.rpc("verify_customer_login", { p_cpf: cpf, p_code_hash: loginCodeHash(cpf, code), p_token_hash: sha256(token), p_user_agent: request.headers.get("user-agent") ?? "" })).catch(() => null);
  if (!result || result.error) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const { data } = result;
  if (data === "locked_daily_notice") after(async () => {
    try {
      const { data: contacts, error } = await admin.rpc("customer_login_contacts", { p_cpf: cpf });
      if (error) { logger.warn({}, "Customer code lock contact lookup failed"); return; }
      const text = "CredMaisPay: bloqueamos temporariamente o acesso por código após várias tentativas. Se você não fez essas tentativas, avise a CredMaisPay pelo atendimento oficial.";
      const noticeId = randomUUID();
      const recipients = (contacts ?? []) as { phone: string; email: string }[];
      for (const [index, contact] of recipients.entries()) {
        await sendCustomerMessageDelivery({ phone: contact.phone, email: contact.email, whatsappText: text,
          emailSubject: "Verificação de segurança CredMaisPay", emailText: text, emailTitle: "Acesso por código bloqueado",
          idempotencyKey: `credmaispay-login-lock-${noticeId}-${index}` });
      }
    } catch { logger.warn({}, "Customer code lock notification failed"); }
  });
  if (data === "locked_daily" || data === "locked_daily_notice") return NextResponse.json({ error: "locked_daily" }, { status: 429 });
  if (data !== "ok") return NextResponse.json({ error: data ?? "wrong_code" }, { status: 401 });
  return finishCustomerLogin(admin, token, body.remember === true);
}
