import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" };

/** Opens an application identity artifact only after RLS and an audit record authorize it. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await getAccessContext();
  if (!access?.membership?.active || access.membership.role !== "operator") return new Response("Acesso negado.", { status: 403, headers });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Arquivo inválido.", { status: 400, headers });

  const { data: artifact, error } = await access.client.from("application_identity_artifacts")
    .select("id, application_id, store_id, object_path, artifact, mime_type")
    .eq("id", id).maybeSingle();
  if (error) return new Response("Arquivo indisponível.", { status: 503, headers });
  if (!artifact) return new Response("Arquivo não encontrado.", { status: 404, headers });

  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Arquivo indisponível.", { status: 503, headers });
  const { error: auditError } = await admin.from("audit_events").insert({
    store_id: artifact.store_id, application_id: artifact.application_id, actor_id: access.user.id,
    event_type: "identity.application_evidence_opened",
    details: { artifact_id: artifact.id, artifact: artifact.artifact, purpose: "identity_review" },
  });
  if (auditError) return new Response("Não foi possível registrar o acesso ao arquivo.", { status: 503, headers });
  const signed = await admin.storage.from("identity-evidence").createSignedUrl(artifact.object_path, 60, { download: true });
  if (signed.error || !signed.data?.signedUrl) return new Response("Arquivo indisponível.", { status: 503, headers });
  return NextResponse.redirect(signed.data.signedUrl, { status: 302, headers });
}
