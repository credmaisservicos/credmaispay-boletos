import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";

const bucket = "application-documents";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Documento não encontrado.", { status: 404 });

  const context = await getAccessContext();
  if (!context?.membership?.active) return new Response("Acesso necessário.", { status: 401 });
  if (!["operator", "store_admin", "store_staff"].includes(context.membership.role)) return new Response("Acesso negado.", { status: 403 });

  const { data: document, error } = await context.client.from("application_documents")
    .select("id, object_path").eq("id", id).maybeSingle();
  if (error || !document) return new Response("Documento não encontrado.", { status: 404 });

  const { error: auditError } = await context.client.rpc("audit_document_access", { p_document_id: document.id });
  if (auditError) return new Response("Não foi possível registrar o acesso ao documento.", { status: 503 });

  const { data: signed, error: signedError } = await context.client.storage.from(bucket)
    .createSignedUrl(document.object_path, 60);
  if (signedError || !signed?.signedUrl) return new Response("Arquivo indisponível.", { status: 404 });

  return NextResponse.redirect(signed.signedUrl, {
    status: 302,
    headers: { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" },
  });
}
