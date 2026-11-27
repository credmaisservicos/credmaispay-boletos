import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { storeCan } from "../src/lib/store/permissions.ts";

const ui = new Proxy({}, { get: (_target, key) => key === "__esModule" ? true : String(key) });
const jsx = (type, props) => ({ type, props });
const batchModule = { exports: {} };
const batchSource = readFileSync(new URL("../src/lib/queries/batch.ts", import.meta.url), "utf8");
new Function("require", "module", "exports", ts.transpileModule(batchSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(() => ({}), batchModule, batchModule.exports);
function nodes(tree, condition) {
  if (Array.isArray(tree)) return tree.flatMap((child) => nodes(child, condition));
  if (!tree || typeof tree !== "object") return [];
  return [...(condition(tree) ? [tree] : []), ...nodes(tree.props?.children, condition)];
}

const payouts = {
  awaiting_approval: [{ id: "waiting", amount_cents: 100, created_at: "2026-11-03T12:00:00Z" }],
  open: [
    { id: "approved", amount_cents: 200, created_at: "2026-10-30T15:00:00Z", approved_at: "2026-10-31T23:00:00Z", sales: { application_id: "application-1" } },
    { id: "undated", amount_cents: 400, created_at: "2026-11-04T15:00:00Z", approved_at: null },
    { id: "outside", amount_cents: 900, created_at: "2026-11-30T18:00:00Z", approved_at: "2026-11-30T18:00:00Z" },
  ],
  completed: [{ id: "received", amount_cents: 300, created_at: "2026-10-30T12:00:00Z", completed_at: "2026-11-08T01:00:00Z" }],
};

function page({ incomplete = false, additional = 0 } = {}) {
  const calls = [];
  const client = {
    from(table) {
      assert.equal(table, "store_payouts");
      const eq = {};
      return {
        select() { return this; },
        eq(name, value) { eq[name] = value; return this; },
        in() { return this; }, gte() { return this; }, lt() { return this; }, order() { return this; },
        async range(from, to) {
          calls.push({ table, from, ...eq });
          if (incomplete && eq.status === "awaiting_approval" && from > 0) return { data: null, error: { message: "offline" } };
          const all = payouts[eq.status ?? "open"];
          const rows = eq.status === "awaiting_approval" ? [...all, ...Array.from({ length: additional }, () => all[0])] : all;
          return { data: rows.slice(from, to + 1), error: null };
        },
      };
    },
    rpc(name, args) {
      if (name === "store_payout_account") {
        assert.equal(args.p_store_id, "unit-qa");
        return { async maybeSingle() { return { data: { payout_method: "pix" }, error: null }; } };
      }
      return Promise.resolve({ data: [], error: null });
    },
  };
  const imports = {
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" }, "next/link": { default: "Link" }, "lucide-react": ui,
    "@/lib/ui/search-params.mjs": { queryText: () => "" },
    "@/lib/store/list-filters": { storeListPage: () => 1, storeFilterDay: (value) => value ?? "" },
    "@/lib/store/context": { requireStoreCan: async (permission) => { assert.equal(permission, "repasses_ler"); return { client, storeId: "unit-qa", membership: { role: "store_admin" } }; } },
    "@/lib/store/permissions": { storeCan },
    "@/lib/store/advance-progress.mjs": {},
    "@/lib/queries/batch": batchModule.exports,
    "@/lib/ui/labels": { formatCents: String, formatDay: String, formatDateTime: String, STORE_PAYOUT_STATUS: {} },
    "@/lib/queries/payouts": {
      PAYOUT_FILTERS: { status: [], source: [] },
      readPayoutFilters: () => ({ status: { key: "todos" }, source: { key: "todas" } }),
      loadStorePayoutPage: async () => ({ rows: [], count: 0, page: 1, amount_cents: 0, by_customer: [] }),
    },
  };
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : ["2026-11-30T18:00:00Z"])); } }
  function evaluate(path) {
    const source = readFileSync(new URL(path, import.meta.url), "utf8");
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
  assert.ok(nodes(tree, (node) => node.props.href === "/loja/solicitacoes/application-1").length);
  assert.ok(nodes(tree, (node) => typeof node.props.href === "string" && node.props.href.includes("credito=2026-11-07")).length, "the credit is on the Brasília calendar day");
  assert.ok(nodes(tree, (node) => typeof node.props.href === "string" && node.props.href.includes("mes=2026-12")).length, "the estimate can reach the next month at the end of the current month");
  assert.ok(calls.every((call) => call.store_id === "unit-qa"));
  const daily = await render({ visao: "dia" });
  assert.equal(nodes(daily, (node) => node.props.className === "rp-cal-grid").length, 1);
  assert.equal(nodes(daily, (node) => node.props.className === "rp-plan-day").length, 3, "undated releases stay outside the calendar");
});

test("cash planning includes payouts beyond the first thousand", async () => {
  const { calls, render } = page({ additional: 1002 });
  const tree = await render({ visao: "semana" });
  const metrics = nodes(tree, (node) => node.type === "FinanceSummary" && node.props.label === "Planejamento do mês")[0].props.metrics;
  assert.deepEqual(metrics.map(({ value }) => value), ["100300", "200", "300"]);
  assert.ok(calls.some(({ from, status }) => from === 1000 && status === "awaiting_approval"));
});

test("a failed planning page shows an unavailable state instead of partial estimates", async () => {
  const tree = await page({ incomplete: true, additional: 1002 }).render({ visao: "semana" });
  assert.equal(nodes(tree, (node) => node.props.className === "rp-plan-week").length, 0);
  assert.ok(nodes(tree, (node) => node.type === "ErrorNote" && node.props.children.includes("planejamento")).length);
});
