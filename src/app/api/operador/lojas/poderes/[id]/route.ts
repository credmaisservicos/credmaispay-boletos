import { NextResponse } from "next/server";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  const headers = { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" };
  const notFound = () => new Response("Documento indisponível.", { status: 404, headers });
  if (!id.success) return notFound();
  const access = await getAccessContext();
  if (!access?.membership?.active || access.membership.role !== "operator" || !operatorCan(access.membership.operator_role, "admin")) return notFound();
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    const { data: { session } } = await access.client.auth.getSession();
    if (!session?.access_token) return new Response("Acesso negado.", { status: 403, headers });
    try {
      const base = new URL(backendURL);
      if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        throw new Error("invalid internal Go backend URL");
      }
      const upstream = await fetch(new URL(`/api/operador/lojas/poderes/${encodeURIComponent(id.data)}`, base), {
        method: "GET", headers: { authorization: `Bearer ${session.access_token}` }, cache: "no-store", redirect: "manual", signal: request.signal,
      });
      const responseHeaders = new Headers();
      for (const name of ["cache-control", "content-type", "location", "referrer-policy"]) {
        const value = upstream.headers.get(name);
        if (value) responseHeaders.set(name, value);
      }
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch {
      return new Response("Documento indisponível.", { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }
  const { data: path, error } = await access.client.rpc("access_store_terms_representation", { p_id: id.data });
  if (error || !path) return notFound();
  const admin = createSupabaseAdminClient();
  if (!admin) return notFound();
  const result = await admin.storage.from("store-terms-representation").createSignedUrl(path, 60, { download: true });
  if (result.error || !result.data?.signedUrl) return notFound();
  return NextResponse.redirect(result.data.signedUrl, { status: 302, headers });
}
