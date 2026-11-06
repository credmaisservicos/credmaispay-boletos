import { NextResponse } from "next/server";
import { processDocumentRetention } from "@/lib/retention/worker";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Processes only batches already approved by an administrator; never selects files automatically. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  let result: Awaited<ReturnType<typeof processDocumentRetention>>;
  try { result = await processDocumentRetention(admin); }
  catch { result = { done: 0, failed: 1, error: "retention_unavailable" }; }
  const { error } = await admin.rpc("record_heartbeat", { p_job: "retencao", p_ok: result.failed === 0, p_error: result.error,
    p_details: { done: result.done, failed: result.failed, selection: "admin_approved_only" } });
  return NextResponse.json({ ...result, ...(error ? { heartbeat: "failed" } : {}) }, { status: result.failed || error ? 503 : 200 });
}
