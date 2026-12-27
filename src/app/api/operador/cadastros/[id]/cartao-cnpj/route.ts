import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { z } from "zod";

const BUCKET = "store-registration-documents";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new Response("Cadastro não encontrado.", { status: 404 });

  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator"
    || !operatorCan(context.membership.operator_role, "admin")) {
    return new Response("Acesso negado.", { status: 403 });
  }

  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    const { data: { session } } = await context.client.auth.getSession();
    if (!session?.access_token) return new Response("Acesso negado.", { status: 403 });
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        throw new Error("invalid internal Go backend URL");
      }
      const upstream = await fetch(new URL(`/api/operador/cadastros/${encodeURIComponent(id)}/cartao-cnpj`, base), {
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
      return new Response("Arquivo indisponível.", { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }

  const { data: path, error } = await context.client.rpc("audit_store_signup_document_access", { p_request_id: id });
  if (error || typeof path !== "string") return new Response("Documento não encontrado.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Arquivo indisponível.", { status: 503 });
  const { data, error: signingError } = await admin.storage.from(BUCKET).createSignedUrl(path, 60);
  if (signingError || !data?.signedUrl) return new Response("Arquivo indisponível.", { status: 404 });

  return NextResponse.redirect(data.signedUrl, {
    status: 302,
    headers: { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" },
  });
}
