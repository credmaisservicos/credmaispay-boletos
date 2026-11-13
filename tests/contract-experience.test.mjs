import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
function load(file, overrides = {}) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", "FormData", code)(name => {
    if (name === "server-only" || name.endsWith(".css")) return {};
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (name === "react/jsx-runtime") return require(name);
    if (name === "lucide-react") return new Proxy({}, { get: (_, key) => String(key) });
    throw Error(`Unexpected import: ${name}`);
  }, module, module.exports, overrides.FormData ?? FormData);
  return module.exports;
}
function text(node) {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (Array.isArray(node)) return node.map(text).join("");
  if (typeof node === "object") return text(node.props?.children);
  return String(node);
}
function nodes(node, predicate) {
  if (Array.isArray(node)) return node.flatMap(n => nodes(n, predicate));
  if (!node || typeof node !== "object") return [];
  return [...(predicate(node) ? [node] : []), ...nodes(node.props?.children, predicate)];
}
const facts = { saleCents: 1500, entryCents: 500, count: 2, totalInstallmentsCents: 1000, firstDue: "2026-11-15", lastDue: "2026-12-15", frequency: "Mensal" };
function brief() {
  return load("../src/app/cliente/(app)/contract-flow.tsx", { "@/components/copy-button": {}, "@/components/billing/pix-qr": {}, "./pix-poll": {}, "@/lib/billing/entry-payment": load("../src/lib/billing/entry-payment.ts"), "./format": { money: n => `R$ ${(n / 100).toFixed(2)}`, dayLong: String } });
}
test("contract summary does not prescribe Pix or today for an entry whose method is not known", () => {
  const body = text(brief().ContractBrief({ facts }));
  assert.ok(body.includes("R$ 5.00"));
  assert.ok(!/no Pix|hoje/.test(body));
});
test("contract summary warns when installment amounts can vary by rounding", () => {
  const body = text(brief().ContractBrief({ facts: { ...facts, count: 3, installmentCents: 334, totalInstallmentsCents: 1000 } }));
  assert.match(body, /até|arredondamento|varia/i);
});
test("public acceptance reports unavailable configuration rather than silently ignoring the customer", async () => {
  const states = [];
  const { ContractAcceptForm } = load("../src/app/c/[token]/contract-form.tsx", { react: { useState: value => [value, n => states.push(n)] }, "next/navigation": { useRouter: () => ({ replace() { throw Error("Unexpected navigation"); } }) }, "@/lib/supabase/client": { createSupabaseBrowserClient: () => null } });
  const tree = ContractAcceptForm({ token: "a".repeat(43), sha256: "b".repeat(64) });
  await tree.props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.ok(states.some(value => typeof value === "string" && /possível|conexão|carregar/i.test(value)));
});
test("public acceptance recovers from a rejected database request without recording consent", async () => {
  const states = [];
  const { ContractAcceptForm } = load("../src/app/c/[token]/contract-form.tsx", { react: { useState: value => [value, n => states.push(n)] }, "next/navigation": { useRouter: () => ({ replace() { throw Error("Unexpected navigation"); } }) }, FormData: class { get() { return "Cliente QA"; } }, "@/lib/supabase/client": { createSupabaseBrowserClient: () => ({ rpc: async () => { throw Error("offline"); } }) } });
  await ContractAcceptForm({ token: "a".repeat(43), sha256: "b".repeat(64) }).props.onSubmit({ preventDefault() {}, currentTarget: null });
  assert.ok(states.includes(false));
  assert.ok(states.some(value => typeof value === "string" && /Sem conexão/.test(value)));
});
test("contract reader exposes the full saved clauses and a separate PDF without truncation", () => {
  const { ContractDocument } = load("../src/components/contracts/contract-document.tsx", { "@/app/cliente/(app)/sensitive-text": load("../src/app/cliente/(app)/sensitive-text.tsx") });
  const body = "1. COMPRA\nTexto <literal> da compra.\n\n2. VALORES\nTotal de R$ 15,00.\n\n8. ACEITE\nÚltima condição do documento.";
  const tree = ContractDocument({ body, pdfHref: "/c/token/contrato" });
  assert.ok(text(tree).includes("Texto <literal> da compra."));
  assert.ok(text(tree).includes("Última condição do documento."));
  assert.equal(nodes(tree, n => n.type === "a")[0].props.href, "/c/token/contrato");
  assert.equal(nodes(tree, n => n.props?.dangerouslySetInnerHTML).length, 0);
  assert.equal(nodes(tree, n => n.type === "div" && String(n.props?.className).includes("sensitive-value")).length, 0, "hiding amounts must not hide the contract clauses");
});
test("entry card links are recognized only on official Asaas invoice hosts", () => {
  const { entryCardLink } = load("../src/lib/billing/entry-payment.ts");
  assert.equal(entryCardLink("https://www.asaas.com/i/test123"), "https://www.asaas.com/i/test123");
  for (const value of ["000201010212PIX", "https://www.asaas.com.evil.invalid/i/test123", "javascript:alert(1)", null]) assert.equal(entryCardLink(value), null);
});
test("styled contract PDF preserves all clauses and prints the acceptance record with its integrity code", async () => {
  const pdf = load("../src/lib/pdf.ts");
  const { contractPdfResponse } = load("../src/lib/contracts/pdf.ts", { "@/lib/pdf": pdf });
  const hash = "a".repeat(64);
  const response = contractPdfResponse({ body: "1. COMPRA\nCliente: Rosângela.\n\n2. VALORES\nTotal: R$ 15,00", body_sha256: hash, template_version: 8, status: "accepted", accepted_at: "2026-11-13T01:00:00Z", accepted_name: "Rosângela" }, "contrato.pdf");
  const bytes = Buffer.from(await response.arrayBuffer()).toString("latin1");
  assert.ok(bytes.startsWith("%PDF-"));
  assert.ok(bytes.includes("Rosângela"));
  assert.ok(bytes.includes(hash));
  assert.ok(bytes.includes("1. COMPRA"));
  assert.match(bytes, /CredMaisPay/);
  assert.match(bytes, /0\.03 0\.4 0\.95/);
  assert.match(response.headers.get("cache-control"), /no-store/);
});
