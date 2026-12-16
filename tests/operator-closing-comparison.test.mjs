import { readFileSync } from "node:fs";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const path = "src/lib/operator/closing-reconciliation.ts";
const comparisons = () => loadTs(path, {
  "@/lib/operator/reconciliation": loadTs("src/lib/operator/reconciliation.ts"),
  "@/lib/operator/movements": { movementHref: ({ view, month, reference, byReference }) => "/operator/" + view + "?" + new URLSearchParams({ month, reference, exact: String(byReference) }) },
});
const rows = {
  receipts: [], settlements: [], payouts: [], batches: [], operations: [], fees: [], unpairedSettlements: [],
};

test("receipts compare only actual posted events with the exact production payment ID", () => {
  const { closingComparisons } = comparisons();
  const report = closingComparisons("2026-11", {
    ...rows,
    receipts: [
      { payment_id: "pay_a", gross_cents: 8100, fee_cents: 90, received_at: "2026-11-01T03:00:01Z" },
      { payment_id: "pay_b", gross_cents: 500, fee_cents: 20, received_at: "2026-11-11T12:00:00Z" },
      { payment_id: "pay_c", gross_cents: 300, fee_cents: 10, received_at: "2026-11-11T12:00:00Z" },
    ],
    settlements: [
      { charge_id: "asaas:production:pay_a", outcome: "entry_paid", amount_cents: 8000 },
      { charge_id: "asaas:production:pay_a", outcome: "duplicate", amount_cents: 8100 },
      { charge_id: "asaas:sandbox:pay_b", outcome: "entry_paid", amount_cents: 500 },
      { charge_id: "asaas:production:pay_c", outcome: "entry_paid", amount_cents: 300 },
      { charge_id: "asaas:production:pay_c", outcome: "installment_paid", amount_cents: 300 },
    ],
  });
  assert.deepEqual(report.rows.map(({ status, difference }) => [status, difference]), [["difference", 100], ["missing", null], ["missing", null]]);
  assert.equal(report.receiptFees, 120);
  assert.match(report.rows[0].internalHref, /baixas-asaas.*pay_a.*true/);
});

test("a grouped transfer is compared once using its completed member amounts and verified DONE evidence", () => {
  const { closingComparisons } = comparisons();
  const report = closingComparisons("2026-11", {
    ...rows,
    payouts: [
      { id: "local-1", batch_id: "batch-1", provider_transfer_id: null, amount_cents: 550, completed_at: "2026-11-18T16:30:00Z" },
      { id: "local-2", batch_id: "batch-1", provider_transfer_id: null, amount_cents: 450, completed_at: "2026-11-18T16:30:00Z" },
      { id: "local-3", batch_id: null, provider_transfer_id: "asaas:production:tr_pending", amount_cents: 100, completed_at: "2026-11-19T16:30:00Z" },
      { id: "local-4", batch_id: null, provider_transfer_id: "asaas:sandbox:tr_test", amount_cents: 400, completed_at: "2026-11-19T16:30:00Z" },
    ],
    batches: [{ id: "batch-1", provider_transfer_id: "asaas:production:tr_group" }],
    operations: [
      { remote_id: "tr_group", amount_cents: 1010, result: { remoteStatus: "DONE" } },
      { remote_id: "tr_pending", amount_cents: 100, result: { remoteStatus: "PENDING" } },
    ],
  });
  assert.equal(report.rows.length, 2);
  assert.deepEqual(report.rows.map(({ internal, bank, difference, status }) => [internal, bank, difference, status]), [[1000, 1010, 10, "difference"], [100, null, null, "missing"]]);
  assert.match(report.rows[0].internalHref, /transferencias.*tr_group.*true/);
});

test("transfer fee comparisons preserve a valid zero and keep absent provider evidence blank", () => {
  const { closingComparisons } = comparisons();
  const report = closingComparisons("2026-11", {
    ...rows,
    fees: [
      { id: "fee-1", remote_id: "tr_1", transfer_fee_cents: 10, transfer_fee_recorded_at: "2026-11-02", result: { transferFeeCents: 0 } },
      { id: "fee-2", remote_id: "tr_2", transfer_fee_cents: 10, transfer_fee_recorded_at: "2026-11-03", result: null },
    ],
  });
  assert.deepEqual(report.rows.map(({ bank, difference, status }) => [bank, difference, status]), [[0, -10, "difference"], [null, null, "missing"]]);
});

