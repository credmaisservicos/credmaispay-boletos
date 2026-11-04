import { NextResponse } from "next/server";
import { finishCustomerLogin, loginCodeHash, newSessionToken, sha256 } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Customer app login, step 2: checks the code and opens the session (httpOnly cookie; 30 days only when remembered). */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as { cpf?: string; code?: string; remember?: boolean };
  const cpf = String(body.cpf ?? "").replace(/\D/g, "");
  const code = String(body.code ?? "").replace(/\D/g, "");
  if (cpf.length !== 11 || code.length !== 6) return NextResponse.json({ error: "wrong_code" }, { status: 400 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const token = newSessionToken();
  const { data } = await admin.rpc("verify_customer_login", { p_cpf: cpf, p_code_hash: loginCodeHash(cpf, code), p_token_hash: sha256(token), p_user_agent: request.headers.get("user-agent") ?? "" });
  if (data !== "ok") return NextResponse.json({ error: data ?? "wrong_code" }, { status: 401 });
  return finishCustomerLogin(admin, token, body.remember === true);
}
