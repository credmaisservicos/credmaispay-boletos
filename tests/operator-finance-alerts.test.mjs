import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { operatorCan } from "../src/lib/operator/permissions.ts";

const require = createRequire(import.meta.url);
const components = new Proxy({}, { get: (_, name) => name === "__esModule" ? true : String(name) });

function load(path, imports = {}) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => {
    if (Object.hasOwn(imports, name)) return imports[name];
    if (name === "next/link") return { __esModule: true, default: "Link" };
    if (name === "react/jsx-runtime") return require(name);
    if (name.endsWith(".css")) return {};
    if (name === "lucide-react" || name.startsWith("@/components/") || name.startsWith("@/app/actions/")) return components;
    throw Error(`Unexpected import ${name}`);
  }, module, module.exports);
  return module.exports;
}

function nodes(tree, matches) {
  if (Array.isArray(tree)) return tree.flatMap(node => nodes(node, matches));
  if (!tree || typeof tree !== "object") return [];
  return [...(matches(tree) ? [tree] : []), ...nodes(tree.props?.children, matches)];
}

const text = tree => Array.isArray(tree) ? tree.map(text).join(" ") : tree && typeof tree === "object" ? text(tree.props?.children) : String(tree ?? "");
const reconciliation = load("../src/lib/operator/reconciliation.ts");

const makeAlert = (kind, ref, outcome, amount_cents) => ({
  kind, ref, outcome, amount_cents, happened_at: new Date(Date.now() - 7_200_000).toISOString(),
  store_id: null, store_name: null, charge_id: null,
});

test("alerts preserve the database total and open one exact reference with the same filter and page", async () => {
  const alerts = [
    makeAlert("payment_problem", "valor-1", "amount_below_installment", 0),
    makeAlert("payment_problem", "estorno-1", "asaas:PAYMENT_REFUNDED", null),
    makeAlert("payment_problem", "contestacao-1", "asaas:PAYMENT_CHARGEBACK_REQUESTED", null),
  ];
  const client = { rpc: async (name, args) => {
    if (name === "operator_reconciliation_summary") return { data: [{ kind: "payment_problem", item_count: 310, amount_cents: 40 }], error: null };
    assert.equal(name, "operator_reconciliation_page");
    assert.deepEqual(args, { p_kind: "payment_problem", p_page: 3 });
    return { data: { count: 310, page: 3, page_size: 100, items: alerts }, error: null };
  } };
  const page = load("../src/app/operador/conciliacao/page.tsx", {
    "@/components/operator/admin-ui": { AdminPagination: "AdminPagination" },
    "@/lib/operator/context": { requireOperator: async () => ({ client, membership: { operator_role: "analyst" } }) },
    "@/lib/operator/permissions": { operatorCan: () => false },
    "@/lib/ui/labels": { formatCents: value => `R$ ${value}`, formatDateTime: String, todayInBrazil: () => "2026-11-10" },
    "@/lib/operator/reconciliation": reconciliation,
    "@/lib/operator/finance-view": { reconciliationAge: () => "recente" },
    "./operator-reconciliation-actions": {
      OperatorReconciliationActions: "OperatorReconciliationActions",
      OperatorRecoverStuckPayout: "OperatorRecoverStuckPayout",
      OperatorReopenReview: "OperatorReopenReview",
      OperatorUncertainChargeActions: "OperatorUncertainChargeActions",
    },
  }).default;

  const tree = await page({ searchParams: Promise.resolve({ tipo: "payment_problem", pagina: "3", alerta: "payment_problem:contestacao-1" }) });
  const selected = nodes(tree, node => node.props?.id === "alerta-selecionado")[0];
  assert.ok(selected, "the referenced occurrence must be available on this page");
  assert.match(text(selected), /contestacao-1/);
  const rendered = text(tree);
  assert.match(rendered, /Divergência de valor/);
  assert.match(rendered, /Estorno/);
  assert.match(rendered, /Valor a confirmar/);
  assert.match(rendered, /R\$ 0(?:\s|$)/);
  assert.match(rendered, /Equipe indicada.*Financeiro/);
  for (const action of ["OperatorReconciliationActions", "OperatorRecoverStuckPayout", "OperatorReopenReview", "OperatorUncertainChargeActions"]) {
    assert.equal(nodes(tree, node => node.type === action).length, 0, `analyst must not render ${action}`);
  }
  assert.equal(selected.props.id, "alerta-selecionado");
  assert.match(text(selected), /contestacao-1/);
  const pager = nodes(tree, node => node.type === "AdminPagination")[0];
  assert.equal(pager.props.count, 310);
});

