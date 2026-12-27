import { NextResponse } from "next/server";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await getAccessContext();
  if (access?.operatorFunction !== "auditor") return new Response("Acesso negado.", { status: 403 });
  const id = (await params).id;
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    const { data: { session } } = await access.client.auth.getSession();
    if (!session?.access_token) return new Response("Acesso negado.", { status: 403 });
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        throw new Error("invalid internal Go backend URL");
      }
      const upstream = await fetch(new URL(`/api/operador/auditoria/documento/${encodeURIComponent(id)}`, base), {
        method: "GET",
        headers: { authorization: `Bearer ${session.access_token}` },
        cache: "no-store",
        redirect: "manual",
        signal: _request.signal,
      });
      const headers = new Headers();
      for (const name of ["cache-control", "content-type", "location", "referrer-policy"]) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
      }
      return new Response(upstream.body, { status: upstream.status, headers });
    } catch {
      return new Response("Arquivo indisponível.", { status: 503, headers: { "Cache-Control": "no-store, private" } });
    }
  }

  const document = z.uuid().safeParse(id);
  if (!document.success) return new Response("Arquivo não encontrado.", { status: 404 });
  const { data, error } = await access.client.rpc("authorize_operator_function_audit_document", { p_document_id: document.data });
  if (error) return new Response("Não foi possível autorizar e registrar o acesso.", { status: error.code === "42501" ? 403 : 503 });
  if (typeof data !== "string" || !data) return new Response("Arquivo não encontrado.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Arquivo indisponível.", { status: 503 });
  const { data: signed, error: signError } = await admin.storage.from("application-documents").createSignedUrl(data, 60);
  if (signError || !signed?.signedUrl) return new Response("Arquivo indisponível.", { status: 404 });
  return NextResponse.redirect(signed.signedUrl, { status: 302, headers: { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } });
}
