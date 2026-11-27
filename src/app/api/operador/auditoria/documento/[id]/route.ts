import { NextResponse } from "next/server";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await getAccessContext();
  if (access?.operatorFunction !== "auditor") return new Response("Acesso negado.", { status: 403 });
  const document = z.uuid().safeParse((await params).id);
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
