import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Opens a customer attachment after the operator session and RLS authorize the row. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Arquivo inválido.", { status: 400 });
  const { data: row } = await context.client.from("customer_request_attachments").select("request_id, storage_removed_at").eq("id", id).maybeSingle();
  if (!row) return new Response("Arquivo não encontrado.", { status: 404 });
  if (row.storage_removed_at) return new Response("Arquivo removido pela política de retenção. O histórico foi preservado.", { status: 410, headers: { "Cache-Control": "no-store, private" } });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Arquivo indisponível.", { status: 503, headers: { "Cache-Control": "no-store" } });
  const { data: stored, error: lookupError } = await admin.from("customer_request_attachments")
    .select("object_path, mime_type, storage_removed_at").eq("id", id).eq("request_id", row.request_id).maybeSingle();
  if (lookupError) return new Response("Arquivo indisponível.", { status: 503, headers: { "Cache-Control": "no-store" } });
  if (!stored) return new Response("Arquivo não encontrado.", { status: 404 });
  if (stored.storage_removed_at) return new Response("Arquivo removido pela política de retenção. O histórico foi preservado.", { status: 410, headers: { "Cache-Control": "no-store, private" } });
  // audit_events has no insert policy for sessions: the server records access after the RLS read.
  const { error: auditError } = await admin.from("audit_events").insert({ actor_id: context.user.id, event_type: "customer_attachment.accessed", details: { attachment_id: id, request_id: row.request_id } });
  if (auditError) return new Response("Não foi possível registrar o acesso ao arquivo.", { status: 503, headers: { "Cache-Control": "no-store" } });
  const storage = admin.storage.from("customer-attachments");
  // Attachments from before the path migration can have a CPF in the storage key.
  if (/^\d{11}\//.test(stored.object_path)) {
    const { data: blob, error } = await storage.download(stored.object_path);
    if (error || !blob) return new Response("Não foi possível abrir o arquivo.", { status: 500 });
    return new Response(blob.stream(), {
      headers: { "Content-Type": stored.mime_type, "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" },
    });
  }
  const { data, error: signingError } = await storage.createSignedUrl(stored.object_path, 120);
  if (signingError || !data?.signedUrl) return new Response("Não foi possível abrir o arquivo.", { status: 500 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "Cache-Control": "no-store, private" } });
}
