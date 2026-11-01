import { randomInt } from "node:crypto";
import { NextResponse } from "next/server";
import { loginCodeHash } from "@/lib/customer/session";
import { sendCustomerMessage } from "@/lib/messages/welcome";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validCpf } from "@/lib/validation/cpf";

/**
 * Customer app login, step 1: sends a 6-digit code to every phone/e-mail registered for this CPF.
 * The answer is the same whether or not the CPF has purchases (no account enumeration).
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as { cpf?: string };
  const cpf = String(body.cpf ?? "").replace(/\D/g, "");
  if (!validCpf(cpf)) return NextResponse.json({ error: "invalid_cpf" }, { status: 400 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  // Admin key: contacts and code rows are server-only (AGENTS.md exception for the customer login).
  const { data: contacts } = await admin.rpc("customer_login_contacts", { p_cpf: cpf });
  const list = (contacts ?? []) as { name: string; phone: string; email: string }[];
  if (list.length) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const { data: started } = await admin.rpc("start_customer_login", { p_cpf: cpf, p_code_hash: loginCodeHash(cpf, code) });
    if (started === "too_many") return NextResponse.json({ error: "too_many" }, { status: 429 });
    if (started === "ok") {
      const text = `CredMaisPay: seu código para entrar no app do cliente é ${code}. Vale por 10 minutos. Não compartilhe.`;
      for (const contact of list) {
        await sendCustomerMessage({ phone: contact.phone, email: contact.email, whatsappText: text, emailSubject: "Seu código de acesso CredMaisPay", emailText: "Use o código abaixo para entrar no app do cliente CredMaisPay. Ele vale por 10 minutos.", emailTitle: "Seu código de acesso", emailCode: code, emailNote: "Não compartilhe este código. A CredMaisPay nunca pede o código por telefone. Se não foi você, ignore este e-mail.", idempotencyKey: `credmaispay-login-${cpf}-${Date.now()}-${contact.phone}` });
      }
    }
  }
  return NextResponse.json({ ok: true });
}
