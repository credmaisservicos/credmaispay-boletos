import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const workers = loadTs("src/lib/retention/worker.ts");
const token = "fixture-only";

function runCron({ importReply = { data: 2 }, documentReply = { data: [] }, portfolioReply = { data: 1 }, rollReply = { data: 4 }, metricsReply = { data: 1 }, draftReply = { data: 3 }, apiReply = { data: 5 }, heartbeatError = null, configured = true } = {}) {
  const calls = [];
  let initialized = 0;
  const admin = { async rpc(name, args) {
    calls.push({ name, args });
    if (name === "claim_document_retention") return documentReply;
    if (name === "purge_expired_import_rows") {
      if (importReply instanceof Error) throw importReply;
      return importReply;
    }
    if (name === "capture_store_portfolio_months") {
      if (portfolioReply instanceof Error) throw portfolioReply;
      return portfolioReply;
    }
    if (name === "capture_operator_portfolio_months") {
      if (rollReply instanceof Error) throw rollReply;
      return rollReply;
    }
    if (name === "maintain_product_event_partitions") return metricsReply;
    if (name === "capture_product_draft_abandonments") return draftReply;
    if (name === "purge_store_api_request_buckets") return apiReply;
    if (name === "record_heartbeat") return { error: heartbeatError };
    throw new Error(`Unexpected RPC ${name}`);
  } };
  const { POST } = loadTs("src/app/api/cron/retencao/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/retention/worker": workers,
    "@/lib/security/secret": { bearerMatches: (actual, expected) => actual === `Bearer ${expected}` },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { initialized++; return configured ? admin : null; } },
  }, { CRON_SECRET: token });
  return { calls, initialized: () => initialized, post: authorization => POST(new Request("https://example.invalid/api/cron/retencao", {
    method: "POST", headers: authorization ? { authorization } : {},
  })) };
}

test("the retention route checks its bearer before either job obtains a database client", async () => {
  const run = runCron();
  const result = await run.post("Bearer wrong");
  assert.equal(result.status, 401);
  assert.equal(run.initialized(), 0);
  assert.deepEqual(run.calls, []);
  const unconfigured = runCron({ configured: false });
  assert.equal((await unconfigured.post(`Bearer ${token}`)).status, 503);
  assert.deepEqual(unconfigured.calls, []);
});

test("retention, staging cleanup and monthly portfolio snapshots record separate heartbeat counts", async () => {
  const run = runCron();
  const result = await run.post(`Bearer ${token}`);
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { done: 0, failed: 0, error: null, import_rows_removed: 2, import_rows_error: null,
    portfolio_snapshots: 1, portfolio_snapshot_error: null, portfolio_roll_snapshots: 4, portfolio_roll_error: null,
    product_event_partitions_removed: 1, product_event_retention_error: null,
    product_draft_abandonments: 3, product_draft_abandonment_error: null,
    store_api_buckets_removed: 5, store_api_usage_retention_error: null });
  const { duration_ms: durationMs } = run.calls.at(-1).args.p_details;
  assert.ok(Number.isInteger(durationMs) && durationMs >= 0);
  assert.deepEqual(run.calls, [
    { name: "maintain_product_event_partitions", args: undefined },
    { name: "claim_document_retention", args: { p_limit: 5 } },
    { name: "purge_expired_import_rows", args: undefined },
    { name: "capture_store_portfolio_months", args: undefined },
    { name: "capture_operator_portfolio_months", args: undefined },
    { name: "purge_store_api_request_buckets", args: undefined },
    { name: "capture_product_draft_abandonments", args: undefined },
    { name: "record_heartbeat", args: { p_job: "retencao", p_ok: true, p_error: null,
      p_details: { duration_ms: durationMs, done: 0, failed: 0, selection: "admin_approved_only", import_rows_removed: 2, import_rows_error: null,
        portfolio_snapshots: 1, portfolio_snapshot_error: null, portfolio_roll_snapshots: 4, portfolio_roll_error: null,
        product_event_partitions_removed: 1, product_event_retention_error: null,
        product_draft_abandonments: 3, product_draft_abandonment_error: null,
        store_api_buckets_removed: 5, store_api_usage_retention_error: null } } },
  ]);
});

