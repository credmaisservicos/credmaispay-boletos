import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import * as importFile from "../src/lib/store/import-file.ts";
import * as notifications from "../src/lib/ui/notifications.ts";
import { loadTs } from "./_ts-module.mjs";

const jobId = "00000000-0000-4000-8000-000000000001";
const allowed = { unitId: "qa-unit", kind: "customers", jobId };

test("large import actions confirm the active unit, permission, and legal basis before staging", async () => {
  const calls = [];
  const action = loadTs("src/app/actions/bulk-import.ts", {
    zod: { z }, "@/lib/store/import-file": importFile, "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/store/context": { requireStoreCan: async capability => {
      calls.push(capability);
      return { storeId: "qa-unit", client: { rpc: async (...call) => { calls.push(call); return { data: jobId }; } } };
    } },
  });
  const choices = { total: 501, mode: "fill_missing", origin: "json", confirmed: true };
  assert.match((await action.startBulkImport({ ...allowed, unitId: "other" }, choices)).error, /unidade ativa/);
  assert.match((await action.startBulkImport(allowed, { ...choices, confirmed: false })).error, /base legal/);
  assert.match((await action.startBulkImport(allowed, { ...choices, total: 500 })).error, /501/);
  assert.equal((await action.startBulkImport(allowed, choices)).data, jobId);
  assert.deepEqual(calls.at(-1), ["start_store_bulk_import", { p_job_id: jobId, p_kind: "customers", p_origin: "json", p_mode: "fill_missing", p_total_rows: 501, p_basis_confirmed: true }]);
  assert.equal(calls.filter(Array.isArray).length, 1);
  assert.equal(calls[0], "clientes_importar");
});

test("resending a chunk preserves its offset, and an unconfirmed queue response cannot claim success", async () => {
  const calls = [];
  const action = loadTs("src/app/actions/bulk-import.ts", {
    zod: { z }, "@/lib/store/import-file": importFile, "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/store/context": { requireStoreCan: async () => ({ storeId: "qa-unit", client: { rpc: async (name, data) => {
      calls.push([name, data]);
      return name === "append_store_bulk_import" ? { data: 501 } : { error: { code: "42501" } };
    } } }) },
  });
  const rows = [{ sku: "QA-501", price_cents: 1999 }];
  assert.equal((await action.appendBulkImport({ ...allowed, kind: "products" }, 500, rows)).data, 501);
  assert.equal((await action.appendBulkImport({ ...allowed, kind: "products" }, 500, rows)).data, 501);
  assert.deepEqual(calls[0], calls[1]);
  assert.match((await action.appendBulkImport(allowed, 501, [{ name: "ã".repeat(importFile.IMPORT_MAX_BYTES) }])).error, /parte/i);
  assert.equal(calls.length, 2);
  assert.match((await action.queueBulkImport(allowed)).error, /autoriza|permiss|enfileirar/i);
});

test("the import worker rejects unauthorized calls and reports only aggregate progress", async () => {
  const calls = [];
  const chunks = [{ status: "running", processed_rows: 500, job_id: jobId }, { status: "completed", processed_rows: 1, job_id: jobId }, { status: "idle" }];
  const { POST } = loadTs("src/app/api/cron/importacoes/route.ts", {
    zod: { z }, "next/server": { NextResponse: Response },
    "@/lib/security/secret": { bearerMatches: (header) => header === "Bearer synthetic-cron" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => {
      calls.push([name, args]);
      return name === "process_store_bulk_import_batch" ? { data: chunks.shift() } : { error: null };
    } }) },
  });
  assert.equal((await POST(new Request("https://app.test/api/cron/importacoes", { method: "POST" }))).status, 401);
  assert.equal(calls.length, 0);
  const request = new Request("https://app.test/api/cron/importacoes", { method: "POST", headers: { authorization: "Bearer synthetic-cron" } });
  const response = await POST(request);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { batches: 2, processed: 501, completed: 1, failed: 0 });
  assert.deepEqual(calls.slice(0, 3), Array(3).fill(["process_store_bulk_import_batch", undefined]));
  assert.equal(calls[3][0], "record_heartbeat");
  assert.equal(calls[3][1].p_ok, true);
  assert.doesNotMatch(JSON.stringify(calls), new RegExp(jobId));
});

test("completion and interruption notices explain the outcome and open the exact import", () => {
  const href = `/loja/importacoes/${jobId}`;
  const item = { event_type: "import.completed", application_id: null, details: { kind: "products", status: "completed" }, href };
  assert.match(notifications.notificationText(item, "store"), /produtos.*concluída/);
  assert.match(notifications.notificationText({ ...item, details: { kind: "customers", status: "failed" } }, "store"), /clientes.*interrompida/);
  assert.equal(notifications.notificationHref(item, "store"), href);
  assert.ok(notifications.notificationTypeFilter("gestao").events.includes(item.event_type));
});
