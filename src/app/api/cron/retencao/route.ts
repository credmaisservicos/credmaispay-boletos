import { NextResponse } from "next/server";
import { processDocumentRetention, processImportRowRetention } from "@/lib/retention/worker";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Runs approved retention and records the first portfolio position of the month. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const [documentWork, importWork, portfolioWork] = await Promise.allSettled([
    processDocumentRetention(admin), processImportRowRetention(admin), admin.rpc("capture_store_portfolio_months"),
  ]);
  const documents = documentWork.status === "fulfilled" ? documentWork.value : { done: 0, failed: 1, error: "retention_unavailable" };
  const imports = importWork.status === "fulfilled" ? importWork.value : { removed: 0, error: "import_rows_purge_failed" };
  const captured = portfolioWork.status === "fulfilled" && !portfolioWork.value.error ? portfolioWork.value.data : null;
  const snapshots = typeof captured === "number" && Number.isInteger(captured) && captured >= 0 ? captured : null;
  const snapshotError = snapshots === null ? "portfolio_snapshot_failed" : null;
  const result = { done: documents.done, failed: documents.failed + Number(Boolean(imports.error)) + Number(Boolean(snapshotError)),
    error: documents.error ?? imports.error ?? snapshotError, import_rows_removed: imports.removed, import_rows_error: imports.error,
    portfolio_snapshots: snapshots, portfolio_snapshot_error: snapshotError };
  const { error } = await admin.rpc("record_heartbeat", { p_job: "retencao", p_ok: result.failed === 0, p_error: result.error,
    p_details: { done: documents.done, failed: documents.failed, selection: "admin_approved_only",
      import_rows_removed: imports.removed, import_rows_error: imports.error, portfolio_snapshots: snapshots, portfolio_snapshot_error: snapshotError } });
  return NextResponse.json({ ...result, ...(error ? { heartbeat: "failed" } : {}) }, { status: result.failed || error ? 503 : 200 });
}
