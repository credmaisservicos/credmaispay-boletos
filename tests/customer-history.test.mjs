import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const root = new URL("../src/app/cliente/(app)/", import.meta.url);
const jsx = (type, props) => ({ type, props: props ?? {} });
const elements = (node) => Array.isArray(node) ? node.flatMap(elements) : node && typeof node === "object" ? [node, ...elements(node.props?.children)] : [];

function historyHarness(query = "status=pagos") {
  let current = new URL(`https://example.test/cliente/pagamentos?${query}#historico`);
  const navigations = [];
  const replacements = [];
  const window = {
    get location() { return current; },
    history: { replaceState(_state, _unused, path) { replacements.push(path); current = new URL(path, current); } },
  };
  const overrides = {
    "react": { useTransition: () => [false, (work) => work()] },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next/navigation": { useSearchParams: () => current.searchParams, useRouter: () => ({ replace: (url) => navigations.push(url) }) },
    "next/link": { default: "link" },
    "@/components/intent-link": { IntentLink: "link" },
    "lucide-react": { CheckCircle2: "check", Receipt: "receipt" },
    "../format": { dayLong: (day) => day, money: (cents) => `${cents}` },
  };
  function load(file) {
    const source = readFileSync(new URL(file, root), "utf8");
    const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    const module = { exports: {} };
    vm.runInNewContext(output, { module, exports: module.exports, URLSearchParams, window, require: (name) => name in overrides ? overrides[name] : name === "../payment-period" ? load("payment-period.ts") : require(name) });
    return module.exports;
  }
  const { PaymentHistory, PaymentTabs } = load("pagamentos/payment-history.tsx");
  const payments = [
    { key: "old", day: "2025-10-01", label: "Old", saleId: "a", product: "TV", cents: 100, receipt: "parcela=1" },
    { key: "recent", day: "2026-11-01", label: "Recent", saleId: "b", product: "Sofa", cents: 200, receipt: "parcela=2" },
    { key: "unknown", day: null, label: "Unknown", saleId: "a", product: "TV", cents: 300, receipt: "entrada=1" },
  ];
  const proofs = [
    { key: "sent-a", saleId: "a", product: "TV", day: "2026-11-04", answeredDay: null, status: "open", href: "/cliente/atendimento#pedido-sent-a" },
    { key: "sent-b", saleId: "b", product: "Sofa", day: "2026-10-04", answeredDay: "2026-11-01", status: "answered", href: "/cliente/atendimento#pedido-sent-b" },
  ];
  const render = () => elements(PaymentHistory({ payments, proofs, purchases: [{ id: "a", product: "TV" }, { id: "b", product: "Sofa" }], today: "2026-11-06" }));
  const tabs = () => elements(PaymentTabs({ status: "pagos", counts: { atraso: 2, aberto: 3, pagos: 3 }, monthCounts: { "2026-11": { atraso: 1, aberto: 2, pagos: 1 } }, purchaseIds: ["a", "b"] }));
  return { render, tabs, navigations, replacements, get url() { return current; }, restore(url) { current = new URL(url); } };
}

test("history filters update URL and results without server navigation or scroll operations", () => {
  const app = historyHarness();
  app.render().find((node) => node.props.id === "history-period").props.onChange({ target: { value: "2026-11" } });
  assert.equal(app.navigations.length, 0);
  assert.equal(app.replacements.length, 1);
  assert.equal(app.url.search, "?status=pagos&periodo=2026-11");
  assert.equal(app.url.hash, "#historico");
  assert.equal(app.render().find((node) => node.props.role === "status").props.children[0].props.children[0], 1);
  app.render().find((node) => node.props.id === "history-purchase").props.onChange({ target: { value: "a" } });
  assert.equal(app.render().find((node) => node.props.role === "status").props.children[0].props.children[0], 0);
});

test("URL restored by back/forward controls filters, including empty months and invalid purchase", () => {
  const app = historyHarness("status=pagos&periodo=2026-11&compra=b");
  assert.equal(app.render().find((node) => node.props.id === "history-purchase").props.value, "b");
  app.restore("https://example.test/cliente/pagamentos?status=pagos&periodo=2024-02&compra=missing");
  assert.equal(app.render().find((node) => node.props.id === "history-period").props.value, "2024-02");
  assert.equal(app.render().find((node) => node.props.id === "history-purchase").props.value, "all");
  assert.ok(app.render().some((node) => node.type === "option" && node.props.value === "2024-02"));
  app.restore("https://example.test/cliente/pagamentos?status=pagos");
  assert.equal(app.render().find((node) => node.props.id === "history-period").props.value, "all");
  assert.equal(app.render().find((node) => node.props.role === "status").props.children[0].props.children[0], 3);
});

