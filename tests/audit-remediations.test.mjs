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
  for (const path of ["deploy/legacy-workflows/docker.yml", "deploy/legacy-workflows/vision.yml"]) {
    const source = read(path);
    assert.match(source, /contents:\s*read/);
    assert.doesNotMatch(source, /contents:\s*write/);
    assert.doesNotMatch(source, /gh release create/);
  }
});

test("image release requires the exact deployment artifact and reports registry failure", () => {
  for (const path of ["deploy/legacy-workflows/docker.yml", "deploy/legacy-workflows/vision.yml"]) {
    const source = read(path);
    const artifact = source.match(/- uses: actions\/upload-artifact@v4[\s\S]*?(?=\n\s*- name: Publish registry copy)/)?.[0];
    assert.ok(artifact, `${path} must upload an exact deployment artifact`);
    assert.doesNotMatch(artifact, /continue-on-error:\s*true/);
    assert.match(artifact, /if-no-files-found:\s*error/);
    assert.ok(source.indexOf("actions/upload-artifact@v4") < source.indexOf("- name: Publish registry copy"), `${path} must upload before publishing the registry copy`);
    const publish = source.match(/- name: Publish registry copy[\s\S]*?(?=\n\s*- name:|$)/)?.[0];
    assert.ok(publish, `${path} must publish the registry copy`);
    assert.doesNotMatch(publish, /continue-on-error:\s*true/);
    assert.match(publish, /docker push/);
  }
});

test("the app image build rejects missing public Supabase configuration", () => {
  const workflow = read("deploy/legacy-workflows/docker.yml");
  assert.match(workflow, /NEXT_PUBLIC_SUPABASE_URL/);
  assert.match(workflow, /NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
  assert.match(workflow, /Validate public Supabase build configuration/);
  assert.match(workflow, /test -n "\$SUPABASE_URL"/);
  assert.match(workflow, /test -n "\$SUPABASE_PUBLISHABLE_KEY"/);
});

test("vision release cannot skip real-face fixtures and publish an untested model", () => {
  const workflow = read("deploy/legacy-workflows/vision.yml");
  const fixtures = workflow.match(/- name: Face fixtures \(public domain\)[\s\S]*?(?=\n\s*- name: Worker tests)/)?.[0];
  assert.ok(fixtures, "the real-face fixture step must precede worker tests");
  assert.doesNotMatch(fixtures, /continue-on-error:\s*true/);
  assert.match(fixtures, /fetch_face_fixtures\.py/);
  assert.match(fixtures, /VISION_FACE_FIXTURES=/);
});

test("vision client timeout covers worker processing and request admission", () => {
  const client = read("src/lib/vision/client.ts");
  const worker = read("services/vision/limits.py");
  assert.match(client, /export const VISION_COMPARE_TIMEOUT_MS = 130_000/);
  assert.match(client, /call\("\/v1\/identity\/compare"[\s\S]*VISION_COMPARE_TIMEOUT_MS\);/);
  assert.match(client, /application\/octet-stream[^\n]*130_000/);
  assert.match(worker, /DEADLINE_SECONDS = float\(os\.environ\.get\("VISION_DEADLINE_SECONDS", 90\)\)/);
});
