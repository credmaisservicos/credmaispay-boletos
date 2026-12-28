import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";
import { loadTs } from "./_ts-module.mjs";

const labels = { formatCents: value => `BRL ${value}`, formatDay: String, todayInBrazil: () => "2026-11-25" };
const { financePeriod } = loadTs("src/lib/store/daily-cash.ts", {
  "@/lib/ui/labels": labels,
  "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"),
});

function loadPage(area, authorization, queueError = null, runtime = {}) {
  const path = new URL(`../src/app/${area}/financeiro/page.tsx`, import.meta.url);
  const output = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const imports = {
    "react/jsx-runtime": jsx,
    "next/link": { __esModule: true, default: "Link" },
    "@/app/actions/payments": { approveStoreAdvance: "approveStoreAdvance" },
    "@/components/op/icon": { Icon: "Icon" },
    "./operator-finance.css": {},
    "@/components/operator/admin-ui": new Proxy({}, { get: (_target, key) => String(key) }),
    "@/lib/store/daily-cash": { financePeriod },
    "@/components/finance-workspace": { FinanceHeading: "FinanceHeading", FinanceSummary: "FinanceSummary", FinanceTools: "FinanceTools" },
    "@/components/operator/related-nav": { OperatorRelatedNav: "OperatorRelatedNav" },
    "@/components/ui": { ErrorNote: "ErrorNote" },
    "@/lib/operator/context": { requireOperator: authorization },
    "@/lib/operator/permissions": { operatorCan: (role, permission) => permission === "finance" && ["finance", "admin"].includes(role) },
    "@/lib/store/context": { requireStoreAny: authorization },
    "@/lib/store/permissions": { storeCan: (member, capability) => member.role === "store_admin" || member.staff_permissions?.[capability] === true },
    "@/lib/ui/labels": labels,
    "@/lib/format": { formatMonth: (day) => `month ${day.slice(0, 7)}`, todayInBrazil: (offset = 0) => offset ? "2026-12-25" : "2026-11-25" },
    "@/lib/operator/finance-view": loadTs("src/lib/operator/finance-view.ts"),
    "@/lib/operator/receivables": loadTs("src/lib/operator/receivables.ts"),
    "@/lib/operator/payouts": { loadAdvanceQueue: async () => ({ rows: [], count: 0, page: 1, amount_cents: 0, gross_cents: 0, commission_cents: 0, oldest_at: null, error: queueError }) },
    "@/lib/queries/store-overdue": { readStoreOverdueFilters: () => ({ valid: true }), loadStoreOverdue: async () => ({ data: { count: 3 }, error: null }) },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", "process", "fetch", output)((id) => {
    assert.ok(Object.hasOwn(imports, id), `Unexpected import ${id}`);
    return imports[id];
  }, module, module.exports, { env: runtime.env ?? {} }, runtime.fetch ?? globalThis.fetch);
  return module.exports.default;
}

function find(tree, type) {
  if (!tree) return [];
  if (Array.isArray(tree)) return tree.flatMap((item) => find(item, type));
  if (typeof tree.type === "function") return find(tree.type(tree.props), type);
  // Props such as AdminHeading actions hold elements too, not only children.
  return [...(tree.type === type ? [tree.props] : []), ...Object.values(tree.props ?? {}).flatMap((value) => find(value, type))];
}

