import { NextResponse } from "next/server";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { PENDING_COLUMNS, refreshConsultation, syncBureauCatalog, type PendingConsultation } from "@/lib/bureau/run";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Authenticated cron worker (every minute, only when ECREDPRO_API_KEY is set). Finishes consultations still processing
 * after 10 s (when nobody keeps the page open) and refreshes the catalog prices once a day.
 */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin || !bureauConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const catalog = await syncBureauCatalog(admin);
  const { data: pending, error } = await admin.from("bureau_consultations").select(PENDING_COLUMNS)
    .eq("status", "processando").lt("created_at", new Date(Date.now() - 10_000).toISOString()).order("created_at").limit(20);
  if (error) return NextResponse.json({ error: "query_failed" }, { status: 500 });
  let finished = 0;
  for (const row of (pending ?? []) as PendingConsultation[]) {
    if ((await refreshConsultation(admin, row)) !== "processando") finished++;
  }
  const ok = catalog !== "failed";
  await admin.rpc("record_heartbeat", { p_job: "bureau", p_ok: ok, p_error: ok ? null : "catalogo_indisponivel", p_details: { pending: pending?.length ?? 0, finished, catalog } });
  return NextResponse.json({ ok: true, pending: pending?.length ?? 0, finished, catalog });
}
