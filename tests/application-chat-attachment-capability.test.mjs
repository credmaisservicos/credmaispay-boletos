import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

const root = new URL("../", import.meta.url);
const migration = readFileSync(new URL("../supabase/migrations/202611220253_store_selling_data_capability.sql", import.meta.url), "utf8");
const route = readSource(new URL("../src/app/api/solicitacoes/anexo/[id]/route.ts", import.meta.url));
const fixture = readFileSync(new URL("../tests/db/store-selling-read-permission.sql", import.meta.url), "utf8");

test("application decisions, conversations and attachments require selling capability for store staff", () => {
  for (const policy of ["applications_update", "application_decisions_read", "application_messages_read", "application_message_attachments_read"]) {
    assert.match(migration, new RegExp(`create policy ${policy}[\\s\\S]*?store_can\\('vender'\\)`, "i"));
  }
  assert.match(migration, /create or replace function public\.post_application_message[\s\S]*?store_can\('vender'\)/i);
  assert.match(migration, /create or replace function public\.post_application_attachment[\s\S]*?store_can\('vender'\)/i);
  assert.match(route, /role === ["']store_staff["']\s*&&\s*!storeCan\(membership,\s*["']documentos_ler["']\)/);
});

test("customer update RLS keeps customer editing behind the selling capability", () => {
  assert.match(migration, /create policy customers_update[\s\S]*?store_can\('vender'\)[\s\S]*?store_can\('clientes'\)/i);
  assert.match(fixture, /cashier updated a customer without selling permission/);
});

test("isolated cashier fixture covers direct updates, decision reads and attachment access", () => {
  assert.match(fixture, /cashier updated an application without selling permission/);
  assert.match(fixture, /cashier read a private credit decision/);
  assert.match(fixture, /cashier read private analyst messages/);
  assert.match(fixture, /cashier read private analyst attachments/);
  assert.match(fixture, /cashier posted to a private analyst discussion/);
  assert.match(fixture, /cashier attached a file to a private analyst discussion/);
});