test("the operator workspace keeps open exceptions, approvals and failed sends distinct", async () => {
  const page = loadPage("operador", async () => ({
    membership: { operator_role: "analyst" },
    client: { from: () => ({ select: () => ({ eq: () => ({ then: resolve => resolve({ data: [], error: null }) }) }) }), rpc: async (name, params) => ({
      error: null,
      data: name === "operator_receivable_calendar"
        ? [{ due_on: "2026-11-25", installment_count: 5, amount_cents: 2000 }]
        : name === "operator_reconciliation_summary"
        ? [{ kind: "payment_problem", item_count: 7 }]
        : name === "operator_receivables_summary"
          ? (params.p_from ? [{ store_id: "s1", view: "pagos", installment_count: 2, amount_cents: 900 }]
            : [{ store_id: "s1", view: "proximos", installment_count: 5, amount_cents: 2000 }, { store_id: "s2", view: "atrasados", installment_count: 1, amount_cents: 300 }])
        : [{ status: "awaiting_approval", amount_cents: 6500, item_count: 4 }, { status: "pending", amount_cents: 1000, item_count: 1 }, { status: "processing", amount_cents: 3000, item_count: 3 }, { status: "failed", item_count: 2 }, { status: "completed", item_count: 12 }],
    }) },
  }));
  const tree = await page({ searchParams: Promise.resolve({}) });
  const metrics = find(tree, "AdminMetric");
  // Money first: paid this month, due in 7 days, late today and still owed to stores (awaiting, approved and sending).
  assert.deepEqual(metrics.map((metric) => metric.value), ["BRL 900", "BRL 2000", "BRL 300", "BRL 10500"]);
  const links = find(tree, "Link").map(({ href }) => href);
  assert.ok(links.includes("/operador/financeiro/recebimentos?ver=pagos&de=2026-11-01&ate=2026-11-25"));
  assert.ok(links.includes("/operador/financeiro/recebimentos?de=2026-11-25&ate=2026-12-01"));
  assert.equal(find(tree, "div").filter(el => el.role === "listitem").length, 7);
  // Pending work stays separate per kind and only when there is something to do.
  assert.ok(links.includes("/operador/conciliacao"));
  assert.ok(links.includes("/operador/repasses#a-aprovar"));
  assert.ok(links.includes("/operador/repasses?filtro=falhas#historico"));
  assert.ok(links.includes("/operador/tesouraria") && links.includes("/operador/movimentacoes"));
  assert.ok(!links.includes("/operador/custos") && !links.includes("/operador/cobrancas/lote"));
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
    client: { rpc: async () => ({ data: [], error: null }), from: (table) => table === "reconciliation_reviews" ? query : { select: () => ({ eq: () => ({ then: resolve => resolve({ data: [], error: null }) }) }) } },
  }));
  const links = find(await page({ searchParams: Promise.resolve({}) }), "Link").map(({ href }) => href);
  assert.deepEqual(calls, [["reviewed_by", "operator-qa"]]);
  assert.ok(links.some(href => href.includes("/operador/conciliacao?historico=1")));
});

