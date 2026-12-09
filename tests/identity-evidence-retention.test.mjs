import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("evidência da identidade da proposta fica privada, vinculada à tentativa e com RLS de crédito", () => {
  const migration = read("supabase/migrations/202612090543_identity_evidence_retention.sql");
  assert.match(migration, /identity-evidence/);
  assert.match(migration, /application_identity_artifacts/);
  assert.match(migration, /identity_artifacts_check_scope/);
  assert.match(migration, /identity_artifacts_unique_attempt/);
  assert.match(migration, /private\.operator_can\('credit'\)/);
  assert.match(migration, /file_size_bytes/);
  assert.match(migration, /sha256/);
});

test("limpeza não remove evidência de contrato e a revisão automática não chama remove", () => {
  const migration = read("supabase/migrations/202612090543_identity_evidence_retention.sql");
  const autoReview = read("src/lib/identity/contract-auto-review.ts");
  assert.match(migration, /return query select o\.name from storage\.objects o where false/);
  assert.doesNotMatch(autoReview, /\.remove\(/);
});

test("acesso histórico da proposta passa por uma rota própria e não expõe o bucket", () => {
  const route = read("src/app/api/operador/identidade-aplicacao/[id]/route.ts");
  assert.match(route, /application_identity_artifacts/);
  assert.match(route, /identity\.application_evidence_opened/);
  assert.match(route, /createSignedUrl/);
  assert.match(route, /identity-evidence/);
});
