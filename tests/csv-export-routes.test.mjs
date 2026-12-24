import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { readSource } from "./_source.mjs";

function load(file, imports = {}) {
  const module = { exports: {} };
  const source = readFileSync(new URL(file, import.meta.url), "utf8"); // raw: compiled
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(output, {
    module,
    exports: module.exports,
    Request,
    Response,
    URL,
    Intl,
    Date,
    require: (name) => {
      if (name in imports) return imports[name];
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return module.exports;
}

const csv = load("../src/lib/csv.ts", { "server-only": {} });
const membership = { active: true, role: "store_admin", store_id: "store-1" };
const access = { getAccessContext: async () => ({ membership, client: { rpc: async (name) => ({ data: name === "record_data_export" ? true : name === "store_billing_block" ? false : cash, error: null }) } }) };
const cash = {
  sales: { count: 0, amount_cents: 0, entry_cents: 0 },
  entries: [],
  installments: [],
  agreement_installments: { count: 0, amount_cents: 0 },
  retail_sales: { count: 0, amount_cents: 0, methods: [] },
  cancellations: { count: 0, amount_cents: 0 },
  payouts_created: { count: 0, amount_cents: 0 },
  payouts_completed: { count: 0, amount_cents: 0 },
  sellers: [{ name: "  =1+1", count: 1, amount_cents: 0 }],
};

test("daily cash CSV treats formula text after whitespace as plain text", async () => {
  const GET = load("../src/app/loja/caixa/exportar/route.ts", {
    "@/lib/auth/access": access,
    "@/lib/store/daily-cash": { cashDay: () => "2026-11-21", PAID_METHOD_LABELS: {}, RETAIL_METHOD_LABELS: {}, sellerName: (name) => name },
    "@/lib/store/cash-register": {},
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/ui/labels": {},
    "@/lib/csv": csv,
  }).GET;
  const url = "https://example.test/loja/caixa/exportar";
  const response = await GET({ url, nextUrl: new URL(url) });
  assert.equal(response.status, 200);
  assert.match(await response.text(), /;'  =1\+1;/);
});

test("payout CSV treats formula text after whitespace as plain text", async () => {
  const GET = load("../src/app/loja/repasses/exportar/route.ts", {
    "@/lib/auth/access": access,
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/queries/payouts": { readPayoutFilters: () => ({}), loadStorePayouts: async () => ({
      error: null,
      rows: [{ created_at: "2026-11-21T12:00:00Z", completed_at: null, customer_name: "  =1+1", protocol: "P-1", source: "installment", installment_number: 1, gross_cents: 100, commission_cents: 5, amount_cents: 95, status: "completed" }],
    }) },
    "@/lib/ui/labels": { PAYOUT_STATUS: { completed: { label: "Concluído" } }, payoutSourceLabel: () => "Parcela" },
    "@/lib/csv": csv,
  }).GET;
  const response = await GET(new Request("https://example.test/loja/repasses/exportar"));
  assert.equal(response.status, 200);
  assert.match(await response.text(), /;'  =1\+1;/);
});
