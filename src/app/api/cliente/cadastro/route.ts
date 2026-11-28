import { randomInt, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { CUSTOMER_COOKIE, CUSTOMER_COOKIE_OPTIONS, LEGACY_CUSTOMER_COOKIE, loginCodeHash, newSessionToken, sha256 } from "@/lib/customer/session";
import { CUSTOMER_DEMO_COOKIE } from "@/lib/customer/demo";
import { CUSTOMER_OFFLINE_COOKIE, CUSTOMER_OFFLINE_COOKIE_OPTIONS } from "@/lib/customer/offline-code";
import { REGISTRATION_COOKIE, REGISTRATION_COOKIE_OPTIONS } from "@/lib/customer/registration";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { logger } from "@/lib/logger";
import { deliveryOutcome, sendCustomerMessageDelivery } from "@/lib/messages/delivery";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { storeContactPhone } from "@/lib/store/list-filters";
import { isValidCnpj, normalizeCnpj } from "@/lib/validation/cnpj";
import { validCpf } from "@/lib/validation/cpf";

const failure = (error: string, status: number) => NextResponse.json({ error }, { status });
const trimmed = (value: unknown) => typeof value === "string" ? value.trim() : "";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const data = await readBoundedJson(request, 4096);
    if (!data || typeof data !== "object" || Array.isArray(data)) return failure("invalid", 400);
    body = data as Record<string, unknown>;
  } catch (error) { return error instanceof BodyTooLargeError ? failure("too_large", 413) : failure("invalid", 400); }

  if (body.action !== "start" && body.action !== "confirm") return failure("invalid", 400);
  const admin = createSupabaseAdminClient();
  if (!admin) return failure("unavailable", 503);
  const origin = await checkCustomerRequestOrigin(admin, request, body.action === "confirm" ? "verify" : "message");
  if (origin !== "ok") return failure(origin, origin === "too_many" ? 429 : 503);

  if (body.action === "confirm") {
    const challenge = trimmed(body.challenge);
    const code = trimmed(body.code);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(challenge) || !/^\d{6}$/.test(code)) return failure("wrong_code", 400);
    const token = newSessionToken();
    const { data, error } = await admin.rpc("confirm_customer_registration", {
      p_id: challenge, p_code_hash: loginCodeHash(`cadastro:${challenge}`, code), p_session_hash: sha256(token),
    });
    if (error) return failure("unavailable", 503);
    if (data !== "ok") return failure(data ?? "wrong_code", 401);
    const response = NextResponse.json({ ok: true });
    response.cookies.set(REGISTRATION_COOKIE, token, { ...REGISTRATION_COOKIE_OPTIONS, maxAge: 30 * 86400 });
    response.cookies.set(CUSTOMER_COOKIE, "", { ...CUSTOMER_COOKIE_OPTIONS, maxAge: 0 });
    response.cookies.set(LEGACY_CUSTOMER_COOKIE, "", { ...CUSTOMER_COOKIE_OPTIONS, maxAge: 0 });
    response.cookies.set(CUSTOMER_OFFLINE_COOKIE, "", { ...CUSTOMER_OFFLINE_COOKIE_OPTIONS, maxAge: 0 });
    response.cookies.set(CUSTOMER_DEMO_COOKIE, "", { ...REGISTRATION_COOKIE_OPTIONS, maxAge: 0 });
    return response;
  }

  const slug = trimmed(body.slug);
  const email = trimmed(body.email).toLowerCase();
  const signup = body.signup === true;
  const personType = body.personType;
  const cpf = signup && personType === "pf" ? trimmed(body.cpf).replace(/\D/g, "") : "";
  const name = signup ? trimmed(body.name) : "";
  const phone = signup ? storeContactPhone(trimmed(body.phone))?.slice(2) : undefined;
  const cnpj = signup && personType === "pj" ? normalizeCnpj(trimmed(body.cnpj)) : "";
  if ((slug && !/^[a-z0-9-]{2,80}$/.test(slug)) || !email || email.length > 254 || !/^[^\s,;@<>]+@[^\s,;@<>]+\.[^\s,;@<>]+$/.test(email)) return failure("invalid", 400);
  if (signup) {
    if (!slug || name.length < 2 || name.length > 180 || !phone) return failure("invalid", 400);
    if (personType !== "pf" && personType !== "pj") return failure("invalid_document", 400);
    if (personType === "pf" && !validCpf(cpf)) return failure("invalid_cpf", 400);
    if (personType === "pj" && !isValidCnpj(cnpj)) return failure("invalid_cnpj", 400);
  }
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL) return failure("delivery_unavailable", 503);

  const challenge = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const { data, error } = await admin.rpc("start_customer_registration_with_document", {
    p_id: challenge, p_slug: slug || null, p_email: email, p_full_name: name || null,
    p_phone: phone || null, p_cnpj: cnpj || null, p_code_hash: loginCodeHash(`cadastro:${challenge}`, code), p_cpf: cpf || null,
  });
  if (error) return failure("unavailable", 503);
  if (data === "too_many") return failure(data, 429);
  if (["invalid", "invalid_store", "invalid_document", "invalid_cpf", "invalid_cnpj"].includes(data)) return failure(data, 400);
  if (data !== "send" && data !== "ignored") return failure("unavailable", 503);

  if (data === "send") after(async () => {
    const delivery = await sendCustomerMessageDelivery({ email, whatsappText: "", emailSubject: "Confirme seu acesso à CredMaisPay",
      emailText: "Use este código para entrar no app CredMaisPay. Ele vale por 10 minutos.", emailCode: code,
      emailNote: "Se não foi você, ignore este e-mail. Nunca compartilhe seu código.", idempotencyKey: `credmaispay-registration-${challenge}` });
    if (deliveryOutcome(delivery) !== "sent") logger.warn({ outcome: deliveryOutcome(delivery) }, "Customer registration code delivery not confirmed");
  });
  return NextResponse.json({ challenge });
}
