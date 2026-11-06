import { NextResponse } from "next/server";
import { customerToken } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** The database validates the customer token, ownership and audit before revealing the object path. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const headers = { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" };
  const token = await customerToken();
  if (!token) return new Response("Entre no app para abrir o arquivo.", { status: 401, headers });
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return new Response("Arquivo inválido.", { status: 400, headers });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Serviço indisponível.", { status: 503, headers });
  const { data: path, error } = await admin.rpc("customer_attachment_access", { p_token: token, p_id: id });
  if (error) return new Response("Não foi possível autorizar a abertura. Tente novamente.", { status: 503, headers });
  if (path === "__retention_removed__") return new Response("Arquivo removido pela política de retenção. O histórico foi preservado.", { status: 410, headers });
  if (typeof path !== "string" || !path) return new Response("Arquivo não encontrado.", { status: 404, headers });
  const { data, error: signingError } = await admin.storage.from("customer-attachments").createSignedUrl(path, 60);
  if (signingError || !data?.signedUrl) return new Response("Não foi possível abrir o arquivo. Tente novamente.", { status: 503, headers });
  const response = NextResponse.redirect(data.signedUrl, 302);
  for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
  return response;
}
