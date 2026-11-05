import { NextResponse } from "next/server";
import { finishCustomerLogin, newSessionToken, sha256 } from "@/lib/customer/session";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validCpf } from "@/lib/validation/cpf";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";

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
  let body: { cpf?: string; token?: string; remember?: boolean };
  try { body = await readBoundedJson(request, 4_096) as { cpf?: string; token?: string; remember?: boolean }; }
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
    const { data } = await admin.rpc("verify_customer_login_link", { p_link_hash: sha256(body.token), p_token_hash: sha256(token), p_user_agent: request.headers.get("user-agent") ?? "" });
    if (data !== "ok") return NextResponse.json({ error: data ?? "invalid" }, { status: 401 });
    return finishCustomerLogin(admin, token, body.remember === true);
  }
  const originLimit = await checkCustomerRequestOrigin(admin, request, "message");
  if (originLimit !== "ok") return NextResponse.json({ error: originLimit }, { status: originLimit === "too_many" ? 429 : 503 });
  const cpf = String(body.cpf ?? "").replace(/\D/g, "");
  if (!validCpf(cpf)) return NextResponse.json({ error: "invalid_cpf" }, { status: 400 });
  const base = appBase();
  if (!base) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const { data: contacts } = await admin.rpc("customer_login_contacts", { p_cpf: cpf });
  const phones = [...new Set(((contacts ?? []) as { phone: string }[]).map((contact) => contact.phone).filter(Boolean))];
  if (phones.length) {
    const link = newSessionToken();
    const { data: started } = await admin.rpc("start_customer_login_link", { p_cpf: cpf, p_token_hash: sha256(link) });
    if (started === "too_many") return NextResponse.json({ error: "too_many" }, { status: 429 });
    if (started === "ok") {
      const text = `CredMaisPay: toque no link para entrar no app do cliente. Vale por 10 minutos e funciona uma vez só. Não encaminhe.\n\n${base}/cliente/link#${link}`;
      for (const phone of phones) {
        await sendCustomerMessage({ phone, email: null, whatsappText: text, emailSubject: "", emailText: "", idempotencyKey: `credmaispay-login-link-${cpf}-${Date.now()}` });
      }
    }
  }
  return NextResponse.json({ ok: true });
}
