import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import * as contract from "../src/lib/store/api-contract.ts";
import { loadTs } from "./_ts-module.mjs";

const auth = { kind: "ok", storeId: "10000000-0000-4000-8000-000000000010", keyId: "10000000-0000-4000-8000-000000000020" };
const cursor = { created_at: "2026-11-03T20:12:08.123456+00:00", id: "10000000-0000-4000-8000-000000000030" };
const findRequest = new Request("https://example.invalid/api/v1/clientes/example");

function resources(reply, authorization = auth) {
  const calls = [];
  const implementation = loadTs("src/lib/store/api-read.ts", {
    "server-only": {}, zod,
    "@/lib/store/api-auth": { authorizeStoreApi: async (_request, scope) => { calls.push(["scope", scope]); return authorization; } },
    "@/lib/store/api-contract": contract,
    "@/lib/store/api-http": loadTs("src/lib/store/api-http.ts", { "server-only": {}, "@/lib/store/api-contract": contract }),
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (...args) => { calls.push(args); return reply; } }) },
  });
  return { calls, ...implementation };
}

test("CPF lookup requires its scope and passes only the authorized key identifier", async () => {
  const returned = { id: cursor.id, full_name: "QA", phone: "", email: null, updated_at: cursor.created_at, monthly_income_cents: 128000 };
  const fixture = resources({ data: returned });
  assert.equal((await fixture.lookupStoreApiResource(findRequest, "clientes", "11111111111")).status, 400);
  assert.equal(fixture.calls.length, 1);
  const response = await fixture.lookupStoreApiResource(findRequest, "clientes", "19100000191");
  assert.equal(response.status, 200);
  assert.equal(Object.hasOwn(await response.json(), "monthly_income_cents"), false);
  assert.deepEqual(fixture.calls.at(-1), ["lookup_store_api_resource", { p_key_id: auth.keyId, p_resource: "clientes", p_lookup: "19100000191" }]);
  const rejected = resources({ data: returned }, { kind: "forbidden" });
  assert.equal((await rejected.lookupStoreApiResource(findRequest, "solicitacoes", "CMP-2026-0001")).status, 403);
  assert.deepEqual(rejected.calls, [["scope", "solicitacoes:ler"]]);
});

test("cursor preserves the timestamp precision and the returning row is restricted to the sales summary", async () => {
  const sale = { ...cursor, status: "active", protocol: "CMP-2026-0001", sale_amount_cents: 10000, entry_charge_id: "private" };
  const fixture = resources({ data: { data: [sale], next_position: cursor } });
  const url = new URL("https://example.invalid/api/v1/vendas?limite=1");
  url.searchParams.set("desde", "2026-11-01T00:00:00-03:00");
  const response = await fixture.listStoreApiResources(new Request(url), "vendas");
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(Object.hasOwn(body.data[0], "entry_charge_id"), false);
  url.searchParams.set("cursor", body.next_cursor);
  assert.equal((await fixture.listStoreApiResources(new Request(url), "vendas")).status, 200);
  assert.deepEqual(fixture.calls.at(-1), ["list_store_api_resources", { p_key_id: auth.keyId, p_resource: "vendas", p_since: "2026-11-01T00:00:00-03:00",
    p_limit: 1, p_before_at: cursor.created_at, p_before_id: cursor.id }]);
  url.searchParams.set("cursor", "malformed");
  assert.equal((await fixture.listStoreApiResources(new Request(url), "antecipacoes")).status, 400);
  assert.deepEqual(fixture.calls.at(-1), ["scope", "antecipacoes:ler"]);
});

test("the change feed resumes from its own cursor, keeps the cursor when nothing changed and refuses mixed modes", async () => {
  const item = { ...cursor, status: "paid", protocol: "CMP-2026-0001", sale_amount_cents: 10000, updated_at: cursor.created_at };
  const fixture = resources({ data: { data: [item], next_position: cursor, has_more: false } });
  const url = new URL("https://example.invalid/api/v1/vendas");
  url.searchParams.set("alterados_desde", "2026-11-01T00:00:00-03:00");
  const first = await (await fixture.listStoreApiResources(new Request(url), "vendas")).json();
  assert.equal(first.has_more, false);
  assert.equal(first.data[0].updated_at, cursor.created_at);
  assert.deepEqual(fixture.calls.at(-1), ["list_store_api_changes", { p_key_id: auth.keyId, p_resource: "vendas", p_since: "2026-11-01T00:00:00-03:00",
    p_limit: 50, p_after_at: null, p_after_id: null }]);
  url.searchParams.set("cursor", first.next_cursor);
  await fixture.listStoreApiResources(new Request(url), "vendas");
  assert.deepEqual(fixture.calls.at(-1)[1], { p_key_id: auth.keyId, p_resource: "vendas", p_since: "2026-11-01T00:00:00-03:00",
    p_limit: 50, p_after_at: cursor.created_at, p_after_id: cursor.id });

  const idle = resources({ data: { data: [], next_position: null, has_more: false } });
  assert.equal((await (await idle.listStoreApiResources(new Request(url), "vendas")).json()).next_cursor, first.next_cursor);

  const pages = new URL("https://example.invalid/api/v1/vendas");
  pages.searchParams.set("desde", "2026-11-01T00:00:00-03:00");
  pages.searchParams.set("cursor", first.next_cursor);
  assert.equal((await fixture.listStoreApiResources(new Request(pages), "vendas")).status, 400);
  url.searchParams.set("desde", "2026-11-01T00:00:00-03:00");
  assert.equal((await fixture.listStoreApiResources(new Request(url), "vendas")).status, 400);
});
