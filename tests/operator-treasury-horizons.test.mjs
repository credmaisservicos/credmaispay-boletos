import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const labels = { formatCents: cents => `${cents} c`, formatDay: String, formatDateTime: String, todayInBrazil: () => "2026-11-27" };
const notes = { ErrorNote: ({ children }) => jsxRuntime.jsx("aside", { children }) };
const library = loadTs("src/lib/operator/treasury-horizons.ts", { zod, "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts") });
const component = loadTs("src/app/operador/tesouraria/treasury-horizons.tsx", {
  "react/jsx-runtime": jsxRuntime, "@/components/ui": notes,
  "@/lib/operator/treasury-horizons": library, "@/lib/ui/labels": labels,
});

const projection = {
  as_of: "2026-11-27", history_from: "2026-05-27", history_to: "2026-11-26",
  history: [
    { kind: "installment", observed_count: 2, observed_cents: 10000, on_time_cents: 5000 },
    { kind: "agreement", observed_count: 0, observed_cents: 0, on_time_cents: 0 },
  ],
  horizons: [
    { days: 7, through_on: "2026-12-04", scheduled_cents: 4000, estimated_cents: 2000,
      payouts_dated_cents: 500, payouts_undated_cents: 200, expenses_undated_cents: 700 },
    { days: 30, through_on: "2026-12-27", scheduled_cents: 10000, estimated_cents: null,
      payouts_dated_cents: 500, payouts_undated_cents: 200, expenses_undated_cents: 1700 },
  ],
};
const response = data => ({ rpc: async name => { assert.equal(name, "operator_treasury_horizons"); return { data }; } });

test("forecast reads both rolling dates and rejects unsafe, invented or partial data", async () => {
  assert.deepEqual(await library.loadTreasuryHorizons(response(projection)), projection);
  assert.equal(await library.loadTreasuryHorizons(response({ ...projection, horizons: projection.horizons.slice(1) })), null);
  for (const change of [{ estimated_cents: 5000 }, { through_on: "2026-12-05" }, { payouts_undated_cents: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.equal(await library.loadTreasuryHorizons(response({ ...projection, horizons: [{ ...projection.horizons[0], ...change }, projection.horizons[1]] })), null);
  }
  assert.equal(await library.loadTreasuryHorizons({ rpc: async () => ({ error: { message: "synthetic failure" } }) }), null);
});

test("the projection subtracts dated and undated commitments and never uses the account balance", () => {
  const [nextWeek, nextMonth] = projection.horizons;
  assert.equal(library.projectedResult(nextWeek), 600);
  assert.equal(library.projectedResult(nextMonth), null);
});

test("Treasury shows only the money of the app and keeps demo numbers out", async () => {
  let preview = false;
  const calls = [], filters = [];
  const payouts = new Proxy({}, { get: (_target, method) => (...args) => {
    if (method === "range") return Promise.resolve({ data: [{ amount_cents: 3000 }, { amount_cents: 1000 }], error: null });
    filters.push([method, ...args]);
    return payouts;
  } });
  const { default: Page } = loadTs("src/app/operador/tesouraria/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { __esModule: true, default: "a" }, "lucide-react": { ChevronLeft: "i", ChevronRight: "i" },
    "@/components/operator/related-nav": { OperatorRelatedNav: () => null }, "@/components/operator/count-up": { CountUp: () => null },
    "@/components/finance-workspace": { FinanceHeading: () => null, FinanceSummary: () => null, FinanceTools: () => null },
    "@/components/ui": notes,
    "@/lib/operator/context": { requireOperatorPermission: async scope => {
      assert.equal(scope, "finance");
      return { membership: { operator_role: "finance" }, client: { rpc: async name => {
        calls.push(name);
        return { data: { operator_treasury_horizons: projection, operator_treasury_summary: { net_cents: 9000, transfer_fees_cents: 100 } }[name] ?? null };
      }, from: table => { assert.equal(table, "store_payouts"); return payouts; } } };
    } },
    "@/lib/queries/batch": loadTs("src/lib/queries/batch.ts"), "@/lib/operator/treasury-horizons": library, "@/lib/operator/finance-view": { shiftMonth: () => "2026-12" },
    "@/lib/operator-modules": { operatorMonthRange: month => month ? { from: "2026-11-01", to: "2026-11-30" } : null }, "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/ui/labels": labels, "./treasury-horizons": component,
  });
  const render = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  const page = await render();
  assert.match(page, /D\+7/);
  assert.match(page, /D\+30/);
  assert.match(page, /<strong>600 c/);
  assert.match(page, /4900 c/);
  assert.deepEqual(filters.find(([method]) => method === "eq"), ["eq", "status", "completed"]);
  assert.doesNotMatch(page, /Disponível no Asaas/);
  assert.match(page, /Sem histórico comparável/);
  assert.match(page, /vencimentos futuros|Sem vencimentos futuros/);
  assert.equal(calls.filter(name => name === "operator_treasury_horizons").length, 1);
  preview = true;
  const demo = await render();
  assert.match(demo, /A projeção usa registros da operação em produção/);
  assert.doesNotMatch(demo, /D\+7|<strong>600 c/);
  assert.equal(calls.filter(name => name === "operator_treasury_horizons").length, 1);
});
