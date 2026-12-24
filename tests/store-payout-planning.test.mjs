import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import * as payoutCalendar from "../src/lib/store/payout-calendar.ts";
import { storeCan } from "../src/lib/store/permissions.ts";
import { readSource } from "./_source.mjs";

const ui = new Proxy({}, { get: (_target, key) => key === "__esModule" ? true : String(key) });
const jsx = (type, props) => ({ type, props });
function nodes(tree, condition) {
  if (Array.isArray(tree)) return tree.flatMap((child) => nodes(child, condition));
  if (!tree || typeof tree !== "object") return [];
  return [...(condition(tree) ? [tree] : []), ...nodes(tree.props?.children, condition)];
}

const applicationId = "11111111-1111-4111-8111-111111111111";

function page({ incomplete = false, additional = 0 } = {}) {
  const calls = [];
  const client = {
    from(table) { assert.equal(table, "stores"); return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { parent_store_id: null }, error: null }) }; },
    rpc(name, args) {
      calls.push({ name, args });
      if (name === "store_payout_account") {
        assert.equal(args.p_store_id, "unit-qa");
        return { async maybeSingle() { return { data: { payout_method: "pix" }, error: null }; } };
      }
      if (name === "store_payout_calendar") {
        assert.deepEqual(args, { p_month: "2026-11-01" });
        if (incomplete) return Promise.resolve({ data: null, error: { message: "offline" } });
        return Promise.resolve({ data: {
          landed: [{ day: "2026-11-07", cents: 300 }],
          planning: [
            { day: "2026-11-01", kind: "expected", cents: 200, count: 1, first_generated: "2026-10-30", last_generated: "2026-10-30", application_id: applicationId },
            { day: "2026-11-03", kind: "awaiting", cents: 100 * (1 + additional), count: 1 + additional,
              first_generated: "2026-11-03", last_generated: "2026-11-03", application_id: null },
          ],
          undated_cents: 400,
        }, error: null });
      }
      return Promise.resolve({ data: [], error: null });
    },  };
  const imports = {
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" }, "next/link": { default: "Link" }, "lucide-react": ui,
    "@/lib/ui/search-params.mjs": { queryText: () => "" },
    "@/lib/store/list-filters": { storeListPage: () => 1, storeFilterDay: (value) => value ?? "" },
    "@/lib/store/context": { requireStoreCan: async (permission) => { assert.equal(permission, "repasses_ler"); return { client, storeId: "unit-qa", membership: { role: "store_admin" } }; } },
    "@/lib/store/permissions": { storeCan },
    "@/lib/store/advance-progress.mjs": {},
    "@/lib/store/payout-calendar": payoutCalendar,
    "@/lib/ui/labels": { formatCents: String, formatDay: String, formatDateTime: String, STORE_PAYOUT_STATUS: {} },
    "@/lib/queries/payouts": {
      PAYOUT_FILTERS: { status: [], source: [] },
      readPayoutFilters: () => ({ status: { key: "todos" }, source: { key: "todas" } }),
      loadStorePayoutPage: async () => ({ rows: [], count: 0, page: 1, amount_cents: 0, by_customer: [] }),
    },
  };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : ["2026-11-30T18:00:00Z"])); } }
  function evaluate(path) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
    const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } });
    const module = { exports: {} };
    new Function("require", "module", "exports", "Date", outputText)(
      (name) => imports[name] ?? (name.startsWith("@/components/") ? ui : {}), module, module.exports, Clock,
    );
    return module.exports;
  }
  imports["@/lib/store/load-payout-dashboard"] = evaluate("../src/lib/store/load-payout-dashboard.ts");
  const render = evaluate("../src/app/loja/repasses/page.tsx").default;
  return { calls, render: (params) => render({ searchParams: Promise.resolve({ mes: "2026-11", ...params }) }) };
}

test("cash planning uses the generation, reference deadline and confirmed credit days separately", async () => {
  const { calls, render } = page();
  const tree = await render({ visao: "semana" });
  const metrics = nodes(tree, (node) => node.type === "FinanceSummary" && node.props.label === "Planejamento do mês")[0].props.metrics;
  assert.deepEqual(metrics.map(({ value }) => value), ["100", "200", "300"]);
  assert.equal(nodes(tree, (node) => node.props.className === "rp-plan-week").length, 1);
  assert.ok(nodes(tree, (node) => node.props.href === "/loja/solicitacoes/" + applicationId).length);
  assert.ok(nodes(tree, (node) => typeof node.props.href === "string" && node.props.href.includes("credito=2026-11-07")).length, "the credit is on the Brasília calendar day");
  assert.ok(nodes(tree, (node) => typeof node.props.href === "string" && node.props.href.includes("mes=2026-12")).length, "the estimate can reach the next month at the end of the current month");
  assert.deepEqual(calls.filter(call => call.name === "store_payout_calendar"), [{ name: "store_payout_calendar", args: { p_month: "2026-11-01" } }]);
  const daily = await render({ visao: "dia" });
  assert.equal(nodes(daily, (node) => node.props.className === "rp-cal-grid").length, 1);
  assert.equal(nodes(daily, (node) => node.props.className === "rp-plan-day").length, 3, "undated releases stay outside the calendar");
});

test("cash planning includes payouts beyond the first thousand", async () => {
  const { calls, render } = page({ additional: 1002 });
  const tree = await render({ visao: "semana" });
  const metrics = nodes(tree, (node) => node.type === "FinanceSummary" && node.props.label === "Planejamento do mês")[0].props.metrics;
  assert.deepEqual(metrics.map(({ value }) => value), ["100300", "200", "300"]);
  assert.equal(calls.filter(call => call.name === "store_payout_calendar").length, 1);
});

test("a failed planning page shows an unavailable state instead of partial estimates", async () => {
  const tree = await page({ incomplete: true, additional: 1002 }).render({ visao: "semana" });
  assert.equal(nodes(tree, (node) => node.props.className === "rp-plan-week").length, 0);
  assert.ok(nodes(tree, (node) => node.type === "ErrorNote" && node.props.children.includes("planejamento")).length);
});
