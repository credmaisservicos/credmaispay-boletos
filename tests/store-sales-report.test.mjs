import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const today = "2026-11-26";
const report = loadTs("src/lib/store/sales-report.ts", {
  zod, "@/lib/store/daily-cash": loadTs("src/lib/store/daily-cash.ts"), "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"),
  "@/lib/store/registration": { STORE_SEGMENTS: { otica: "Ótica" } },
});
const summary = { offset: 0, submitted: 2, approved: 1, rejected: 1, sales: 1, sales_cents: 125500, avg_minutes: 45 };
const payload = { periods: [summary, { ...summary, offset: 1, sales_cents: 900 }], insights: null, groups: [
  { dimension: "segment", channel: "credit", label: "otica", quantity: 1, amount_cents: 125500 },
  { dimension: "product", channel: "credit", label: "=Kit sintético", quantity: 1, amount_cents: 125500 },
  { dimension: "seller", channel: "retail", label: "Pessoa da loja", quantity: 2, amount_cents: 49900 },
] };

test("period supports arbitrary past end dates and comparison uses the adjacent equal period", () => {
  const historical = report.readSalesReportPeriod({ de: "2025-10-10", ate: "2026-11-15" }, today);
  assert.equal(historical.valid, true);
  assert.equal(historical.days, 402);
  assert.equal(historical.previousTo, "2025-10-09");
  const short = report.readSalesReportPeriod({ de: "2026-10-01", ate: "2026-10-01" }, today);
  assert.equal(short.previousFrom, "2026-09-30");
  assert.equal(report.readSalesReportPeriod({ desde: "2026-10-01" }, today).to, today);
  assert.equal(report.readSalesReportPeriod({ dias: "7" }, today).from, "2026-11-20");
  for (const invalid of [{ de: "2026-02-30", ate: today }, { de: today }, { de: today, ate: "2026-11-27" }, { de: today, ate: "2026-11-25" }])
    assert.equal(report.readSalesReportPeriod(invalid, today).valid, false);
});

function setup(data = payload, { allowed = true, audited = true } = {}) {
  const seen = [];
  const client = { rpc: async (name, args) => { seen.push([name, args]); return { data: name === "record_data_export" ? audited : data }; } };
  const { GET } = loadTs("src/app/loja/relatorios/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "store_admin", store_id: "qa-store" } }) },
    "@/lib/store/permissions": { storeCan: (_member, cap) => cap === "financeiro_ler" || allowed },
    "@/lib/store/sales-report": report, "@/lib/ui/labels": { todayInBrazil: () => today }, "@/lib/csv": loadTs("src/lib/csv.ts"),
  });
  const run = (dates = "de=2026-10-01&ate=2026-10-05") => GET(new Request(`https://example.invalid/loja/relatorios/exportar?${dates}&unidade=qa-store`));
  return { client, seen, run };
}

test("screen and CSV share the same period and scoped database report, with an export audit", async () => {
  const app = setup();
  await report.loadSalesReport(app.client, report.readSalesReportPeriod({ de: "2026-10-01", ate: "2026-10-05" }, today));
  const response = await app.run();
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /Segmento;2026-10-01;2026-10-05;Crediário;Ótica;1;1255,00/);
  assert.match(csv, /Produto;2026-10-01;2026-10-05;Crediário;'=Kit sintético/);
  assert.match(csv, /Vendedor;2026-10-01;2026-10-05;Balcão;Pessoa da loja;2;499,00/);
  assert.match(csv, /Indicador;2026-09-26;2026-09-30;Crediário;Vendas;1;9,00/);
  assert.deepEqual(app.seen.slice(0, 2), [false, true].map(p_export => ["store_sales_report", { p_from: "2026-10-01", p_to: "2026-10-05", p_export }]));
  assert.equal(app.seen[2][1].p_scope, "loja/relatorios");
  assert.equal(app.seen[2][1].p_row_count, 13);
});

test("invalid selection, authorization, a malformed report and missing audit produce no report download", async () => {
  assert.equal((await setup().run("de=2026-10-10&ate=2026-10-01")).status, 400);
  assert.equal((await setup().run("de=2026-10-01&de=2026-10-02&ate=2026-10-05")).status, 400);
  assert.equal((await setup(payload, { allowed: false }).run()).status, 403);
  for (const app of [setup({ ...payload, groups: null }), setup(payload, { audited: false })]) {
    const response = await app.run();
    assert.equal(response.status, 503);
    assert.equal(response.headers.has("Content-Disposition"), false);
  }
});

test("financial result exports posted deductions and leaves rows blank when access is restricted", async () => {
  const financial_result = { credit_cents: 10000, retail_cents: 2100, commission_cents: 700, fee_cents: 1300, consultation_cents: null, result_cents: null };
  const app = setup({ ...payload, financial_result });
  const response = await app.run();
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /Resultado financeiro;2026-10-01;2026-10-05;;Mensalidades;;'-13,00/);
  assert.match(csv, /Resultado financeiro;2026-10-01;2026-10-05;;Consultas de crédito;;\r\n/);
  assert.match(csv, /Resultado financeiro;2026-10-01;2026-10-05;;Resultado após tarifas e consultas;;\r\n/);
  assert.equal(app.seen.at(-1)[1].p_row_count, 19);
});
