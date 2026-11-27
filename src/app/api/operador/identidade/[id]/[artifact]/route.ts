import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { getAccessContext } from "@/lib/auth/access";
import { CONTRACT_IDENTITY_BUCKET, isContractIdentityArtifactPath } from "@/lib/identity/contract-capture";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const headers = { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; artifact: string }> }) {
  const access = await getAccessContext();
  if (!access?.membership?.active || access.membership.role !== "operator" || !operatorCan(access.membership.operator_role, "credit")) {
    return new Response("Acesso negado.", { status: 403, headers });
  }
  const { id, artifact } = await params;
  if (!isContractIdentityArtifactPath(`${id}/${artifact}`)) return new Response("Arquivo indisponível.", { status: 404, headers });
  const reviewer: SupabaseClient = access.client;
  const { data: path, error } = await reviewer.rpc("open_contract_identity_review_artifact", { p_id: id, p_artifact: artifact });
  if (error || path !== `${id}/${artifact}`) return new Response("Arquivo indisponível.", { status: error ? 503 : 404, headers });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response("Arquivo indisponível.", { status: 503, headers });
  const signed = await admin.storage.from(CONTRACT_IDENTITY_BUCKET).createSignedUrl(path, 60, { download: true });
  if (signed.error || !signed.data?.signedUrl) return new Response("Arquivo indisponível.", { status: 503, headers });
  return NextResponse.redirect(signed.data.signedUrl, { status: 302, headers });
}
