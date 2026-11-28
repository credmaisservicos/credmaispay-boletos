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
  const runStartedAt = performance.now();
  const durationMs = () => Math.floor(performance.now() - runStartedAt);
  const admin = createSupabaseAdminClient();
  if (!admin || !bureauConfigured()) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const catalog = await syncBureauCatalog(admin);
  const { data: pending, error } = await admin.from("bureau_consultations").select(PENDING_COLUMNS)
    .eq("status", "processando").lt("created_at", new Date(Date.now() - 10_000).toISOString()).order("created_at").limit(20);
  if (error) {
    const { error: heartbeatError } = await admin.rpc("record_heartbeat", {
      p_job: "bureau", p_ok: false, p_error: "consultation_queue_unavailable", p_details: { catalog, duration_ms: durationMs() },
    });
    return NextResponse.json({ error: heartbeatError ? "heartbeat_failed" : "query_failed" }, { status: heartbeatError ? 503 : 500 });
  }
  let finished = 0;
  for (const row of (pending ?? []) as PendingConsultation[]) {
    if ((await refreshConsultation(admin, row)) !== "processando") finished++;
  }
  const { count: uncertain, error: uncertainError } = await admin.from("bureau_consultations").select("id", { count: "exact", head: true })
    .eq("status", "processando").eq("error_code", "provider_submission_uncertain");
  if (uncertainError) {
    const { error: heartbeatError } = await admin.rpc("record_heartbeat", {
      p_job: "bureau", p_ok: false, p_error: "reconciliation_queue_unavailable", p_details: { catalog, pending: pending?.length ?? 0, finished, duration_ms: durationMs() },
    });
    return NextResponse.json({ error: heartbeatError ? "heartbeat_failed" : "reconciliation_query_failed" }, { status: heartbeatError ? 503 : 500 });
  }
  const ok = catalog !== "failed" && (uncertain ?? 0) === 0;
  const { error: heartbeatError } = await admin.rpc("record_heartbeat", {
    p_job: "bureau", p_ok: ok, p_error: catalog === "failed" ? "catalogo_indisponivel" : (uncertain ?? 0) ? "submission_uncertain" : null,
    p_details: { pending: pending?.length ?? 0, finished, uncertain: uncertain ?? 0, catalog, duration_ms: durationMs() },
  });
  if (heartbeatError) return NextResponse.json({ error: "heartbeat_failed" }, { status: 503 });
  return NextResponse.json({ ok, pending: pending?.length ?? 0, finished, uncertain: uncertain ?? 0, catalog }, { status: ok ? 200 : 503 });
}
