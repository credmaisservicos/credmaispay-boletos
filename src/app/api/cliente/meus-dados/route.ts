import { customerRpc, customerToken } from "@/lib/customer/session";

/** The customer's own data as JSON (LGPD access/portability; the database checks the session). */
export async function GET() {
  const token = await customerToken();
  if (!token) return new Response("Entre no app para baixar seus dados.", { status: 401 });
  const data = await customerRpc<unknown>("customer_self_export", { p_token: token });
  if (!data) return new Response("Sessão expirada.", { status: 401 });
  return new Response(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": "attachment; filename=\"meus-dados-credmaispay.json\"", "Cache-Control": "no-store" } });
}
