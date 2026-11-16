import { NextResponse } from "next/server";
import { customerToken } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";

/**
 * Contract acceptance inside the customer app. The database checks the session, the text hash and
 * the full name; the server forwards the customer's IP (Cloudflare header) and browser as evidence.
 */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ result: "invalid_session" }, { status: 401 });
  let body: { accepted?: boolean; sale_id?: string; full_name?: string; sha256?: string };
  try { body = await readBoundedJson(request, 8_192) as typeof body; }
  catch (error) { return NextResponse.json({ result: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  if (body.accepted !== true) return NextResponse.json({ result: "consent_required" }, { status: 400 });
  if (!/^[0-9a-f-]{36}$/i.test(body.sale_id ?? "")) return NextResponse.json({ result: "no_contract" }, { status: 400 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? request.headers.get("x-real-ip") ?? "";
  const { data } = await admin.rpc("customer_accept_contract", {
    p_token: token, p_sale_id: body.sale_id, p_full_name: String(body.full_name ?? "").slice(0, 180), p_sha256: String(body.sha256 ?? ""),
    p_ip: ip.slice(0, 100), p_user_agent: (request.headers.get("user-agent") ?? "").slice(0, 400),
  });
  return NextResponse.json({ result: data ?? "error" });
}
