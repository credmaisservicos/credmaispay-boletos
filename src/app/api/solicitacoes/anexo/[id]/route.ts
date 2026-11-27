import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { storeCan } from "@/lib/store/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Opens an application chat file with a short signed URL after proving access with the user session (RLS) and auditing it. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Arquivo inválido.", { status: 400 });
  const context = await getAccessContext();
  const membership = context?.membership;
  const role = membership?.active ? membership.role : null;
  if (!context || !membership || !membership.active || !role || !["operator", "store_admin", "store_staff"].includes(role)) return new Response("Acesso negado.", { status: 403 });
  if (role === "operator" && !operatorCan(membership.operator_role, "credit")) return new Response("Acesso negado.", { status: 403 });
  if (role === "store_staff" && !storeCan(membership, "documentos_ler")) return new Response("Acesso negado.", { status: 403 });
  const { data: row } = await context.client.from("application_message_attachments").select("object_path, application_id, store_id").eq("id", id).maybeSingle();
  if (!row) return new Response("Arquivo não encontrado.", { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Arquivo indisponível.", { status: 503 });
  // Stores cannot write audit_events directly, so the server records the access after the session check.
  const { error: auditError } = await admin.from("audit_events").insert({ store_id: row.store_id, application_id: row.application_id, actor_id: context.user.id, event_type: "application_chat_attachment.accessed", details: { attachment_id: id } });
  if (auditError) return new Response("Não foi possível registrar o acesso ao arquivo.", { status: 503, headers: { "Cache-Control": "no-store" } });
  const { data } = await admin.storage.from("application-chat").createSignedUrl(row.object_path, 60);
  if (!data?.signedUrl) return new Response("Arquivo indisponível.", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } });
}
