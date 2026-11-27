import { randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { finishCustomerLogin, newSessionToken, sha256 } from "@/lib/customer/session";
import { customerMessageAvailability, deliveryOutcome, sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import { logger } from "@/lib/logger";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validCpf } from "@/lib/validation/cpf";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";
import { turnstileFailure } from "@/lib/security/turnstile";

/** The link host comes from the server configuration, never from the request (a forged Host would steal the link). */
const appBase = () => (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : process.env.APP_URL ?? "").replace(/\/+$/, "");

/**
 * Customer app login by WhatsApp link.
 * { cpf }: sends a one-time link (10 minutes, single use) to every WhatsApp registered for this CPF. Same answer
 * whether or not the CPF has purchases (no account enumeration); shares the hourly limit of the login code.
 * { token, remember }: the link page posts the token (kept in the URL fragment, so it never reaches logs or link
 * previews); the database consumes it and the session opens exactly like a code sign-in.
 */
export async function POST(request: Request) {
  let body: { cpf?: string; token?: string; remember?: boolean; challenge?: string; preferencias?: boolean };
  try { body = await readBoundedJson(request, 4_096) as typeof body; }
  catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ error: "too_large" }, { status: 413 });
    body = {};
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  // Admin key: link rows and contacts are server-only (AGENTS.md exception for the customer login).
  if (typeof body.token === "string") {
    if (!/^[A-Za-z0-9_-]{43}$/.test(body.token)) return NextResponse.json({ error: "invalid" }, { status: 400 });
    const originLimit = await checkCustomerRequestOrigin(admin, request, "verify");
    if (originLimit !== "ok") return NextResponse.json({ error: originLimit }, { status: originLimit === "too_many" ? 429 : 503 });
    const token = newSessionToken();
    const { data, error: verifyError } = await admin.rpc("verify_customer_login_link", { p_link_hash: sha256(body.token), p_token_hash: sha256(token), p_user_agent: request.headers.get("user-agent") ?? "" });
    // A database failure is not an invalid link: the link was not consumed and the page may try again.
    if (verifyError) return NextResponse.json({ error: "unavailable" }, { status: 503 });
    if (data !== "ok") return NextResponse.json({ error: data ?? "invalid" }, { status: 401 });
    return finishCustomerLogin(admin, token, body.remember === true);
  }
  const originLimit = await checkCustomerRequestOrigin(admin, request, "message");
  if (originLimit !== "ok") return NextResponse.json({ error: originLimit }, { status: originLimit === "too_many" ? 429 : 503 });
  const cpf = String(body.cpf ?? "").replace(/\D/g, "");
  if (!validCpf(cpf)) return NextResponse.json({ error: "invalid_cpf" }, { status: 400 });
  const challenge = await turnstileFailure(body.challenge, "customer_login");
  if (challenge) return challenge;
  const base = appBase();
  if (!base) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  if (!(await customerMessageAvailability()).whatsapp) return NextResponse.json({ error: "delivery_unavailable" }, { status: 503 });
  const link = newSessionToken();
  const { data: started, error } = await admin.rpc("start_customer_login_link", { p_cpf: cpf, p_token_hash: sha256(link) });
  if (error || (started !== "ok" && started !== "too_many")) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  if (started === "too_many") return NextResponse.json({ error: "too_many" }, { status: 429 });
  after(async () => {
    try {
      const { data: contacts, error: lookupError } = await admin.rpc("customer_login_contacts", { p_cpf: cpf });
      if (lookupError) { logger.warn({}, "Customer login link contact lookup failed"); return; }
      const phones = [...new Set(((contacts ?? []) as { phone: string }[]).map((contact) => contact.phone).filter(Boolean))];
      const requestId = randomUUID();
      const text = `CredMaisPay: toque no link para entrar no app do cliente. Vale por 10 minutos e funciona uma vez só. Não encaminhe.\n\n${base}/cliente/link${body.preferencias === true ? "?preferencias=1" : ""}#${link}`;
      for (const [index, phone] of phones.entries()) {
        const result = await sendCustomerMessageDelivery({ phone, email: null, whatsappText: text, emailSubject: "", emailText: "", idempotencyKey: `credmaispay-login-link-${requestId}-${index}` });
        if (deliveryOutcome(result) !== "sent") logger.warn({ outcome: deliveryOutcome(result) }, "Customer login link message not confirmed");
      }
    } catch { logger.warn({}, "Customer login link delivery interrupted"); }
  });
  return NextResponse.json({ ok: true, status: "requested" });
}
