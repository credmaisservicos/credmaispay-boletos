import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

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
  const render = () => elements(PaymentHistory({ payments, purchases: [{ id: "a", product: "TV" }, { id: "b", product: "Sofa" }], today: "2026-11-06" }));
  const tabs = () => elements(PaymentTabs({ status: "pagos", counts: { atraso: 2, aberto: 3, pagos: 3 }, monthCounts: { "2026-11": { atraso: 1, aberto: 2, pagos: 1 } } }));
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
