import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";

/** Opens a customer attachment for the operator with a short signed URL (operator session + RLS). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Arquivo inválido.", { status: 400 });
  const { data: row } = await context.client.from("customer_request_attachments").select("object_path, request_id, storage_removed_at").eq("id", id).maybeSingle();
  if (!row) return new Response("Arquivo não encontrado.", { status: 404 });
  if (row.storage_removed_at) return new Response("Arquivo removido pela política de retenção. O histórico foi preservado.", { status: 410, headers: { "Cache-Control": "no-store, private" } });
  const { error: auditError } = await context.client.from("audit_events").insert({ actor_id: context.user.id, event_type: "customer_attachment.accessed", details: { attachment_id: id, request_id: row.request_id } });
  if (auditError) return new Response("NÃ£o foi possÃ­vel registrar o acesso ao arquivo.", { status: 503, headers: { "Cache-Control": "no-store" } });
  const { data } = await context.client.storage.from("customer-attachments").createSignedUrl(row.object_path, 120);
  if (!data?.signedUrl) return new Response("Não foi possível abrir o arquivo.", { status: 500 });
  return NextResponse.redirect(data.signedUrl, 302);
}