test("reconciliation CSV walks every page and keeps a known zero amount", async () => {
  const calls = [];
  let csvRows;
  let count = 101;
  const { GET } = load("../src/app/operador/conciliacao/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: "finance" },
      client: { rpc: async (name, args) => {
        calls.push([name, args]);
        const items = args.p_page === 1
          ? Array.from({ length: 100 }, (_, i) => makeAlert("unknown_charge", `ref-${i}`, "unknown_charge", 0))
          : [makeAlert("unknown_charge", "ref-100", "unknown_charge", null)];
        return { data: { count, page: args.p_page, page_size: 100, items }, error: null };
      } },
    }) },
    "@/lib/csv": { csvDateTime: String, csvMoney: String, auditedCsvResponse: (_client, _request, _scope, _name, _columns, rows) => { csvRows = rows; return new Response("ok"); } },
    "@/lib/operator/permissions": { operatorCan },
    "@/lib/operator/reconciliation": reconciliation,
  });
  const result = await GET(new Request("https://test/operador/conciliacao/exportar?tipo=unknown_charge"));
  assert.equal(result.status, 200);
  assert.deepEqual(calls, [1, 2].map(page => ["operator_reconciliation_page", { p_kind: "unknown_charge", p_page: page }]));
  assert.equal(csvRows.length, 101);
  assert.equal(csvRows[0][4], "0");
  assert.equal(csvRows[100][4], "");
  assert.equal((await GET(new Request("https://test/operador/conciliacao/exportar?tipo=constructor"))).status, 400);
  count = 1001;
  calls.length = 0;
  csvRows = undefined;
  assert.equal((await GET(new Request("https://test/operador/conciliacao/exportar"))).status, 413);
  assert.equal(calls.length, 1);
  assert.equal(csvRows, undefined);
});

test("finance compares the recorded charge with the reported payment only on the selected occurrence", async () => {
  const row = { ...makeAlert("payment_problem", "event-payment-42", "amount_below_charge", 0), charge_id: "asaas:production:pay_example" };
  const lookedUp = [];
  const client = {
    rpc: async (name) => ({ data: name === "operator_reconciliation_page" ? { count: 1, page: 1, items: [row] } : [], error: null }),
    from(table) {
      if (table === "operator_expenses") return new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: [], error: null }) : function chain() { return this; } });
      assert.equal(table, "bank_charge_history");
      const query = {
        select: () => query,
        eq: (column, value) => { lookedUp.push([column, value]); return query; },
        maybeSingle: async () => ({ data: { amount_cents: 13000 }, error: null }),
      };
      return query;
    },
  };
  const page = load("../src/app/operador/conciliacao/page.tsx", {
    "@/lib/operator/context": { requireOperator: async () => ({ client, membership: { operator_role: "finance" } }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/ui/labels": { formatCents: value => `BRL ${value}`, formatDateTime: String, todayInBrazil: () => "2026-11-10" },
    "@/lib/operator/reconciliation": reconciliation,
    "@/lib/operator/finance-view": { reconciliationAge: () => "recente" },
    "./operator-reconciliation-actions": {
      OperatorReconciliationActions: () => null,
      OperatorRecoverStuckPayout: () => null,
      OperatorReopenReview: () => null,
      OperatorUncertainChargeActions: () => null,
    },
  }).default;
  await page({ searchParams: Promise.resolve({}) });
  assert.deepEqual(lookedUp, []);
  const opened = await page({ searchParams: Promise.resolve({ alerta: "payment_problem:event-payment-42" }) });
  assert.deepEqual(lookedUp, [["charge_id", row.charge_id]]);
  const comparison = nodes(opened, node => node.props["aria-label"] === "Comparação entre sistema e Asaas")[0];
  assert.ok(comparison);
  assert.match(text(comparison), /Valor na emissão\s+BRL 13000/);
  assert.match(text(comparison), /Valor recebido no evento\s+BRL 0/);
});
