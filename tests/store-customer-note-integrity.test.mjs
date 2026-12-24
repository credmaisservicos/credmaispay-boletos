import assert from "node:assert/strict";
import { noteUndoRemaining } from "../src/lib/store/note-undo.ts";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

test("customer notes cannot change tenant ownership or author and only reference local customers", () => {
  const migration = readFileSync(new URL("../supabase/migrations/202611220232_store_customer_note_integrity.sql", import.meta.url), "utf8");
  assert.match(migration, /foreign key\s*\(customer_id,\s*store_id\)\s*references public\.customers\s*\(id,\s*store_id\)\s*not valid/i);
  assert.match(migration, /revoke insert,\s*update on public\.store_customer_notes from authenticated/i);
  assert.match(migration, /grant insert\s*\(store_id,\s*customer_id,\s*kind,\s*body,\s*remind_on,\s*created_by\)\s*on public\.store_customer_notes to authenticated/i);
  assert.match(migration, /revoke insert,\s*update on public\.store_customer_notes from authenticated/i);
  assert.match(migration, /grant update\s*\(kind,\s*body,\s*remind_on,\s*done\)\s*on public\.store_customer_notes to authenticated/i);
  const sqlTest = readFileSync(new URL("../tests/db/store-customer-note-integrity.sql", import.meta.url), "utf8");
  assert.match(sqlTest, /set customer_id=.*customer_b/i);
  assert.match(sqlTest, /set created_by=.*user_b/i);
  assert.match(sqlTest, /cross.store note insert was allowed/i);
});

test("the migration chain validates legacy customer-note links before accepting the tenant constraint", () => {
  const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url))
    .filter(name => name.endsWith(".sql"))
    .map(name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"))
    .join("\n");
  assert.match(migrations, /alter table public\.store_customer_notes\s+validate constraint store_customer_notes_customer_same_store/i);
  assert.match(readFileSync(new URL("../tests/db/store-customer-note-integrity.sql", import.meta.url), "utf8"), /convalidated/);
});

test("the store dashboard embeds reminder customers through the tenant-scoped relationship", () => {
  const home = readSource(new URL("../src/lib/store/load-home.ts", import.meta.url));
  assert.match(home, /from\("store_customer_notes"\)\.select\("[^"]*customers!store_customer_notes_customer_same_store!inner\(full_name\)"\)\.eq\("store_id", storeId\)/);
});

test("undo expires as soon as the 30 second window closes", () => {
  const version = "2026-11-26T12:30:00.000000+00:00";
  const timestamp = Date.parse(version);
  assert.equal(noteUndoRemaining(version, timestamp), 30_000);
  assert.equal(noteUndoRemaining(version, timestamp + 29_999), 1);
  assert.equal(noteUndoRemaining(version, timestamp + 30_000), 0);
  assert.equal(noteUndoRemaining(version, timestamp - 1), 0);
  assert.equal(noteUndoRemaining("bad-time", timestamp), 0);
});
