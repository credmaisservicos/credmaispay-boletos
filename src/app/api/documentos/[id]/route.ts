import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const bucket = "application-documents";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Documento não encontrado.", { status: 404 });

  const context = await getAccessContext();
  if (!context?.membership?.active) return new Response("Acesso necessário.", { status: 401 });
  if (!["operator", "store_admin", "store_staff"].includes(context.membership.role)) return new Response("Acesso negado.", { status: 403 });
  if (context.membership.role === "operator" && !operatorCan(context.membership.operator_role, "credit")) return new Response("Acesso negado.", { status: 403 });

  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    const { data: { session } } = await context.client.auth.getSession();
    if (!session?.access_token) return new Response("Acesso necessário.", { status: 401 });
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        throw new Error("invalid internal Go backend URL");
      }
      const headers: Record<string, string> = { authorization: `Bearer ${session.access_token}` };
      if (context.membership.role !== "operator" && context.membership.store_id) {
        headers["x-active-store"] = context.membership.store_id;
      }
      const upstream = await fetch(new URL(`/api/documentos/${encodeURIComponent(id)}`, base), {
        method: "GET", headers, cache: "no-store", redirect: "manual", signal: request.signal,
      });
      const responseHeaders = new Headers();
      for (const name of ["cache-control", "content-type", "location", "referrer-policy"]) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch {
      return new Response("Arquivo indisponível.", { status: 503 });
    }
  }

  const { data: document, error } = await context.client.from("application_documents")
    .select("id, object_path, storage_removed_at, document_type").eq("id", id).maybeSingle();
  if (error || !document) return new Response("Documento não encontrado.", { status: 404 });
  if (document.document_type === "prescription") return new Response("Documento não encontrado.", { status: 404 });
  if (document.storage_removed_at) return new Response("Arquivo removido pela política de retenção. O histórico foi preservado.", { status: 410, headers: { "Cache-Control": "no-store, private" } });

  const { error: auditError } = await context.client.rpc("audit_document_access", { p_document_id: document.id });
  if (auditError) return new Response("Não foi possível registrar o acesso ao documento.", { status: 503 });

  // Access was proven by RLS (row read with the user session) and recorded above. Registered
  // documents are not readable directly from Storage, so only the server signs the short URL.
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Arquivo indisponível.", { status: 503 });
  const { data: signed, error: signedError } = await admin.storage.from(bucket)
    .createSignedUrl(document.object_path, 60);
  if (signedError || !signed?.signedUrl) return new Response("Arquivo indisponível.", { status: 404 });

  return NextResponse.redirect(signed.signedUrl, {
    status: 302,
    headers: { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" },
  });
}
