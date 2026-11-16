import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, overrides) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => overrides[name] ?? require(name), module, module.exports);
  return module.exports;
}

function setup() {
  const calls = [];
  const api = load("../src/app/api/cliente/aceite/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/customer/session": { customerToken: async () => "customer-session" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push({ name, args }); return { data: "accepted" }; } }) },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
  });
  return { calls, post: accepted => api.POST(new Request("https://example.test/api/cliente/aceite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sale_id: "123e4567-e89b-12d3-a456-426614174000", full_name: "Cliente QA", sha256: "hash", ...(accepted === undefined ? {} : { accepted }) }) })) };
}

for (const [label, accepted] of [["missing", undefined], ["false", false]]) test(`customer contract API rejects ${label} consent before recording acceptance`, async () => {
  const s = setup();
  const response = await s.post(accepted);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { result: "consent_required" });
  assert.deepEqual(s.calls, []);
});

test("customer contract API records acceptance after explicit consent", async () => {
  const s = setup(true);
  const response = await s.post(true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: "accepted" });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].name, "customer_accept_contract");
});

test("sale transaction requires the deferred contract snapshot", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611160201_require_sale_contract.sql", import.meta.url), "utf8");
  assert.match(sql, /create constraint trigger sales_zz_require_contract[\s\S]*deferrable initially deferred/i);
  assert.match(sql, /select 1 from public\.sale_contracts[\s\S]*where sale_id = new\.id and status <> 'cancelled'/i);
  assert.match(sql, /raise exception 'sale contract required'/i);
});