test("the server checks finance access and preview before obtaining a privileged database client", async () => {
  const calls = [];
  const { readClosingComparisons } = loadTs(path, {
    "@/lib/operator/context": { requireOperatorPermission: async (permission) => { calls.push(permission); return {}; } },
    "@/lib/preview/client": { isPreviewMode: async () => true },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { calls.push("admin"); } },
  });
  assert.equal((await readClosingComparisons("2026-11")).status, "preview");
  assert.deepEqual(calls, ["finance"]);
});



test("the comparison CSV uses the requested month and publishes blanks for unpaired values", async () => {
  const calls = [];
  const { GET } = loadTs("src/app/operador/fechamento/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role: "operator", operator_role: "finance", active: true }, client: { rpc: async () => ({ data: true, error: null }) } }) },
    "@/lib/operator-modules": { operatorMonthRange: (m) => m === "2026-10" },
    "@/lib/operator/permissions": { operatorCan: (role) => role === "finance" },
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-25" },
    "@/lib/csv": loadTs("src/lib/csv.ts"),
    "@/lib/operator/closing-reconciliation": {
      CLOSING_CATEGORIES: { tarifas: { label: "Tarifas de transferência" } },
      readClosingComparisons: async (month) => {
        calls.push(month);
        return { status: "ok", receiptFees: 0, rows: [
          { category: "tarifas", reference: "tr_unpaired", date: "2026-10-02T12:00:00Z", bank: null, internal: 20, difference: null, detail: "Sem evidência", internalHref: "/operador/movimentacoes?mes=2026-10" },
          { category: "tarifas", reference: "tr_zero", date: "2026-10-02T12:00:00Z", bank: 0, internal: 20, difference: -20, detail: "Diferença" },
        ] };
      },
    },
  });
  const result = await GET(new Request("https://test.invalid/operador/fechamento/exportar?mes=2026-10&tipo=conferencia"));
  assert.equal(result.status, 200);
  assert.match(result.headers.get("content-disposition"), /conferencia-2026-10/);
  assert.deepEqual(calls, ["2026-10"]);
  const csv = await result.text();
  assert.match(csv, /tr_unpaired;;0,20;;Sem par comprovado/);
  assert.match(csv, /tr_zero;0,00;0,20;0,20;Sistema acima/);
});

test("the comparison export denies a read-only operator before loading evidence", async () => {
  let calls = 0;
  const { GET } = loadTs("src/app/operador/fechamento/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role: "operator", operator_role: "analyst", active: true } }) },
    "@/lib/operator-modules": { operatorMonthRange: () => true },
    "@/lib/operator/permissions": { operatorCan: () => false },
    "@/lib/operator/closing-reconciliation": { readClosingComparisons: async () => { calls += 1; } },
  });
  const result = await GET(new Request("https://test.invalid/operador/fechamento/exportar?mes=2026-10&tipo=conferencia"));
  assert.equal(result.status, 403);
  assert.equal(calls, 0);
});


