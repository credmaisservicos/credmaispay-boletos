import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

const migrationDir = new URL("../supabase/migrations/", import.meta.url);
const migrationNames = readdirSync(migrationDir).filter((name) => name.endsWith(".sql")).sort();
const cleanupMigration = migrationNames.map((name) => ({
  name,
  source: readSource(new URL(name, migrationDir)),
})).filter(({ source }) => /create(?:\s+or\s+replace)?\s+function\s+public\.orphan_document_objects/i.test(source)).at(-1);

test("orphan cleanup preserves uploads belonging to an unexpired phone-upload session", () => {
  assert.ok(cleanupMigration, "the orphan cleanup function must be defined in a migration");
  assert.match(cleanupMigration.source, /not exists\s*\(\s*select\s+1\s+from\s+public\.upload_session_files\s+f\s+join\s+public\.upload_sessions\s+s\s+on\s+s\.id\s*=\s*f\.session_id\s+where\s+f\.object_path\s*=\s*o\.name\s+and\s+s\.expires_at\s*>\s*now\s*\(\s*\)\s*\)/i);
});
