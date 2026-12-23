import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

const root = new URL("../", import.meta.url);
const read = path => readSource(new URL(path, root));

test("health cron expires stale identity leases and records cleanup health", () => {
  const migration = read("supabase/migrations/202611220246_identity_capture_lease_cleanup.sql");
  const cron = read("src/app/api/cron/saude/route.ts");
  const fixture = read("tests/db/identity-ocr.sql");

  assert.match(migration, /cleanup_stale_identity_captures/);
  assert.match(migration, /for update skip locked/i);
  assert.match(migration, /attempts >= 3/);
  assert.match(migration, /'inconclusive'/);
  assert.match(migration, /'pending'/);
  assert.match(cron, /cleanup_stale_identity_captures/);
  assert.match(cron, /identity_capture_cleanup/);
  assert.match(fixture, /cleanup_stale_identity_captures/);
});
