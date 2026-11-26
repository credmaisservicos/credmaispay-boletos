import { NextResponse } from "next/server";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  const headers = { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" };
  const notFound = () => new Response("Documento indisponível.", { status: 404, headers });
  if (!id.success) return notFound();
  const access = await getAccessContext();
  if (!access?.membership?.active || access.membership.role !== "operator" || !operatorCan(access.membership.operator_role, "admin")) return notFound();
  const { data: path, error } = await access.client.rpc("access_store_terms_representation", { p_id: id.data });
  if (error || !path) return notFound();
  const admin = createSupabaseAdminClient();
  if (!admin) return notFound();
  const result = await admin.storage.from("store-terms-representation").createSignedUrl(path, 60, { download: true });
  if (result.error || !result.data?.signedUrl) return notFound();
  return NextResponse.redirect(result.data.signedUrl, { status: 302, headers });
}
