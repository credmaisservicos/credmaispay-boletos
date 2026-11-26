import { randomInt, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { loginCodeHash } from "@/lib/customer/session";
import { customerMessageAvailability, deliveryOutcome, sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validCpf } from "@/lib/validation/cpf";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";
import { turnstileFailure } from "@/lib/security/turnstile";

/**
 * Customer app login, step 1: sends a 6-digit code to every phone/e-mail registered for this CPF.
 * The answer is the same whether or not the CPF has purchases (no account enumeration).
 */
export async function POST(request: Request) {
  let body: { cpf?: string; challenge?: string };
  try { body = await readBoundedJson(request, 4_096) as typeof body; }
  catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ error: "too_large" }, { status: 413 });
    body = {};
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const originLimit = await checkCustomerRequestOrigin(admin, request, "message");
  if (originLimit !== "ok") return NextResponse.json({ error: originLimit }, { status: originLimit === "too_many" ? 429 : 503 });
  const cpf = String(body.cpf ?? "").replace(/\D/g, "");
  if (!validCpf(cpf)) return NextResponse.json({ error: "invalid_cpf" }, { status: 400 });
  const challenge = await turnstileFailure(body.challenge, "customer_login");
  if (challenge) return challenge;
  const available = await customerMessageAvailability();
  if (!available.whatsapp && !available.email) return NextResponse.json({ error: "delivery_unavailable" }, { status: 503 });
  // Reserve for every valid CPF, including unknown ones: rate limits cannot enumerate accounts.
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { data: started, error } = await admin.rpc("start_customer_login", { p_cpf: cpf, p_code_hash: loginCodeHash(cpf, code) });
  if (!error && started === "locked_daily") return NextResponse.json({ error: "locked_daily" }, { status: 429 });
  if (error || (started !== "ok" && started !== "too_many")) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  if (started === "too_many") return NextResponse.json({ error: "too_many" }, { status: 429 });
  // Lookup and provider latency happen after the same response for registered and unknown CPFs.
  after(async () => {
    try {
      const { data: contacts, error: lookupError } = await admin.rpc("customer_login_contacts", { p_cpf: cpf });
      if (lookupError) { logger.warn({}, "Customer login contact lookup failed"); return; }
      const list = (contacts ?? []) as { phone: string; email: string }[];
      const requestId = randomUUID();
      const text = `CredMaisPay: seu código para entrar no app do cliente é ${code}. Vale por 10 minutos. Não compartilhe.`;
      for (const [index, contact] of list.entries()) {
        const result = await sendCustomerMessageDelivery({ phone: contact.phone, email: contact.email, whatsappText: text, emailSubject: "Seu código de acesso CredMaisPay", emailText: "Use o código abaixo para entrar no app do cliente CredMaisPay. Ele vale por 10 minutos.", emailTitle: "Seu código de acesso", emailCode: code, emailNote: "Não compartilhe este código. A CredMaisPay nunca pede o código por telefone. Se não foi você, ignore este e-mail.", idempotencyKey: `credmaispay-login-${requestId}-${index}` });
        if (deliveryOutcome(result) !== "sent") logger.warn({ outcome: deliveryOutcome(result) }, "Customer login message not confirmed");
      }
    } catch { logger.warn({}, "Customer login delivery interrupted"); }
  });
  return NextResponse.json({ ok: true, status: "requested" });
}
