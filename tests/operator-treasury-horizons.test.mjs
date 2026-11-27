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
const production = { status: "available", environment: "production", cents: -1000 };

test("forecast reads both rolling dates and rejects unsafe, invented or partial data", async () => {
  assert.deepEqual(await library.loadTreasuryHorizons(response(projection)), projection);
  assert.equal(await library.loadTreasuryHorizons(response({ ...projection, horizons: projection.horizons.slice(1) })), null);
  for (const change of [{ estimated_cents: 5000 }, { through_on: "2026-12-05" }, { payouts_undated_cents: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.equal(await library.loadTreasuryHorizons(response({ ...projection, horizons: [{ ...projection.horizons[0], ...change }, projection.horizons[1]] })), null);
  }
  assert.equal(await library.loadTreasuryHorizons({ rpc: async () => ({ error: { message: "synthetic failure" } }) }), null);
});

test("headroom subtracts dated and undated commitments and requires exact production evidence", () => {
  const [nextWeek, nextMonth] = projection.horizons;
  assert.equal(library.projectedHeadroom(production, nextWeek), -400);
  assert.equal(library.projectedHeadroom(production, nextMonth), null);
  assert.equal(library.projectedHeadroom({ ...production, environment: "sandbox" }, nextWeek), null);
  assert.equal(library.projectedHeadroom({ status: "unavailable" }, nextWeek), null);
  assert.equal(library.projectedHeadroom({ ...production, cents: Number.MAX_SAFE_INTEGER }, nextWeek), null);
});

test("Treasury uses the same authorized balance read for both horizons and keeps demo numbers out", async () => {
  let preview = false, balanceReads = 0;
  const calls = [];
  const { default: Page } = loadTs("src/app/operador/tesouraria/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { __esModule: true, default: "a" }, "lucide-react": { ChevronLeft: "i", ChevronRight: "i" },
    "@/components/operator/related-nav": { OperatorRelatedNav: () => null }, "@/components/operator/count-up": { CountUp: () => null },
    "@/components/finance-workspace": { FinanceHeading: () => null, FinanceSummary: () => null, FinanceTools: () => null },
    "@/components/ui": notes,
    "@/lib/operator/context": { requireOperatorPermission: async scope => {
      assert.equal(scope, "finance");
      return { membership: { operator_role: "finance" }, client: { rpc: async name => {
        calls.push(name);
        return { data: name === "operator_treasury_horizons" ? projection : null };
      } } };
    } },
    "@/lib/operator/treasury-horizons": library, "@/lib/operator/finance-view": { shiftMonth: () => "2026-12" },
    "@/lib/operator-modules-balance": { readOperatorBalance: async () => { balanceReads++; return preview ? { status: "unconfigured" } : production; } },
    "@/lib/operator-modules": { operatorMonthRange: () => null }, "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/ui/labels": labels, "./treasury-horizons": component,
  });
  const render = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  const page = await render();
  assert.match(page, /D\+7/);
  assert.match(page, /D\+30/);
  assert.match(page, /-400 c/);
  assert.match(page, /Sem histórico comparável/);
  assert.match(page, /Calendário de vencimentos futuros/);
  assert.equal(balanceReads, 1);
  assert.equal(calls.filter(name => name === "operator_treasury_horizons").length, 1);
  preview = true;
  const demo = await render();
  assert.match(demo, /A projeção usa registros da operação em produção/);
  assert.doesNotMatch(demo, /D\+7|-400 c/);
  assert.equal(calls.filter(name => name === "operator_treasury_horizons").length, 1);
});
