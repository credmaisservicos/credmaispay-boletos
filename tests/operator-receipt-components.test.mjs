import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import * as zod from "zod";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import { loadTs } from "./_ts-module.mjs";

const today = "2026-11-27", unit = randomUUID();
const segments = { STORE_SEGMENTS: { otica: "Ótica" } };
const portfolio = loadTs("src/lib/operator/portfolio-report.ts", { zod, "@/lib/store/active-unit.mjs": activeUnit, "@/lib/store/registration": segments });
const report = loadTs("src/lib/operator/receipt-components.ts", { zod, "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"), "./portfolio-report": portfolio });
const data = [{ month: "2026-11-01", received_cents: 9800, principal_cents: 4500, contract_charges_cents: 500,
  late_charges_cents: 350, unallocated_cents: 4450, missing_amount_count: 1, bureau_cost_cents: 600, refunds_cents: 0 }];
const usage = [{ month: "2026-11-01", statement_count: 2, input_tokens: 123, output_tokens: 45 }];
const params = { de: "2026-11-20", ate: "2026-11-25", loja: unit, segmento: "otica" };

test("receipts require balanced classification and preserve browser period and unit filters", async () => {
  const filters = report.readReceiptFilters(params, today);
  const client = values => ({ rpc: async (name, args) => {
    assert.equal(name, "operator_receipt_components");
    assert.deepEqual(args, { p_from: "2026-11-20", p_to: "2026-11-25", p_store_id: unit, p_segment: "otica" });
    return { data: values };
  } });
  assert.deepEqual(await report.loadReceiptComponents(client(data), filters), data);
  assert.equal(await report.loadReceiptComponents(client([{ ...data[0], unallocated_cents: 0 }]), filters), null);
  assert.equal(await report.loadReceiptComponents(client([{ ...data[0], month: "2026-10-01" }]), filters), null);
  assert.equal(await report.loadReceiptComponents(null, report.readReceiptFilters({ ...params, ate: "2026-11-29" }, today)), null);
  assert.equal(report.readReceiptFilters({}, today).from, "2026-11-01");
});

test("statement usage uses the same filters and rejects missing months and invalid totals", async () => {
  const filter = report.readReceiptFilters(params, today);
  const client = (data, error = null) => ({ rpc: async (name, args) => {
    assert.equal(name, "operator_statement_ai_usage");
    assert.deepEqual(args, { p_from: "2026-11-20", p_to: "2026-11-25", p_store_id: unit, p_segment: "otica" });
    return { data, error };
  } });
  assert.deepEqual(await report.loadStatementAiUsage(client(usage), filter), usage);
  assert.equal(await report.loadStatementAiUsage(client([{ ...usage[0], output_tokens: -1 }]), filter), null);
  assert.equal(await report.loadStatementAiUsage(client([{ ...usage[0], statement_count: 0 }]), filter), null);
  assert.equal(await report.loadStatementAiUsage(client([{ ...usage[0], month: "2026-10-01" }]), filter), null);
  assert.equal(await report.loadStatementAiUsage(client(usage, { message: "erro" }), filter), null);
  assert.equal(await report.loadStatementAiUsage(null, report.readReceiptFilters({ ...params, ate: "2026-11-29" }, today)), null);
});

test("the report shows measured statement usage, keeps failures independent and does not simulate costs", async () => {
  const calls = [];
  let preview = true;
  let failUsage = false;
  const { default: Page } = loadTs("src/app/operador/relatorios/recebimentos/page.tsx", {
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "next/link": { __esModule: true, default: "Link" },
    "@/components/finance-workspace": { FinanceHeading: "FinanceHeading", FinanceSummary: "FinanceSummary" },
    "@/components/ui": { ErrorNote: "ErrorNote" },
    "@/lib/operator/context": { requireOperatorPermission: async role => {
      assert.equal(role, "finance");
      return { client: { rpc: async (name, args) => {
        calls.push([name, args]);
        if (name === "operator_statement_ai_usage") return failUsage ? { error: { message: "erro" } } : { data: usage };
        return { data };
      } } };
    } },
    "@/lib/operator/receipt-components": report, "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [{ id: unit, name: "Loja sintética" }] }) },
    "@/lib/store/registration": segments, "@/lib/ui/labels": { formatCents: String, formatMonth: String, todayInBrazil: () => today },
  });
  const render = async () => JSON.stringify(await Page({ searchParams: Promise.resolve(params) }));
  const previewResult = await render();
  assert.deepEqual(calls, []);
  assert.match(previewResult, /Os indicadores de uso ficam disponíveis com os registros da operação/);
  assert.doesNotMatch(previewResult, /"children":123/);
  preview = false;
  const liveResult = await render();
  assert.deepEqual(calls.map(([name]) => name), ["operator_receipt_components", "operator_statement_ai_usage"]);
  assert.doesNotMatch(liveResult, /Não foi possível carregar o uso registrado/);
  assert.match(liveResult, /Leituras com uso registrado/);
  assert.match(liveResult, /"children":123/);
  assert.match(liveResult, /"children":45/);
  assert.match(liveResult, /Custo indisponível/);
  failUsage = true;
  const failedUsageResult = await render();
  assert.match(failedUsageResult, /Não foi possível carregar o uso registrado/);
  assert.match(failedUsageResult, /Recebimentos por data da baixa/);
  assert.match(failedUsageResult, /"children":"9800"/);
});