test("a failure in one retention branch still runs the other and reports the failed heartbeat", async () => {
  for (const importReply of [{ data: null, error: { code: "03000" } }, { data: "2" }, new Error("network down")]) {
    const run = runCron({ importReply });
    const result = await run.post(`Bearer ${token}`);
    assert.equal(result.status, 503);
    assert.equal((await result.json()).import_rows_error, "import_rows_purge_failed");
    assert.equal(run.calls.some(call => call.name === "claim_document_retention"), true);
    assert.equal(run.calls.at(-1).args.p_ok, false);
  }
  const docsUnavailable = runCron({ documentReply: { error: { code: "08000" } } });
  const result = await docsUnavailable.post(`Bearer ${token}`);
  assert.equal(result.status, 503);
  assert.equal((await result.json()).import_rows_removed, 2);
  assert.equal(docsUnavailable.calls.at(-1).args.p_error, "claim_failed");
  const portfolioUnavailable = runCron({ portfolioReply: new Error("connection unavailable") });
  const snapshotError = await portfolioUnavailable.post(`Bearer ${token}`);
  assert.equal(snapshotError.status, 503);
  assert.equal((await snapshotError.json()).portfolio_snapshot_error, "portfolio_snapshot_failed");
  assert.equal(portfolioUnavailable.calls.at(-1).args.p_details.import_rows_removed, 2);
  const rollUnavailable = runCron({ rollReply: { data: null, error: { code: "08006" } } });
  const rollError = await rollUnavailable.post(`Bearer ${token}`);
  assert.equal(rollError.status, 503);
  assert.equal((await rollError.json()).portfolio_roll_error, "portfolio_roll_snapshot_failed");
  assert.equal(rollUnavailable.calls.at(-1).args.p_details.portfolio_snapshots, 1);
  const metricsUnavailable = runCron({ metricsReply: { data: null, error: { code: "08006" } } });
  const metricsError = await metricsUnavailable.post(`Bearer ${token}`);
  assert.equal(metricsError.status, 503);
  assert.equal((await metricsError.json()).product_event_retention_error, "product_event_retention_failed");
  assert.equal(metricsUnavailable.calls.some(call => call.name === "capture_product_draft_abandonments"), false);
  assert.equal(metricsUnavailable.calls.at(-1).args.p_details.portfolio_roll_snapshots, 4);
  const draftUnavailable = runCron({ draftReply: { data: null, error: { code: "08006" } } });
  const draftError = await draftUnavailable.post(`Bearer ${token}`);
  assert.equal(draftError.status, 503);
  assert.equal((await draftError.json()).product_draft_abandonment_error, "product_draft_abandonment_failed");
  assert.equal(draftUnavailable.calls.at(-1).args.p_details.product_event_partitions_removed, 1);
  const apiUnavailable = runCron({ apiReply: { data: null, error: { code: "08006" } } });
  const apiError = await apiUnavailable.post(`Bearer ${token}`);
  assert.equal(apiError.status, 503);
  assert.equal((await apiError.json()).store_api_usage_retention_error, "store_api_usage_retention_failed");
});

test("import expiry is checked before row reads and physically clears only staging data", () => {
  const source = readFileSync(new URL("../supabase/migrations/202611260418_import_job_storage.sql", import.meta.url), "utf8");
  assert.match(source, /create policy import_rows_unit_read[\s\S]*?private\.current_store_id\(\)[\s\S]*?created_at>\(select now\(\)-interval '720 hours'\)/);
  assert.match(source, /where r\.created_at<=now\(\)-interval '720 hours'[\s\S]*?for update skip locked[\s\S]*?delete from public\.import_rows/);
  assert.match(source, /grant execute on function public\.purge_expired_import_rows\(integer\) to service_role/);
  assert.doesNotMatch(source, /delete from public\.(customers|store_products|import_jobs)\b/);
});
