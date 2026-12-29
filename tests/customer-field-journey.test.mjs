import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

const { homePaymentFocus } = loadTs("src/app/cliente/(app)/payment-state.ts");
const payment = (saleId, { late = false, ...options } = {}) => ({
  purchase: { sale_id: saleId },
  due_on: late ? "2026-11-20" : "2026-11-30",
  late,
  ...options,
});
const review = new Set(["proof"]);
const updating = new Set(["updating"]);

test("home chooses a real payment and prioritizes an overdue instrument", () => {
  const future = payment("future", { number: 1 });
  const late = payment("late", { late: true, digitable_line: "12345" });
  const stale = payment("proof", { late: true, digitable_line: "12345" });
  assert.deepEqual(homePaymentFocus([stale, future, late], review, updating, true), { kind: "ready", item: late });
  assert.deepEqual(homePaymentFocus([stale, future], review, updating, true), { kind: "ready", item: future });
});

test("home highlights the proof under review before an update or unavailable instrument", () => {
  const unavailable = payment("unavailable");
  const proof = payment("proof", { pix: "stale" });
  const update = payment("updating", { boleto_url: "https://example.test/boleto" });
  assert.deepEqual(homePaymentFocus([unavailable, update, proof], review, updating, true), { kind: "review", item: proof });
  assert.deepEqual(homePaymentFocus([unavailable, update], review, updating, true), { kind: "updating", item: update });
  assert.deepEqual(homePaymentFocus([unavailable], review, updating, true), { kind: "awaiting", item: unavailable });
  assert.equal(homePaymentFocus([], review, updating, true), null);
});

test("home opens Pix in one tap and only offers an existing boleto Pix when the same charge has a valid code", async () => {
  const Pix = (props) => React.createElement("button", { "data-number": props.number, "data-boleto": Boolean(props.existingBoleto) }, props.label);
  const link = ({ children, ...props }) => React.createElement("a", props, children);
  const nothing = () => null;
  const sale = { sale_id: "sale-1", status: "active", product: "Compra", store: "Loja", installments: [], created_at: "2026-11-20" };
  let items = [];
  let reviewing = new Set();
  let boletoPix = null;
  let calls = [];
  const { default: Home } = loadTs("src/app/cliente/(app)/inicio/page.tsx", {
    "react/jsx-runtime": jsxRuntime, react: { Suspense: ({ children }) => children },
    "next/link": { default: link }, "lucide-react": new Proxy({}, { get: () => nothing }),
    "@/components/intent-link": { IntentLink: link },
    "@/components/orbyn/primitives": loadTs("src/components/orbyn/primitives.tsx", { "react/jsx-runtime": jsxRuntime }),
    "@/components/copy-button": { CopyButton: ({ label }) => React.createElement("button", null, label) },
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "sandbox" }) },
    "@/lib/bank/boleto-pix": { customerBoletoPix: async (...args) => { calls.push(args); return boletoPix; } },
    "@/lib/customer/session": {
      customerPaymentsAllowed: () => true, customerToken: async () => "session-fixture", openItems: () => items,
      requireCustomerOverview: async () => ({ name: "QA", purchases: [sale], requests: [] }),
      paymentUpdatePendingSales: () => new Set(), proofPendingSales: () => reviewing, purchaseOutstandingCents: () => 1, recentPayments: () => [],
    },
    "@/lib/customer/payments": { customerMonthSummary: () => ({}), customerPaymentProofs: () => [], customerPayments: () => [], paymentHref: () => "/cliente/pagamentos#detalhe" },
    "../installment-pix": { InstallmentPix: Pix }, "../progress": { Carne: nothing, Progress: nothing },
    "../proposals": { Proposals: nothing }, "../agreement-offers": { AgreementOffers: nothing },
    "../format": { money: String }, "./home-extras": { HomeExtras: nothing },
    "../navigation.mjs": { paymentListHref: () => "/cliente/pagamentos", supportHref: () => "/cliente/atendimento", requestThreadHref: () => "/cliente/atendimento" },
    "../payment-state": loadTs("src/app/cliente/(app)/payment-state.ts"),
  });
  const render = async () => renderToStaticMarkup(await Home({ searchParams: Promise.resolve({}) }));
  const payable = { ...payment("sale-1", { number: 2 }), purchase: sale, label: "Parcela 2/4", amount_cents: 5000 };
  items = [payable];
  assert.match(await render(), /data-number="2" data-boleto="false">Pagar próxima parcela com Pix/);
  assert.equal(calls.length, 0);
  items = [{ ...payable, boleto_url: "https://example.invalid/boleto", has_boleto_charge: true }];
  const manual = await render();
  assert.doesNotMatch(manual, /data-boleto/);
  assert.match(manual, /href="https:\/\/example.invalid\/boleto" target="_blank" rel="noreferrer">Abrir boleto/);
  boletoPix = { copyPaste: "FIXTURE", expiresAt: "2099-12-01T15:00:00Z", amountCents: 5000 };
  const shared = await render();
  assert.match(shared, /data-number="2" data-boleto="true">Pagar próxima parcela com Pix/);
  assert.match(shared, /href="https:\/\/example.invalid\/boleto" target="_blank" rel="noreferrer">Abrir boleto/);
  assert.deepEqual(calls.at(-1), ["session-fixture", "sale-1", 2, false, "sandbox"]);
  reviewing = new Set(["sale-1"]);
  calls = [];
  const paused = await render();
  assert.match(paused, /Comprovante em análise/);
  assert.doesNotMatch(paused, /data-boleto|Abrir boleto/);
  assert.equal(calls.length, 0);
});

test("Rua has three tabs and marks related pages in their home section", () => {
  const require = createRequire(import.meta.url);
  const source = readSource(new URL("../src/app/rua/field-nav.tsx", import.meta.url));
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  let pathname;
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => {
    if (name === "next/navigation") return { usePathname: () => pathname };
    if (name === "next/link") return { default: "a" };
    if (name === "lucide-react") return new Proxy({}, { get: () => "span" });
    return require(name);
  }, module, module.exports);
  for (const [path, current] of [
    ["/rua", "/rua"], ["/rua/agenda", "/rua"], ["/rua/nova", "/rua"],
    ["/rua/oportunidades/um/ficha", "/rua/oportunidades"],
    ["/rua/metas", "/rua/comissoes"], ["/rua/comissoes", "/rua/comissoes"],
  ]) {
    pathname = path;
    const html = renderToStaticMarkup(React.createElement(module.exports.FieldModuleNav));
    assert.deepEqual([...html.matchAll(/<a[^>]+href="([^"]+)"/g)].map(match => match[1]), ["/rua", "/rua/oportunidades", "/rua/comissoes"]);
    assert.deepEqual([...html.matchAll(/<a[^>]+aria-current="page"[^>]+href="([^"]+)"|<a[^>]+href="([^"]+)"[^>]+aria-current="page"/g)].map(match => match[1] ?? match[2]), [current]);
    for (const label of ["Hoje", "Contatos", "Ganhos"]) assert.match(html, new RegExp(`>${label}</a>`));
  }
});
