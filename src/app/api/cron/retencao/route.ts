import { NextResponse } from "next/server";
import { processDocumentRetention, processImportRowRetention } from "@/lib/retention/worker";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function capturedCount(result: PromiseSettledResult<{ data: unknown; error: unknown }>) {
  const data = result.status === "fulfilled" && !result.value.error ? result.value.data : null;
  return typeof data === "number" && Number.isInteger(data) && data >= 0 ? data : null;
}

/** Runs approved retention and captures the first portfolio positions of the month. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const runStartedAt = performance.now();
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const productPartitions = Promise.resolve(admin.rpc("maintain_product_event_partitions"));
  const [documentWork, importWork, portfolioWork, rollWork, productEventsWork, apiBucketsWork, draftWork] = await Promise.allSettled([
    processDocumentRetention(admin), processImportRowRetention(admin), admin.rpc("capture_store_portfolio_months"), admin.rpc("capture_operator_portfolio_months"),
    productPartitions, admin.rpc("purge_store_api_request_buckets"),
    productPartitions.then(result => capturedCount({ status: "fulfilled", value: result }) === null
      ? result : admin.rpc("capture_product_draft_abandonments")),
  ]);
  const documents = documentWork.status === "fulfilled" ? documentWork.value : { done: 0, failed: 1, error: "retention_unavailable" };
  const imports = importWork.status === "fulfilled" ? importWork.value : { removed: 0, error: "import_rows_purge_failed" };
  const snapshots = capturedCount(portfolioWork);
  const snapshotError = snapshots === null ? "portfolio_snapshot_failed" : null;
  const rollSnapshots = capturedCount(rollWork);
  const rollError = rollSnapshots === null ? "portfolio_roll_snapshot_failed" : null;
  const removedPartitions = capturedCount(productEventsWork);
  const productEventError = removedPartitions === null ? "product_event_retention_failed" : null;
  const draftAbandonments = capturedCount(draftWork);
  const draftError = removedPartitions !== null && draftAbandonments === null ? "product_draft_abandonment_failed" : null;
  const removedApiBuckets = capturedCount(apiBucketsWork);
  const apiBucketsError = removedApiBuckets === null ? "store_api_usage_retention_failed" : null;
  const otherErrors = [imports.error, snapshotError, rollError, productEventError, draftError, apiBucketsError].filter(Boolean);
  const result = { done: documents.done, failed: documents.failed + otherErrors.length,
    error: documents.error ?? otherErrors[0] ?? null, import_rows_removed: imports.removed, import_rows_error: imports.error,
    portfolio_snapshots: snapshots, portfolio_snapshot_error: snapshotError, portfolio_roll_snapshots: rollSnapshots, portfolio_roll_error: rollError,
    product_event_partitions_removed: removedPartitions, product_event_retention_error: productEventError,
    product_draft_abandonments: draftAbandonments, product_draft_abandonment_error: draftError,
    store_api_buckets_removed: removedApiBuckets, store_api_usage_retention_error: apiBucketsError };
  const { error } = await admin.rpc("record_heartbeat", { p_job: "retencao", p_ok: result.failed === 0, p_error: result.error,
    p_details: { duration_ms: Math.floor(performance.now() - runStartedAt), done: documents.done, failed: documents.failed, selection: "admin_approved_only",
      import_rows_removed: imports.removed, import_rows_error: imports.error, portfolio_snapshots: snapshots, portfolio_snapshot_error: snapshotError,
      portfolio_roll_snapshots: rollSnapshots, portfolio_roll_error: rollError,
      product_event_partitions_removed: removedPartitions, product_event_retention_error: productEventError,
      product_draft_abandonments: draftAbandonments, product_draft_abandonment_error: draftError,
      store_api_buckets_removed: removedApiBuckets, store_api_usage_retention_error: apiBucketsError } });
  return NextResponse.json({ ...result, ...(error ? { heartbeat: "failed" } : {}) }, { status: result.failed || error ? 503 : 200 });
}
