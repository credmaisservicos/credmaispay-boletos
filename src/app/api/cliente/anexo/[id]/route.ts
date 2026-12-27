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
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  let goAudited = false;
  if (backendURL) {
    try {
      const base = new URL(backendURL);
      if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password && !base.search && !base.hash) {
        const target = new URL(`/api/cliente/anexo/${encodeURIComponent(id)}`, base);
        const result = await fetch(target, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5_000) });
        const contentType = result.headers.get("content-type") ?? "";
        const audited = result.headers.get("x-go-attachment-audited") === "1";
        goAudited = audited;
        const location = result.headers.get("location");
        if (result.status === 302 && location) {
          const signed = new URL(location);
          const supabaseURL = process.env.SUPABASE_URL?.trim() || process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
          if (supabaseURL && signed.origin === new URL(supabaseURL).origin && signed.pathname.includes("/storage/v1/object/sign/customer-attachments/") && !signed.username && !signed.password) {
            const forwarded = new Headers();
            for (const name of ["location", "cache-control", "referrer-policy", "x-robots-tag"]) { const value = result.headers.get(name); if (value) forwarded.set(name, value); }
            return new Response(null, { status: 302, headers: forwarded });
          }
          if (audited) return new Response("Arquivo indisponível.", { status: 503, headers: { "Cache-Control": "no-store" } });
        }
        const terminal = [400, 401, 404, 410].includes(result.status) || audited && result.status === 503;
        if (terminal && contentType.toLowerCase().startsWith("text/plain")) {
          const responseHeaders = new Headers();
          for (const name of ["content-type", "cache-control", "referrer-policy", "x-robots-tag"]) { const value = result.headers.get(name); if (value) responseHeaders.set(name, value); }
          return new Response(await result.arrayBuffer(), { status: result.status, headers: responseHeaders });
        }
      }
    } catch {
      if (goAudited) return new Response("Arquivo indisponível.", { status: 503, headers: { "Cache-Control": "no-store" } });
      // Keep the current Next authorization and signed-URL flow available while Go is being rolled out.
    }
  }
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