test("the closing view shows matched totals and gives each missing record a scoped link", async () => {
  const source = readFileSync(new URL("../src/app/operador/fechamento/closing-reconciliation.tsx", import.meta.url), "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const imports = {
    "react/jsx-runtime": jsx, "next/link": { default: "a" },
    "@/components/operator/admin-ui": new Proxy({}, { get: (_target, key) => String(key) }),
    "@/components/list-pagination": { positivePage: () => 1, ListPagination: () => null },
    "@/components/ui": { ErrorNote: "div" },
    "@/components/ui/data-table": loadTs("src/components/ui/data-table.tsx", { "react/jsx-runtime": jsx }),
    "@/lib/ui/labels": { formatCents: (value) => String(value), formatDateTime: String },
    "@/lib/operator/closing-reconciliation": {
      CLOSING_CATEGORIES: { recebimentos: { label: "Recebimentos", basis: "Por referência" } },
      readClosingComparisons: async () => ({ status: "ok", receiptFees: 12, rows: [
        { category: "recebimentos", reference: "pay_matched", key: "1", date: "2026-10-01", bank: 1000, internal: 1000, difference: 0, status: "match", bankHref: "/operador/movimentacoes?referencia=pay_matched" },
        { category: "recebimentos", reference: "pay_open", key: "2", date: "2026-10-02", bank: 15, internal: null, difference: null, status: "missing", detail: "Sem baixa", bankHref: "/operador/movimentacoes?referencia=pay_open", internalHref: "/operador/movimentacoes?tipo=baixas-asaas&mes=2026-10&referencia=pay_open" },
      ] }),
    },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", output)((id) => imports[id], module, module.exports);
  const html = renderToStaticMarkup(await module.exports.ClosingReconciliation({ month: "2026-10" }));
  assert.match(html, /label="Asaas \u00b7 pares compar\u00e1veis" value="1000"/);
  assert.match(html, /Total bruto nos recibos Asaas<\/a>: 1015/);
  assert.match(html, /1 sem par/);
  assert.match(html, /referencia=pay_open/);
  assert.doesNotMatch(html, /pay_matched/);
});



test("an internal Asaas posting without a known receipt stays a pending comparison", () => {
  const { closingComparisons } = comparisons();
  const report = closingComparisons("2026-11", {
    ...rows,
    unpairedSettlements: [
      { charge_id: "asaas:production:pay_card", outcome: "installment_paid", amount_cents: 1900, processed_at: "2026-11-30T17:00:00Z" },
    ],
  });
  assert.deepEqual(report.rows.map(({ bank, internal, difference, status }) => [bank, internal, difference, status]), [[null, 1900, null, "missing"]]);
  assert.match(report.rows[0].internalHref, /baixas-asaas.*pay_card/);
  assert.equal(report.receiptFees, 0);
});



test("the month loader excludes internal postings whose receipt belongs to a different month", async () => {
  const seen = [];
  const newMonthEvents = ["pay_later", "pay_pending"].map((id) => ({
    charge_id: "asaas:production:" + id, outcome: "installment_paid", amount_cents: 300, processed_at: "2026-11-25T12:00:00Z",
  }));
  const db = { from(table) {
    const call = [];
    const proxy = new Proxy({}, { get: (_, name) => name === "then"
      ? (resolve) => resolve({ data: table === "provider_webhook_events" ? newMonthEvents : [], error: null })
      : (...args) => { call.push([name, ...args]); return proxy; } });
    seen.push([table, call]);
    return proxy;
  } };
  const { readClosingComparisons } = loadTs(path, {
    "@/lib/operator/context": { requireOperatorPermission: async () => ({ client: db }) },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/operator-modules": { operatorMonthRange: () => ({ from: "2026-11-01", to: "2026-11-30" }) },
    "@/lib/operator/reconciliation": loadTs("src/lib/operator/reconciliation.ts"),
    "@/lib/operator/movements": { movementHref: () => "/operador/movimentacoes" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => db },
    "@/lib/queries/batch": {
      selectAllPages: async (fetch) => fetch(0, 999),
      selectByIds: async (_client, table, _columns, ids, column, filters) => {
        if (table === "asaas_receipts") {
          assert.deepEqual(ids, ["pay_later", "pay_pending"]);
          assert.equal(column, "payment_id");
          assert.deepEqual(filters, { environment: "production" });
          return { data: [{ payment_id: "pay_later" }], error: null };
        }
        return { data: [], error: null };
      },
    },
  });
  const report = await readClosingComparisons("2026-11");
  assert.equal(report.status, "ok");
  assert.deepEqual(report.rows.map((row) => row.reference), ["pay_pending"]);
  assert.ok(seen.find(([table, calls]) => table === "provider_webhook_events" && calls.some(([method, column]) => method === "gte" && column === "processed_at")));
});

