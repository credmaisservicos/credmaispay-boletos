import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { storeCan } from "../src/lib/store/permissions.ts";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
function load(path, overrides = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    throw Error(`Unexpected import ${name}`);
  }, module, module.exports);
  return module.exports;
}

function contextClient({ blocked = false, billingError = null } = {}) {
  return {
    from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id: "store-1", name: "Loja" }, error: null }) }),
    rpc: async () => ({ data: billingError ? null : blocked, error: billingError }),
  };
}

function loadStoreContext(options = {}) {
  const redirects = [];
  const membership = { store_id: "store-1", role: "store_admin", active: true };
  const context = load("../src/lib/store/context.ts", {
    "server-only": {},
    react: { cache: callback => callback },
    "next/navigation": { redirect: path => { redirects.push(path); throw Object.assign(new Error("redirect"), { path }); } },
    "@/lib/auth/access": { requireRole: async () => ({ client: contextClient(options), unit: { needsChoice: false }, membership, user: { id: "user-1" } }) },
    "@/lib/store/permissions": { storeCan: () => true },
  });
  return { context, redirects };
}

test("billing check failure fails closed on store routes and stays visible to billing page", async () => {
  const { context, redirects } = loadStoreContext({ billingError: { message: "RPC unavailable" } });
  await assert.rejects(context.requireStore(), error => error.path === "/loja/mensalidade?erro=verificacao");
  const billingContext = await context.requireStore(true);
  assert.equal(billingContext.billingCheckError, true);
  assert.equal(billingContext.blocked, false);
  assert.deepEqual(redirects, ["/loja/mensalidade?erro=verificacao"]);
});

test("store billing guard still distinguishes a confirmed block from an open store", async () => {
  const blocked = loadStoreContext({ blocked: true });
  await assert.rejects(blocked.context.requireStore(), error => error.path === "/loja/mensalidade?bloqueado=1");
  const clear = loadStoreContext();
  assert.equal((await clear.context.requireStore()).blocked, false);
});

test("paid retail CSV uses the active store and honors explicit export denial", async () => {
  const guards = [];
  const membership = { role: "store_staff", staff_profile: "vendedor", staff_permissions: {} };
  let queries = 0;
  const query = { select() { return this; }, eq() { return this; }, lte() { return this; }, order() { return this; }, range: async () => ({ data: [], error: null, count: 0 }) };
  const route = load("../src/app/loja/vendas-pagas/exportar/route.ts", {
    "@/lib/store/context": { requireStoreCan: async capability => {
      guards.push(capability);
      return { storeId: "store-1", membership, client: { from: () => { queries += 1; return query; } } };
    } },
    "@/lib/store/permissions": { storeCan },
    "@/lib/csv": { csvDateTime: String, csvMoney: String },
    "@/lib/csv-batches": { async auditedCsvBatchResponse(_client, _request, _scope, _name, _header, batches) {
      for await (const _batch of batches) { }
      return new Response("csv");
    } },
    "@/lib/store/daily-cash": { RETAIL_METHOD_LABELS: {}, shiftDay: day => day },
    "@/lib/store/retail-sales.mjs": { normalizeRetailSalesFilters: () => ({ invalidRange: false }) },
  });
  const request = new Request("https://example.test/loja/vendas-pagas/exportar");
  assert.equal((await route.GET(request)).status, 403);
  membership.staff_permissions = { financeiro_exportar: true };
  const response = await route.GET(request);
  assert.equal(response.status, 200);
  membership.staff_permissions = { financeiro_exportar: false };
  assert.equal((await route.GET(request)).status, 403);
  assert.deepEqual(guards, ["propostas_ler", "propostas_ler", "propostas_ler"]);
  assert.equal(queries, 1, "unauthorized export cannot reach the query");
});

test("every direct store billing check fails closed when its result is unknown", () => {
  const guardedFiles = [
    "../src/app/loja/caixa/exportar/route.ts",
    "../src/app/loja/recebiveis/exportar/route.ts",
    "../src/app/loja/repasses/exportar/route.ts",
    "../src/app/actions/payments.ts",
    "../src/app/actions/ux-wave.ts",
  ];
  for (const path of guardedFiles) {
    assert.match(readSource(new URL(path, import.meta.url)), /blockedError\s*\|\|\s*typeof blocked !== "boolean"/, `${path} must stop if the billing decision is unknown`);
  }
  assert.match(readSource(new URL("../src/lib/module-export-handler.ts", import.meta.url)), /blocked\.error\s*\|\|\s*typeof blocked\.data\s*!==\s*"boolean"/);
  assert.match(readSource(new URL("../src/app/loja/mensalidade/page.tsx", import.meta.url)), /billingCheckError &&/);
});

test("delivery updates cannot attach a store's record to another store's sale", () => {
  const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url))
    .filter(name => name.endsWith(".sql"))
    .map(name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"));
  const policyMigrations = migrations.filter(source => /create policy sale_deliveries_update/i.test(source));
  assert.ok(policyMigrations.some(source => /create policy sale_deliveries_update[\s\S]*?with check[\s\S]*?exists\s*\(\s*select 1 from public\.sales s where s\.id\s*=\s*(?:sale_deliveries\.)?sale_id and s\.store_id\s*=\s*\(select private\.current_store_id\(\)\)\s*\)/i.test(source)));
  const regression = readFileSync(new URL("./db/store-delivery-isolation.sql", import.meta.url), "utf8");
  assert.match(regression, /store A reassigned its delivery record to store B sale/);
});

test("delivery evidence requires selling permission and cannot be moved or erased", () => {
  const migrations = readdirSync(new URL("../supabase/migrations/", import.meta.url))
    .filter(name => name.endsWith(".sql"))
    .map(name => readFileSync(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"));
  const source = migrations.find(value => /guard_sale_delivery_update/i.test(value));
  assert.ok(source, "a migration must protect delivery evidence");
  assert.match(source, /private\.store_can\('vender'\)/);
  assert.match(source, /new\.sale_id\s+is distinct from\s+old\.sale_id/i);
  assert.match(source, /old\.delivered_on\s+is not null\s+and\s+new\.delivered_on\s+is null/i);
  assert.match(source, /create policy sale_deliveries_write[\s\S]*?private\.store_can\('vender'\)/i);
  const fixture = readFileSync(new URL("./db/sale-delivery-store-integrity.sql", import.meta.url), "utf8");
  assert.match(fixture, /cashier updated delivery evidence without selling capability/);
});
