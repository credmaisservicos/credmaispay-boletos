import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("store training updates keep both the actor and row in the active store", () => {
  const migration = readFileSync(new URL("../supabase/migrations/202611220231_store_training_update_isolation.sql", import.meta.url), "utf8");
  assert.match(migration, /drop policy if exists store_training_update on public\.store_training/i);
  assert.match(migration, /create policy store_training_update on public\.store_training for update to authenticated[\s\S]*?using\s*\(\s*store_id\s*=\s*\(select private\.current_store_id\(\)\)\s+and\s+user_id\s*=\s*\(select auth\.uid\(\)\)\s*\)[\s\S]*?with check\s*\(\s*store_id\s*=\s*\(select private\.current_store_id\(\)\)\s+and\s+user_id\s*=\s*\(select auth\.uid\(\)\)\s*\)/i);
  const sqlTest = readFileSync(new URL("../tests/db/store-training-isolation.sql", import.meta.url), "utf8");
  assert.match(sqlTest, /update public\.store_training set store_id=.*store_b/i);
  assert.match(sqlTest, /cross.store training update was allowed/i);
});
