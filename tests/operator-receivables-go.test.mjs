import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import { loadTs } from "./_ts-module.mjs";

const sourcePath = new URL("../src/app/operador/financeiro/recebimentos/page.tsx", import.meta.url);
const receivables = loadTs("src/lib/operator/receivables.ts");

function loadReceivablesPage(authorization, runtime = {}) {
  const output = ts.transpileModule(readFileSync(sourcePath, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const imports = {
    "react/jsx-runtime": jsx,
    "next/link": { __esModule: true, default: "Link" },
    "@/components/operator/admin-ui": new Proxy({}, { get: (_target, key) => String(key) }),
    "@/components/op/icon": { Icon: "Icon" },
    "@/lib/operator/context": { requireOperator: authorization },
    "@/lib/operator/permissions": { operatorCan: (role, permission) => permission === "finance" && ["finance", "admin"].includes(role) },
    "@/lib/operator/receivables": receivables,
    "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map(), error: null }) },
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [], error: null }) },
    "@/lib/store/active-unit.mjs": { parseUnitId: value => /^[0-9a-f-]{36}$/i.test(value) ? value : null },
    "@/lib/store/daily-cash": { PAID_METHOD_LABELS: { pix: "Pix" } },
    "@/lib/ui/labels": { formatCents: value => `BRL ${value}`, formatDay: String, todayInBrazil: () => "2026-12-27" },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "process", "fetch", output)((id) => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected import ${id}`);
    return imports[id];
  }, module, module.exports, { env: runtime.env ?? {} }, runtime.fetch ?? globalThis.fetch);
  return module.exports.default;
}

function find(tree, type) {
  if (!tree) return [];
  if (Array.isArray(tree)) return tree.flatMap(item => find(item, type));
  if (typeof tree.type === "function") return find(tree.type(tree.props), type);
  return [...(tree.type === type ? [tree.props] : []), ...Object.values(tree.props ?? {}).flatMap(value => find(value, type))];
}

test("operator receivables forwards normalized filters and session to Go", async () => {
  const calls = [];
  const page = loadReceivablesPage(async () => ({
    membership: { operator_role: "analyst" },
    client: { auth: { getSession: async () => ({ data: { session: { access_token: "operator-token" } } }) } },
  }), {
    env: { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" },
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return { ok: true, json: async () => ({
        page: 2, total: 1,
        summary: [{ store_id: "123e4567-e89b-12d3-a456-426614174001", view: "pagos", installment_count: 1, amount_cents: 900 }],
        rows: [{ id: "323e4567-e89b-12d3-a456-426614174001", store_id: "123e4567-e89b-12d3-a456-426614174001", sale_id: "423e4567-e89b-12d3-a456-426614174001", installment_number: 1, due_on: "2026-12-01", amount_cents: 900, kind: "installment", period_day: "2026-12-26", status: "paid", paid_method: "pix" }],
      }) };
    },
  });
  const tree = await page({ searchParams: Promise.resolve({ ver: "pagos", loja: "123e4567-e89b-12d3-a456-426614174001", de: "2027-01-31", ate: "2027-01-01", q: "  Ana  ", pagina: "2" }) });
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, "/api/operador/financeiro/recebimentos");
  assert.equal(url.searchParams.get("today"), "2026-12-27");
  assert.equal(url.searchParams.get("store"), "123e4567-e89b-12d3-a456-426614174001");
  assert.equal(url.searchParams.get("filter"), "recebimentos:pagos");
  assert.equal(url.searchParams.get("q"), "Ana");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(url.searchParams.get("from"), "2027-01-01");
  assert.equal(url.searchParams.get("to"), "2027-01-31");
  assert.equal(calls[0].init.headers.authorization, "Bearer operator-token");
  assert.equal(calls[0].init.cache, "no-store");
  assert.ok(find(tree, "AdminTable").length);
});

test("operator receivables keeps the Next RPC fallback without Go configuration", async () => {
  const calls = [];
  const page = loadReceivablesPage(async () => ({
    membership: { operator_role: "analyst" },
    client: { rpc: async (name, params) => { calls.push({ name, params }); return { data: { page: 1, total: 0, summary: [], rows: [] }, error: null }; } },
  }));
  await page({ searchParams: Promise.resolve({}) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "operator_billing_installment_page");
  assert.equal(calls[0].params.p_filter, "recebimentos:proximos");
});

test("operator receivables falls back to the Next RPC after a Go outage", async () => {
  const rpcCalls = [];
  const page = loadReceivablesPage(async () => ({
    membership: { operator_role: "analyst" },
    client: {
      auth: { getSession: async () => ({ data: { session: { access_token: "operator-token" } } }) },
      rpc: async (name, params) => {
        rpcCalls.push({ name, params });
        return { data: { page: 1, total: 0, summary: [], rows: [] }, error: null };
      },
    },
  }), {
    env: { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" },
    fetch: async () => ({ ok: false, status: 503 }),
  });
  await page({ searchParams: Promise.resolve({}) });
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].name, "operator_billing_installment_page");
  assert.equal(rpcCalls[0].params.p_filter, "recebimentos:proximos");
});