test("relative and year filters preserve dated and undated payment rules", () => {
  for (const [period, count] of [["d30", 1], ["d90", 1], ["2025", 1], ["invalid", 3]]) {
    const app = historyHarness(`status=pagos&periodo=${period}`);
    assert.equal(app.render().find((node) => node.props.role === "status").props.children[0].props.children[0], count);
  }
});

test("payment tabs follow local month changes so counts and destination URLs stay current", () => {
  const app = historyHarness();
  app.render().find((node) => node.props.id === "history-period").props.onChange({ target: { value: "2026-11" } });
  const links = app.tabs().filter((node) => node.type === "link");
  assert.deepEqual(links.map((node) => node.props.href), ["/cliente/pagamentos?status=atraso&periodo=2026-11", "/cliente/pagamentos?status=aberto&periodo=2026-11", "/cliente/pagamentos?status=pagos&periodo=2026-11"]);
  assert.deepEqual(links.map((node) => node.props.children[1].props.children), [1, 2, 1]);
  app.restore("https://example.test/cliente/pagamentos?status=pagos&periodo=2024-02");
  assert.deepEqual(app.tabs().filter((node) => node.type === "link").map((node) => node.props.children[1].props.children), [0, 0, 0]);
});

test("payment tabs preserve a purchase that belongs to the session", () => {
  const app = historyHarness("status=pagos&periodo=2026-11&compra=b");
  assert.ok(app.tabs().filter((node) => node.type === "link").every((node) => node.props.href.endsWith("&periodo=2026-11&compra=b")));
  app.restore("https://example.test/cliente/pagamentos?status=pagos&compra=missing");
  assert.ok(app.tabs().filter((node) => node.type === "link").every((node) => !node.props.href.includes("compra")));
});

test("proofs follow the purchase and submission month without increasing the paid total", () => {
  const app = historyHarness("status=pagos&periodo=2026-11&compra=a");
  let nodes = app.render();
  assert.equal(nodes.find((node) => node.props.role === "status").props.children[0].props.children[0], 0);
  assert.ok(nodes.some((node) => node.props.href === "/cliente/atendimento#pedido-sent-a"));
  assert.ok(!nodes.some((node) => node.props.href === "/cliente/atendimento#pedido-sent-b"));
  assert.ok(nodes.some((node) => node.type === "option" && node.props.value === "2026-10"), "a month with only proof submissions remains selectable");
  app.restore("https://example.test/cliente/pagamentos?status=pagos&periodo=2026-11&compra=b");
  nodes = app.render();
  assert.ok(!nodes.some((node) => node.props.href === "/cliente/atendimento#pedido-sent-b"), "the response date does not move a submitted proof into a later month");
});

test("the payment view keeps original and agreement receipts distinct and links back to the purchase", () => {
  const { customerPayments, paymentHref } = loadTs("src/lib/customer/payments.ts");
  const purchase = {
    sale_id: "a",
    product: "TV",
    entry_status: "paid",
    entry_cents: 500,
    installment_count: 2,
    installments: [{ number: 1, status: "paid", amount_cents: 700, due_on: "2026-11-03", paid_at: "2026-11-02T12:00:00Z" }],
    agreement: { installments: [{ number: 1, is_entry: true, status: "paid", amount_cents: 400, due_on: "2026-11-15", paid_at: "2026-11-14T12:00:00Z" }] },
  };
  const receipts = customerPayments({ purchases: [purchase] }).map(({ kind, receipt, dueOn, at }) => [kind, receipt, dueOn, at]);
  assert.deepEqual(receipts, [
    ["agreement", "acordo=1", "2026-11-15", "2026-11-14T12:00:00Z"],
    ["installment", "parcela=1", "2026-11-03", "2026-11-02T12:00:00Z"],
    ["entry", "entrada=1", null, null],
  ]);
  const href = new URL(paymentHref({ purchase, key: "a-Parcela 1/2", late: false }), "https://example.test");
  assert.equal(href.searchParams.get("compra"), "a");
  assert.equal(href.searchParams.get("item"), "a-Parcela 1/2");
});
