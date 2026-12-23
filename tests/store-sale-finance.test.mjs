import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as progress from "../src/lib/store/advance-progress.mjs";
import { routeSource } from "./_source.mjs";

const source = (name) => readFileSync(new URL("../" + name, import.meta.url), "utf8");
const cardSource = source("src/components/store/advance-card.tsx");
const props = {
  sale: { status: "active", entry_cents: 0, entry_status: "none", sale_amount_cents: 10000, commission_cents: 500 },
  contract: { status: "accepted" },
  hasPayoutAccount: true,
  protocol: "CP-12345678",
};

function renderCard(overrides = {}) {
  const output = ts.transpileModule(cardSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const modules = {
    "react/jsx-runtime": jsx,
    "next/link": { __esModule: true, default: "a" },
    "@/lib/store/advance-progress.mjs": progress,
    "@/lib/ui/labels": { formatCents: (x) => "BRL " + x, formatDateTime: String, STORE_PAYOUT_STATUS: {} },
    "./store-extras.css": {},
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", output)((id) => modules[id], module, module.exports);
  return renderToStaticMarkup(jsx.jsx(module.exports.AdvanceCard, { ...props, payout: null, ...overrides }));
}

test("the sale breakdown shows gross, commission and the net estimate before a payout exists", () => {
  const html = renderCard();
  assert.match(html, /Valor bruto da venda<\/dt><dd>BRL 10000/);
  assert.match(html, /Comissão aplicada<\/dt><dd>BRL 500/);
  assert.match(html, /Valor previsto<\/dt><dd><strong>BRL 9500/);
  assert.doesNotMatch(html, /Referência da antecipação/);
});

test("the sale compares recorded net to expected net and links to its payout history", () => {
  const payout = { id: "payout-qa", status: "completed", amount_cents: 9400, created_at: "2026-11-20", approved_at: "2026-11-21", completed_at: "2026-11-22" };
  const html = renderCard({ payout });
  assert.match(html, /Valor enviado<\/dt><dd><strong>BRL 9400/);
  assert.match(html, /Líquido previsto pela venda<\/dt><dd>BRL 9500/);
  assert.match(html, /Diferença de BRL 100/);
  assert.match(html, /Referência da antecipação.*payout-qa/);
  assert.match(html, /\/loja\/repasses\?origem=antecipacao&amp;q=CP-12345678#extrato/);
});

test("the synthetic sales that have advances use the advance payout model", () => {
  const fixture = source("src/lib/preview/fixtures.ts");
  const sale = fixture.split("sales.push({")[1]?.split("});")[0] ?? "";
  assert.ok(sale.includes('payout_model: "advance"'));
});

test("the sale payout read is scoped to the authorized unit and the operator opens an exact reconciliation history by transfer", () => {
  const store = source("src/lib/store/load-application.ts");
  assert.match(store, /storeCan\(membership, "repasses_ler"\)\s*\?\s*client\.from\("store_payouts"\)\.select\("id,[^"]+"\)\.eq\("store_id", storeId\)\.eq\("sale_id", sale\.id\)/);
  assert.doesNotMatch(store.match(/\.from\("store_payouts"\)\.select\("[^"]+"\)/)?.[0] ?? "", /provider_transfer_id/);
  const operator = routeSource("src/app/operador/solicitacoes/[id]/page.tsx");
  assert.match(operator, /historico: "1", tipo: "payout_event", ref: advance\.provider_transfer_id/);
});

