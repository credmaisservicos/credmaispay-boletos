import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";

function loadPage(area, authorization) {
  const path = new URL(`../src/app/${area}/financeiro/page.tsx`, import.meta.url);
  const output = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const imports = {
    "react/jsx-runtime": jsx,
    "next/link": { __esModule: true, default: "Link" },
    "@/lib/store/daily-cash": { cashDay: (day) => day ?? "2026-11-25", sumTotals: (rows) => ({ amount_cents: rows.reduce((sum, row) => sum + row.amount_cents, 0) }) },
    "@/components/finance-workspace": { FinanceHeading: "FinanceHeading", FinanceSummary: "FinanceSummary", FinanceTools: "FinanceTools" },
    "@/components/ui": { ErrorNote: "ErrorNote" },
    "@/lib/operator/context": { requireOperator: authorization },
    "@/lib/operator/permissions": { operatorCan: (role, permission) => permission === "finance" && ["finance", "admin"].includes(role) },
    "@/lib/store/context": { requireStoreAny: authorization },
    "@/lib/store/permissions": { storeCan: (member, capability) => member.role === "store_admin" || member.staff_permissions?.[capability] === true },
    "@/lib/ui/labels": { formatCents: (value) => `BRL ${value}`, formatDay: String, todayInBrazil: () => "2026-11-25" },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", output)((id) => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected import ${id}`);
    return imports[id];
  }, module, module.exports);
  return module.exports.default;
}

function find(tree, type) {
  if (!tree) return [];
  if (Array.isArray(tree)) return tree.flatMap((item) => find(item, type));
  return [...(tree.type === type ? [tree.props] : []), ...find(tree.props?.children, type)];
}

test("the operator workspace keeps open exceptions, approvals and failed sends distinct", async () => {
  const page = loadPage("operador", async () => ({
    membership: { operator_role: "analyst" },
    client: { rpc: async (name) => ({
      error: null,
      data: name === "operator_reconciliation_summary"
        ? [{ kind: "payment_problem", item_count: 7 }]
        : [{ status: "awaiting_approval", amount_cents: 6500, item_count: 4 }, { status: "pending", amount_cents: 1000, item_count: 1 }, { status: "processing", amount_cents: 3000, item_count: 3 }, { status: "failed", item_count: 2 }, { status: "completed", item_count: 12 }],
    }) },
  }));
  const tree = await page();
  const metrics = find(tree, "FinanceSummary")[0].metrics;
  assert.deepEqual(metrics.map((metric) => metric.value), [7, 4, 2, 1, 3]);
  assert.ok(metrics.some((metric) => metric.href === "/operador/repasses?filtro=autorizadas#historico"));
  const links = find(tree, "FinanceTools").flatMap(({ items }) => items.map((item) => item.href));
  assert.ok(links.includes("/operador/conciliacao"));
  assert.ok(!links.includes("/operador/tesouraria") && !links.includes("/operador/custos") && !links.includes("/operador/cobrancas/lote"));
});

test("an authorized operator can return to their most recent financial review", async () => {
  const calls = [];
  const query = {
    select: () => query,
    eq: (...args) => { calls.push(args); return query; },
    order: () => query,
    limit: () => query,
    maybeSingle: async () => ({ data: { kind: "payment_problem", ref: "event-qa" }, error: null }),
  };
  const page = loadPage("operador", async () => ({
    user: { id: "operator-qa" },
    membership: { operator_role: "finance" },
    client: { rpc: async () => ({ data: [], error: null }), from: (table) => {
      assert.equal(table, "reconciliation_reviews");
      return query;
    } },
  }));
  const links = find(await page(), "FinanceTools").flatMap(({ items }) => items.map((item) => item.href));
  assert.deepEqual(calls, [["reviewed_by", "operator-qa"]]);
  assert.ok(links.includes("/operador/conciliacao?historico=1&tipo=payment_problem&ref=event-qa"));
});

test("the store workspace reads only the authorized unit and does not show zero after a failed read", async () => {
  const calls = [];
  const page = loadPage("loja", async (capability) => {
    assert.deepEqual(capability, ["repasses_ler", "caixa_ler", "financeiro_ler"]);
    return { storeId: "unit-qa", membership: { role: "store_staff", staff_permissions: { repasses_ler: true, caixa_ler: true, propostas_ler: true } }, client: { rpc: async (name, params) => {
      calls.push({ name, params });
      return name === "payout_summary" ? { error: { code: "offline" } } : { data: { sales: { amount_cents: 3500 } } };
    } } };
  });
  const tree = await page();
  assert.deepEqual(calls, [
    { name: "payout_summary", params: { p_store_id: "unit-qa" } },
    { name: "store_daily_cash", params: { p_store_id: "unit-qa", p_day: "2026-11-25" } },
  ]);
  const [payouts, cash] = find(tree, "FinanceSummary");
  assert.equal(payouts.label, "Antecipações da unidade");
  assert.equal(cash.metrics[1].label, "Antecipações creditadas no dia");
  assert.deepEqual(payouts.metrics.map((metric) => metric.value), ["Indisponível", "Indisponível", "Indisponível", "Indisponível"]);
  assert.deepEqual(cash.metrics.map((metric) => metric.value), ["Indisponível", "Indisponível", "Indisponível", "BRL 3500"]);
  assert.equal(payouts.metrics[0].href, "/loja/repasses?filtro=aprovacao&voltarDia=2026-11-25#extrato");
  assert.equal(cash.metrics[1].href, "/loja/repasses?credito=2026-11-25#credito");
  assert.equal(find(tree, "ErrorNote")[0].retry, true);
  const links = find(tree, "FinanceTools")[0].items.map((item) => item.href);
  assert.ok(links.includes("/loja/solicitacoes?filtro=vendidas"));
  assert.ok(links.includes("/loja/repasses?mes=2026-11#calendario"));
  assert.ok(!links.some((href) => href.includes("/loja/simulador") || href.includes("/loja/desempenho")));
});
