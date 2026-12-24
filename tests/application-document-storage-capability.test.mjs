import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

const root = new URL("../", import.meta.url);
const migrationPath = "supabase/migrations/202611220237_document_storage_vender_capability.sql";
const fixturePath = "tests/db/application-document-storage-capability.sql";

test("application document Storage policies require vender and an open application", () => {
  assert.ok(existsSync(new URL(migrationPath, root)), "the Storage capability migration must exist");
  const migration = readSource(new URL(migrationPath, root))
    .replace(/--.*$/gm, "")
    .replace(/\s+/g, " ")
    .toLowerCase();

  for (const operation of ["read", "insert", "delete"]) {
    const policy = migration.match(new RegExp(`create policy application_documents_storage_${operation}[\\s\\S]*?;`))?.[0] ?? "";
    assert.match(policy, /bucket_id = 'application-documents'/, `${operation} must stay scoped to the private documents bucket`);
    assert.match(policy, /private\.unit_can\(split_part\(name, '\/', 1\), 'vender'\)/, `${operation} must require the path unit's vender capability`);
    assert.match(policy, /private\.unit_application_open\(split_part\(name, '\/', 1\), split_part\(name, '\/', 2\)\)/, `${operation} must require an open proposal in the path unit`);
  }

  assert.match(migration, /create policy application_documents_storage_read on storage\.objects for select to authenticated/);
  assert.match(migration, /create policy application_documents_storage_insert on storage\.objects for insert to authenticated/);
  assert.match(migration, /create policy application_documents_storage_delete on storage\.objects for delete to authenticated/);
  assert.match(migration, /application_document_registered\(name\)/);
  assert.doesNotMatch(migration, /create or replace function private\.unit_application_open/);
  assert.doesNotMatch(migration, /private\.is_operator\(\)/);
});

test("the SQL fixture exercises Storage read/insert RLS and verifies delete policy separately from direct SQL", () => {
  assert.ok(existsSync(new URL(fixturePath, root)), "the Storage RLS regression fixture must exist");
  const fixture = readSource(new URL(fixturePath, root));
  for (const behavior of [
    "staff without vender cannot read an open application upload",
    "staff without vender cannot insert an open application upload",
    "seller can read own open application upload",
    "seller can insert own open application upload",
    "staff fixture application must be open",
    "Storage API delete policy must require vender, an open application and an unregistered document",
    "application_documents_storage_delete",
  ]) assert.ok(fixture.includes(behavior), `missing SQL regression: ${behavior}`);
  assert.doesNotMatch(fixture, /delete\s+from\s+storage\.objects/i, "Storage deletes must go through the Storage API");
});
