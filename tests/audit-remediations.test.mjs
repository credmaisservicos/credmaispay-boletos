import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("audit migration closes Storage and direct customer authorization gaps", () => {
  const sql = read("supabase/migrations/202611150193_audit_remediations.sql");
  assert.match(sql, /application_document_registered/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /private\.store_can\('vender'\)/);
  assert.match(sql, /private\.store_can\('clientes'\)/);
  assert.match(sql, /private\.unit_application_open/);
  assert.match(sql, /alter function public\.submit_application/);
});

test("the latest submit_application RPC preserves capability and unit-visibility guards", () => {
  const sql = read("supabase/migrations/202611160206_submit_application_guards.sql");
  assert.match(sql, /private\.store_can\('vender'\)/);
  assert.match(sql, /private\.unit_application_open/);
  assert.match(sql, /private\.can_see_application/);
  assert.match(sql, /submit_application_impl/);
  assert.match(sql, /security definer/i);
  assert.match(sql, /revoke all on function private\.submit_application_impl/);
  assert.match(sql, /grant execute on function public\.submit_application\(uuid, jsonb\) to authenticated/i);
});

test("audit migration versions capacity snapshots by surplus and detailed result", () => {
  const sql = read("supabase/migrations/202611150193_audit_remediations.sql");
  assert.match(sql, /v_last\.surplus_cents is not distinct from p_surplus/);
  assert.match(sql, /v_last\.result is not distinct from p_result/);
  assert.match(sql, /select outcome into v_outcome/);
});

test("AI workers select pending work before applying the batch limit and claim it", () => {
  const sql = read("supabase/migrations/202611150193_audit_remediations.sql");
  const cron = read("src/app/api/cron/analise-ia/route.ts");
  const extraction = read("src/lib/ai/statement-extraction.ts");
  assert.match(sql, /ai_review_queue/);
  assert.match(sql, /statement_extraction_queue/);
  assert.match(cron, /ai_review_queue/);
  assert.match(cron, /claim_ai_review/);
  assert.doesNotMatch(cron, /pending \?\? \[\]\)\.slice\(0, BATCH\)/);
  assert.match(cron, /p_worker_id: workerId/);
  assert.match(extraction, /statement_extraction_queue/);
  assert.doesNotMatch(extraction, /documents \?\? \[\]\)\.slice\(0, maxDocuments\)/);
  assert.match(sql, /release_ai_review_claim\(p_application_id uuid, p_worker_id text\)/);
});

test("privileged invites check the server MFA gate before creating an admin client", () => {
  for (const path of ["src/app/actions/operator-team.ts", "src/app/actions/applications.ts"]) {
    const source = read(path);
    assert.match(source, /operator_mfa_required/);
    assert.ok(source.indexOf("operator_mfa_required") < source.lastIndexOf("const admin = createSupabaseAdminClient()"), path);
  }
});

test("CI build jobs do not grant repository content write access or fallback releases", () => {
  for (const path of [".github/workflows/docker.yml", ".github/workflows/vision.yml"]) {
    const source = read(path);
    assert.match(source, /contents:\s*read/);
    assert.doesNotMatch(source, /contents:\s*write/);
    assert.doesNotMatch(source, /gh release create/);
  }
});
