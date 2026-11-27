import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import { loadTs } from "./_ts-module.mjs";

const terms = loadTs("src/lib/billing/payment-terms.ts");
const format = loadTs("src/lib/format.ts");
const values = { cashPriceCents: 10_000, saleAmountCents: 10_500, entryCents: 2_000 };

test("suggested terms show the known financed amount without inferring an exact total", () => {
  assert.deepEqual(terms.paymentComposition(values), [
    { label: "Preço à vista", cents: 10_000 },
    { label: "Comissão incluída", cents: 500 },
    { label: "Valor financiado", cents: 8_500 },
  ]);
});

test("approved terms use the persisted total in cents plus the entry", () => {
  assert.deepEqual(terms.paymentComposition({ ...values, totalInstallmentsCents: 9_814 }).slice(3), [
    { label: "Acréscimo das parcelas", cents: 1_314 },
    { label: "Total com entrada", cents: 11_814 },
  ]);
  assert.deepEqual(terms.paymentComposition({ saleAmountCents: 1000, entryCents: 0, totalInstallmentsCents: 1000 }), [
    { label: "Valor financiado", cents: 1000 },
    { label: "Acréscimo das parcelas", cents: 0 },
  ]);
  assert.deepEqual(terms.paymentComposition({ ...values, entryCents: 10_000, totalInstallmentsCents: 9_814 }), []);
  assert.deepEqual(terms.paymentComposition({ ...values, totalInstallmentsCents: null }), terms.paymentComposition(values));
});

function renderDecision(path, name, overrides) {
  const Icon = () => null;
  const { [name]: Form } = loadTs(path, {
    "react/jsx-runtime": jsxRuntime,
    react: { useActionState: () => [{}, async () => {}, false], useState: value => [value, () => {}], useRef: () => ({}), useEffect: () => {} },
    "lucide-react": { Check: Icon, MessageSquareWarning: Icon, X: Icon },
    "@/lib/billing/payment-terms": terms, "@/lib/ui/money": loadTs("src/lib/ui/money.ts"), "@/lib/format": format,
    "@/lib/ui/dates": { addDays: () => "2026-11-29" },
    "@/app/actions/applications": { reviewApplication: async () => { throw Error("render must not record a decision"); } },
  });
  return renderToStaticMarkup(Form({
    applicationId: "proposal", customerName: "Cliente QA", proposedAmount: 10_500, cashPrice: 10_000,
    proposedEntry: 2_000, proposedInstallmentCount: 3, proposedInstallmentCents: 3272,
    paymentFrequency: "monthly", defaultAddonRateBps: 417, maxInstallments: 12, today: "2026-11-22",
    ...overrides,
  }));
}

for (const [path, name] of [
  ["src/components/decision-form.tsx", "DecisionForm"],
  ["src/components/operator/credit-decision.tsx", "CreditDecision"],
]) {
  test(`${name} previews the fixed price, included commission and exact total before the human decision`, () => {
    const html = renderDecision(path, name);
    assert.match(html, /id="approved_sale_amount"[^>]*readonly/i);
    assert.match(html, /Preço à vista[\s\S]*R\$\s*100,00/);
    assert.match(html, /Comissão incluída[\s\S]*R\$\s*5,00/);
    assert.match(html, /Total com entrada[\s\S]*R\$\s*118,14/);
    assert.match(html, /CET anual.*contrato/);
    assert.doesNotMatch(html, /118,16/);

    const invalid = renderDecision(path, name, { proposedEntry: 10_000 });
    assert.match(invalid, /entrada precisa ser menor que o preço à vista/i);
    assert.doesNotMatch(invalid, /Total com entrada/);
  });
}

test("the store and operator decision summaries read the recorded total", () => {
  for (const panel of ["loja", "operador"]) {
    const path = new URL(`../src/app/${panel}/solicitacoes/[id]/page.tsx`, import.meta.url);
    const text = readFileSync(path, "utf8");
    assert.match(text, /paymentComposition\(\{[^}]*totalInstallmentsCents: decision\.approved_total_installments_cents/);
  }
});