test("the operator finance page forwards its session to Go and uses its read-only snapshot", async () => {
  const calls = [];
  const snapshot = {
    today: "2026-11-25", days: 7,
    paidRows: [{ store_id: "store-a", view: "pagos", installment_count: 2, amount_cents: 900 }],
    dueRows: [{ store_id: "store-a", view: "atrasados", installment_count: 1, amount_cents: 300 }],
    forecastRows: [{ due_on: "2026-11-25", installment_count: 5, amount_cents: 2000 }],
    payoutRows: [
      { status: "awaiting_approval", item_count: 4, amount_cents: 6500 },
      { status: "pending", item_count: 1, amount_cents: 1000 },
      { status: "processing", item_count: 3, amount_cents: 3000 },
    ],
    lastReview: null, treasury: { fees_cents: 200, expenses_paid_cents: 100 },
    monthlyFeesCents: 500, completedTransfersCents: 700,
    advanceQueue: { rows: [{ id: "advance-a", store_name: "Loja QA", amount_cents: 1000 }], error: false },
    installmentsCents: 10_000, agreementsCents: 5_000, entriesCents: 2_000,
  };
  const page = loadPage("operador", async () => ({
    membership: { operator_role: "finance" },
    client: {
      auth: { getSession: async () => ({ data: { session: { access_token: "operator-token" } } }) },
      from: () => ({ select: () => ({ eq: () => ({ order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) }),
    },
  }), null, {
    env: { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" },
    fetch: async (url, init) => {
      calls.push({ url: String(url), init });
      return { ok: true, json: async () => snapshot };
    },
  });
  const tree = await page({ searchParams: Promise.resolve({}) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://go-backend.internal:8080/api/operador/financeiro/resumo?periodo=7");
  assert.equal(calls[0].init.headers.authorization, "Bearer operator-token");
  assert.equal(calls[0].init.cache, "no-store");
  assert.deepEqual(find(tree, "AdminMetric").map(metric => metric.value), ["BRL 900", "BRL 2000", "BRL 300", "BRL 10500"]);
});

test("operator finance falls back to Next reads when the Go snapshot is unavailable", async () => {
  const calls = [];
  const query = {
    select: () => query, eq: () => query, is: () => query, gte: () => query, lte: () => query, order: () => query, range: () => query,
    then: resolve => Promise.resolve({ data: [], error: null }).then(resolve),
    maybeSingle: async () => ({ data: null, error: null }),
  };
  const page = loadPage("operador", async () => ({
    user: { id: "operator-qa" },
    membership: { operator_role: "finance" },
    client: {
      auth: { getSession: async () => ({ data: { session: { access_token: "operator-token" } } }) },
      from: () => query,
      rpc: async (name, params) => {
        calls.push([name, params]);
        if (name === "operator_treasury_summary") return { data: { fees_cents: 0, expenses_paid_cents: 0 }, error: null };
        return { data: [], error: null };
      },
    },
  }), null, {
    env: { GO_BACKEND_INTERNAL_URL: "http://go-backend.internal:8080" },
    fetch: async () => ({ ok: false, status: 503 }),
  });
  await page({ searchParams: Promise.resolve({}) });
  assert.deepEqual(calls.map(([name]) => name).sort(), [
    "operator_receivable_calendar", "operator_receivables_summary", "operator_receivables_summary", "operator_treasury_summary", "payout_status_summary",
  ].sort());
});

test("operator finance reports a failed last-review read instead of hiding it as no history", async () => {
  const query = {
    select: () => query, eq: () => query, order: () => query, limit: () => query,
    maybeSingle: async () => ({ data: null, error: { code: "offline" } }),
    then: resolve => Promise.resolve({ data: [], error: null }).then(resolve),
    is: () => query, gte: () => query, lte: () => query, range: () => query,
  };
  const page = loadPage("operador", async () => ({
    user: { id: "operator-qa" }, membership: { operator_role: "finance" },
    client: { from: () => query, rpc: async (name) => name === "operator_treasury_summary"
      ? { data: { fees_cents: 0, expenses_paid_cents: 0 }, error: null } : { data: [], error: null } },
  }));
  const tree = await page({ searchParams: Promise.resolve({}) });
  assert.equal(find(tree, "div").find(item => item.role === "alert")?.children, "Não foi possível consultar a última conferência.");
  assert.ok(!find(tree, "Link").some(({ href }) => href?.includes("historico=1")));
});

test("the store workspace reads only the authorized unit and does not show zero after a failed read", async () => {
  const calls = [];
  const page = loadPage("loja", async (capability) => {
    assert.deepEqual(capability, ["repasses_ler", "caixa_ler", "financeiro_ler"]);
    return { storeId: "unit-qa", membership: { role: "store_staff", staff_permissions: { repasses_ler: true, caixa_ler: true, propostas_ler: true } }, client: { rpc: async (name, params) => {
      calls.push({ name, params });
      return name === "payout_summary" ? { error: { code: "offline" } } : {
        data: [{ period: "current", starts_on: "2026-11-01", ends_on: "2026-11-25", sales_cents: 3500 }],
      };
    } } };
  });
  const tree = await page({ searchParams: Promise.resolve({}) });
  assert.deepEqual(calls, [
    { name: "payout_summary", params: { p_store_id: "unit-qa" } },
    { name: "store_finance_period", params: { p_from: "2026-11-01", p_to: "2026-11-25" } },
  ]);
  const [payouts, cash] = find(tree, "FinanceSummary");
  assert.equal(payouts.label, "Seu dinheiro hoje");
  assert.equal(cash.metrics[1].label, "Caiu na sua conta (antecipações)");
  // Without financeiro_ler the late-customer count is not read or shown.
  assert.deepEqual(payouts.metrics.map((metric) => metric.value), ["Indisponível", "Indisponível", "Indisponível"]);
  assert.deepEqual(cash.metrics.map((metric) => metric.value), ["Indisponível", "Indisponível", "Indisponível", "BRL 3500"]);
  assert.equal(payouts.metrics[0].href, "/loja/repasses?filtro=receber&voltarDia=2026-11-25#extrato");
  assert.equal(cash.metrics[1].href, undefined);
  assert.equal(find(tree, "ErrorNote")[0].retry, true);
  const links = find(tree, "FinanceTools")[0].items.map((item) => item.href);
  assert.ok(links.includes("/loja/solicitacoes?filtro=vendidas"));
  assert.ok(links.includes("/loja/repasses?mes=2026-11#calendario"));
  assert.ok(!links.some((href) => href.includes("/loja/simulador") || href.includes("/loja/desempenho")));
});

test("a date range compares adjacent equal periods and the legacy day still links to its entries", async () => {
  const calls = [];
  const page = loadPage("loja", async () => ({
    storeId: "unit-qa",
    membership: { role: "store_staff", staff_permissions: { caixa_ler: true, repasses_ler: true } },
    client: { rpc: async (name, params) => {
      calls.push([name, params]);
      return { data: name === "payout_summary" ? [] : [
        { period: "current", starts_on: params.p_from, ends_on: params.p_to, retail_cents: 500, payout_cents: 150, paid_cents: 250, sales_cents: 750 },
        { period: "previous", starts_on: "2026-11-02", ends_on: "2026-11-04", retail_cents: 450, payout_cents: 150, paid_cents: 350, sales_cents: 0 },
      ] };
    } },
  }));
  const tree = await page({ searchParams: Promise.resolve({ de: "2026-11-05", ate: "2026-11-07" }) });
  const cash = find(tree, "FinanceSummary")[1];
  assert.deepEqual(calls.at(-1), ["store_finance_period", { p_from: "2026-11-05", p_to: "2026-11-07" }]);
  assert.deepEqual(cash.metrics.map(metric => metric.detail), ["Anterior BRL 450 · BRL 50 a mais", "Anterior BRL 150", "Anterior BRL 350 · BRL 100 a menos", "Anterior BRL 0 · BRL 750 a mais"]);
  assert.ok(cash.metrics.every(metric => metric.href === undefined));
  const day = await page({ searchParams: Promise.resolve({ dia: "2026-11-12" }) });
  assert.equal(find(day, "FinanceSummary")[1].metrics[1].href, "/loja/repasses?credito=2026-11-12#credito");
  assert.deepEqual(calls.at(-1), ["store_finance_period", { p_from: "2026-11-12", p_to: "2026-11-12" }]);
});

test("invalid and repeated date filters fall back to the current month", () => {
  const today = "2026-11-25";
  const currentMonth = { from: "2026-11-01", to: today, invalid: true };
  assert.deepEqual(financePeriod({ de: ["2026-11-25"], ate: today }, today), currentMonth);
  assert.deepEqual(financePeriod({ de: "2026-11-27", ate: "2026-11-27" }, today), currentMonth);
  assert.deepEqual(financePeriod({ de: "2026-02-29", ate: today }, today), currentMonth);
  assert.deepEqual(financePeriod({ de: "0001-01-01", ate: today }, today), currentMonth);
});

test("failure to read the forecast or approval queue never looks like an empty queue", async () => {
  const calls = [];
  const page = loadPage("operador", async () => ({
    membership: { operator_role: "finance" },
    client: { rpc: async (name, params) => {
      calls.push([name, params]);
      return name === "operator_receivable_calendar" ? { error: true, data: null } : { data: [], error: null };
    } },
  }), "failed");
  const tree = await page({ searchParams: Promise.resolve({ periodo: "30" }) });
  assert.deepEqual(calls.filter(([name]) => name === "operator_receivable_calendar"), [
    ["operator_receivable_calendar", { p_from: "2026-11-25", p_to: "2026-12-24" }],
  ]);
  assert.equal(calls.filter(([name]) => name === "operator_receivables_summary").length, 2);
  assert.equal(find(tree, "AdminMetric")[1].value, "Indisponível");
  assert.ok(find(tree, "div").some(el => el.role === "alert"));
  assert.doesNotMatch(JSON.stringify(tree), /Nenhuma antecipação aguardando aprovação/);
});
