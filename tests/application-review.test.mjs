import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as format from "../src/lib/format.ts";
import * as terms from "../src/lib/billing/payment-terms.ts";
import * as money from "../src/lib/ui/money.ts";
import { loadTs } from "./_ts-module.mjs";

test("the application review keeps legal consent, exact values and distinct PF and company fields", () => {
  const { ApplicationReview } = loadTs("src/components/application-review.tsx", {
    "react/jsx-runtime": jsx, "lucide-react": { ReceiptText: () => null },
    "@/lib/format": format, "@/lib/billing/payment-terms": terms, "@/lib/ui/money": money,
  });
  const values = { full_name: "Pessoa QA", buyer_legal_name: "Empresa QA", buyer_cnpj: "00.000.000/0000-00", monthly_income: "1.500,01" };
  const proposal = { saleAmountCents: 150001, entryAmountCents: 0, count: 2, paymentFrequency: "monthly", totalCents: 150002 };
  const props = { values, proposal, onEdit: () => {}, consentRequired: true };
  const personal = renderToStaticMarkup(createElement(ApplicationReview, { ...props, buyerType: "individual" }, createElement("ul", {}, createElement("li", {}, "RG"))));
  assert.match(personal, /1\.500,01/);
  assert.match(personal, /750,01/);
  assert.match(personal, /Profissão \/ renda mensal/);
  assert.match(personal, /name="consent"/);
  assert.match(personal, /required=""/);
  assert.match(personal, /href="\/privacidade"/);
  assert.match(personal, /<li>RG<\/li>/);
  assert.doesNotMatch(personal, /Empresa QA/);
  const company = renderToStaticMarkup(createElement(ApplicationReview, { ...props, buyerType: "company", consentRequired: false }));
  assert.match(company, /Empresa QA/);
  assert.match(company, /Nome e CPF do representante/);
  assert.doesNotMatch(company, /required=""|Profissão \/ renda mensal/);
});
