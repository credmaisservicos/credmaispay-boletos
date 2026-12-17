import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import ts from "typescript";

const installment = { number: 1, due_on: "2026-11-26", amount_cents: 3000, updated_cents: 3000, boleto_url: null, digitable_line: null, is_entry: false };

async function renderLink(item, overrides = {}) {
  const source = readFileSync(new URL("../src/app/pagar/[token]/page.tsx", import.meta.url), "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const imports = {
    "react/jsx-runtime": jsx,
    "next/image": { default: "Logo" }, "@/components/credcompras-identity": { CredComprasIdentity: "Logo" },
    "next/server": { connection: async () => {} },
    "lucide-react": { ExternalLink: "ExternalLink", ShieldCheck: "ShieldCheck" },
    "@/styles/cliente-home.css": {},
    "@/components/copy-button": { CopyButton: "CopyButton" },
    "@/app/cliente/(app)/bundle-pix": { BundlePix: "BundlePix" },
    "@/app/cliente/(app)/installment-pix": { InstallmentPix: "InstallmentPix" },
    "@/lib/bank/asaas": { getBankConfig: () => ({}) },
    "@/lib/supabase/public-rpc-view": { readPublicRpc: async () => ({ status: "ok", data: {
      today: "2026-11-25", protocol: "QA-1", store_name: "Loja sintética", installments: [], agreement_installments: [item], open_cents: 3000, payment_paused: false, ...overrides,
    } }) },
    "@/components/ui": { ErrorNote: "ErrorNote" },
    "@/components/finance-workspace": { FinanceSummary: "FinanceSummary" },
    "@/lib/ui/labels": { formatCents: String, formatDay: String },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", output)((name) => imports[name], module, module.exports);
  return module.exports.default({ params: Promise.resolve({ token: "A".repeat(43) }) });
}

function find(tree, type) {
  if (!tree) return [];
  if (Array.isArray(tree)) return tree.flatMap((item) => find(item, type));
  return [...((tree.type === type || (typeof tree.type === "function" && tree.type.name === type)) ? [tree.props] : []), ...find(tree.props?.children, type)];
}

test("a public agreement payment offers Pix only when there is no issued boleto", async () => {
  for (const item of [{ ...installment, boleto_url: "https://example.invalid/qa" }, { ...installment, digitable_line: "123" }]) {
    const page = await renderLink(item);
    assert.equal(find(page, "InstallmentPix").length, 0);
    assert.ok(find(page, "a").some((link) => link.href === "#acordo-1" && link.children === "Ver opções desta parcela"));
  }
  const page = await renderLink(installment);
  assert.equal(find(page, "InstallmentPix")[0].agreement, true);
});

const regularOpen = { ...installment, number: 1, due_on: "2026-11-20", has_boleto_charge: false, bundle_eligible: true };
const regularBoleto = { ...regularOpen, number: 2, boleto_url: "https://example.invalid/qa-regular", digitable_line: "12345", has_boleto_charge: true, bundle_eligible: false };
const agreementBoleto = { ...installment, boleto_url: "https://example.invalid/qa-agreement", digitable_line: "67890" };

test("an original installment with a manually registered boleto does not offer individual Pix", async () => {
  const page = await renderLink(agreementBoleto, { installments: [{ ...regularBoleto, has_boleto_charge: false }] });
  assert.equal(find(page, "InstallmentPix").length, 0);
  assert.ok(find(page, "BoletoActions").some((item) => item.line === "12345"));
});

function checkNoPaymentControls(page) {
  assert.equal(find(page, "InstallmentPix").length, 0);
  assert.equal(find(page, "BundlePix").length, 0);
  assert.equal(find(page, "BoletoActions").length, 0);
  assert.equal(find(page, "FinanceSummary")[0].metrics.length, 1);
  assert.ok(!find(page, "a").some((link) => link.children === "Ver opções desta parcela"));
  assert.ok(find(page, "p").some((item) => item.role === "status" && String(item.children).includes("pausad")));
}

test("a paused public payment keeps the balance and hides all payment controls even if the read contains stale codes", async () => {
  const open = { installments: [regularOpen, regularBoleto], open_cents: 9000 };
  checkNoPaymentControls(await renderLink(agreementBoleto, { ...open, payment_paused: true }));
  const reopened = await renderLink(agreementBoleto, { ...open, payment_paused: false });
  assert.equal(find(reopened, "BundlePix").length, 0);
  assert.equal(find(reopened, "InstallmentPix").length, 1);
  assert.equal(find(reopened, "FinanceSummary")[0].metrics.length, 2);
  assert.ok(find(reopened, "BoletoActions").some((item) => item.line === "67890"));
});

test("an insecure boleto URL does not create a payable shortcut or open a boleto", async () => {
  const blocked = { ...regularBoleto, boleto_url: "http://example.invalid/qa", digitable_line: null };
  const page = await renderLink(agreementBoleto, { installments: [blocked], agreement_installments: [] });
  assert.equal(find(page, "FinanceSummary")[0].metrics.length, 1);
  assert.ok(!find(page, "BoletoActions").some((item) => item.boleto || item.line));
  assert.ok(!find(page, "a").some((link) => link.children === "Ver opções desta parcela"));
});

test("uncertain pause data from a previous RPC version does not enable payment", async () => {
  const page = await renderLink(agreementBoleto, { payment_paused: undefined, installments: [regularOpen, regularBoleto] });
  checkNoPaymentControls(page);
});

test("public bundle lists only overdue installments marked eligible by the RPC", async () => {
  const installments = [regularOpen, regularBoleto, { ...regularOpen, number: 3, bundle_eligible: false },
    { ...regularOpen, number: 4, bundle_eligible: undefined }, { ...regularOpen, number: 5 }];
  const page = await renderLink(agreementBoleto, { installments });
  assert.deepEqual(find(page, "BundlePix").map((bundle) => bundle.items.map((item) => item.number)), [[1, 5]]);
  checkNoPaymentControls(await renderLink(agreementBoleto, { installments, payment_paused: true }));
});
