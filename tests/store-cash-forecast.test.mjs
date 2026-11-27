import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const forecast = loadTs("src/lib/store/cash-forecast.ts", { zod, "@/lib/store/daily-cash": loadTs("src/lib/store/daily-cash.ts"),
  "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts") });
const today = "2026-11-26";
const dates = { from: today, to: "2026-11-30", valid: true };
const events = [
  { day: "2026-11-27", advances_cents: 8500, fees_cents: 0, estimated_cents: 0, topups_cents: 7000, unknown_fees: 0 },
  { day: "2026-11-29", advances_cents: 1800, fees_cents: 200, estimated_cents: 0, topups_cents: 0, unknown_fees: 0 },
  { day: "2026-11-30", advances_cents: 0, fees_cents: 0, estimated_cents: 2000, topups_cents: 0, unknown_fees: 1 },
];

test("forecast uses future dates up to 90 days and weeks clipped to the selected period", () => {
  const defaults = forecast.readForecastPeriod({}, today);
  assert.deepEqual(defaults, { from: today, to: "2026-12-26", limit: "2027-02-24", valid: true });
  assert.equal(forecast.readForecastPeriod({ de: "2026-11-25", ate: today }, today).valid, false);
  assert.deepEqual(forecast.forecastBuckets(events, dates, true), [
    { from: today, to: "2026-11-29", advances_cents: 10300, fees_cents: 200, estimated_cents: 0, topups_cents: 7000, unknown_fees: 0 },
    { from: "2026-11-30", to: "2026-11-30", advances_cents: 0, fees_cents: 0, estimated_cents: 2000, topups_cents: 0, unknown_fees: 1 },
  ]);
  assert.equal(forecast.forecastBuckets(events, dates, false).length, 3);
});

function client(days = events) {
  return { rpc: async (name, args) => {
    assert.equal(name, "store_cash_forecast");
    assert.deepEqual(args, { p_from: today, p_to: "2026-11-30" });
    return { data: { can_advances: true, can_fees: true, can_topups: true, undated_advances_cents: 2000, overdue_fees_cents: 5000, days } };
  } };
}

test("cash forecast rejects duplicate or out-of-range day rows", async () => {
  assert.ok(await forecast.loadCashForecast(client(), dates));
  assert.equal(await forecast.loadCashForecast(client([...events, events[0]]), dates), null);
  assert.equal(await forecast.loadCashForecast(client([{ ...events[0], day: "2026-12-01" }]), dates), null);
});

test("page leaves optional recharge outside the forecast difference and flags unresolved fees", async () => {
  const { default: Page } = loadTs("src/app/loja/financeiro/projecao/page.tsx", {
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "next/link": { __esModule: true, default: "Link" }, "@/components/finance-workspace": { FinanceHeading: "FinanceHeading", FinanceSummary: "FinanceSummary" },
    "@/lib/store/cash-forecast": forecast,
    "@/lib/store/context": { requireStoreAny: async permissions => {
      assert.deepEqual(permissions, ["repasses_ler", "mensalidade_ler", "consultas_recarregar"]);
      return { client: client(), membership: {}, storeName: "Loja sintética" };
    } },
    "@/lib/store/permissions": { storeCan: () => true }, "@/lib/ui/labels": { formatCents: String, formatDay: String, todayInBrazil: () => today },
  });
  const tree = await Page({ searchParams: Promise.resolve({ de: today, ate: dates.to, visao: "semana" }) });
  function descendants(node) {
    if (Array.isArray(node)) return node.flatMap(descendants);
    return typeof node === "object" && node ? [node, ...descendants(node.props?.children)] : [];
  }
  const nodes = descendants(tree);
  assert.deepEqual(nodes.filter(node => node.type === "td" && node.props["data-label"] === "Diferença prevista").map(node => node.props.children), ["10100", "—"]);
  assert.deepEqual(nodes.filter(node => node.type === "td" && node.props["data-label"] === "Recargas Pix opcionais").map(node => node.props.children), ["7000", "0"]);
  assert.deepEqual(nodes.find(node => node.type === "FinanceSummary").props.metrics.map(metric => metric.value), ["2000", "5000"]);
});
