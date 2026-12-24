import * as format from "../src/lib/format.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { readSource } from "./_source.mjs";
const require = createRequire(import.meta.url);
function load(file, overrides = {}) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8"); // raw: compiled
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
  const labels = load("../src/lib/ui/labels.ts", { "../format.ts": format });
  return load("../src/app/cliente/(app)/contract-flow.tsx", { "@/components/copy-button": { CopyButton: "CopyButton" }, "@/components/billing/pix-qr": { PixQr: "PixQr" }, "./pix-poll": { PixPoll: "PixPoll" }, "./pix-code": { PixCode: "PixCode" }, "@/lib/ui/labels": labels, "@/lib/billing/entry-payment": load("../src/lib/billing/entry-payment.ts"), "@/lib/billing/payment-terms": load("../src/lib/billing/payment-terms.ts"), "./format": { money: n => `R$ ${(n / 100).toFixed(2)}`, dayLong: String } });
}
function saleLinksPanel(initialUrl, hasActiveLink, { hasPhone = true, hasEmail = false, phoneHint, emailHint } = {}) {
  return load("../src/components/store/sale-links-panel.tsx", {
    react: { useActionState: (_, initial) => [initial, () => {}, false] },
    "@/components/modal-action": { ModalAction: "ModalAction" },
    "@/app/actions/ux-wave": { shareSaleLinks() {} },
    "@/components/copy-button": { CopyButton() {} },
    "@/components/billing/pix-qr": { PixQr() {} },
  }).SaleLinksPanel({ saleId: "a0000000-0000-4000-8000-000000000001", hasPhone, hasEmail, phoneHint, emailHint, initialUrl, hasActiveLink });
}
test("contract summary does not prescribe Pix or today for an entry whose method is not known", () => {
  const body = text(brief().ContractBrief({ facts }));
  assert.ok(body.includes("R$ 5.00"));
  assert.ok(!/no Pix|hoje/.test(body));
});
test("contract summary shows exactly how uneven cents are distributed", () => {
  const body = text(brief().ContractBrief({ facts: { ...facts, count: 3, totalInstallmentsCents: 1001, installmentCents: 334 } }));
  assert.match(body, /2 primeiras de R\$ 3\.34 e 1 de R\$ 3\.33/);
});
test("acceptance shows the Pix deadline in Brasília across a UTC date boundary", () => {
  const page = brief().AcceptSuccess({ entry: { cents: 500, pix: "synthetic-code", expiresAt: "2026-11-28T00:15:00Z" }, firstDue: null, carneHref: "/cliente/compras", reminders: null, poll: false });
  assert.equal(nodes(page, n => n.type === "PixCode")[0].props.expiresAt, "2026-11-28T00:15:00Z");
});
test("customer money displays the shared BRL format without rounding cents", () => {
  const { money } = load("../src/app/cliente/(app)/format.ts", { "@/lib/format": format });
  assert.match(money(150001), /^R\$\s1\.500,01$/);
  assert.match(money(-1), /^-R\$\s0,01$/);
});
test("sale link panel shows the current QR and requires confirmation before replacing it", () => {
  const current = saleLinksPanel("https://example.test/c/current", true);
  const currentCheckbox = nodes(current, n => n.type === "input" && n.props.type === "checkbox")[0];
  assert.equal(currentCheckbox.props.required, true);
  assert.ok(text(current).includes("Confirmo que o link anterior deixará de funcionar"));
  assert.equal(nodes(current, n => n.type === "ModalAction" && n.props.label === "Substituir link e gerar QR").length, 1);

  const inaccessible = saleLinksPanel(undefined, true);
  const confirmations = nodes(inaccessible, n => n.type === "input" && n.props.type === "checkbox");
  assert.equal(confirmations.length, 2);
  assert.ok(confirmations.every(input => input.props.required));
  assert.equal(nodes(inaccessible, n => n.type === "ModalAction" && n.props.label === "Substituir link e gerar QR").length, 1);
});
test("sale link panel lets an email-only customer receive the contract link", () => {
  const emailOnly = saleLinksPanel(undefined, false, { hasPhone: false, hasEmail: true });
  assert.ok(text(emailOnly).includes("Enviar por e-mail"));
  assert.doesNotMatch(text(emailOnly), /WhatsApp/);
  const both = saleLinksPanel(undefined, false, { hasPhone: true, hasEmail: true });
  assert.deepEqual(nodes(both, n => n.type === "button" && n.props.name === "send").map(n => n.props.value), ["whatsapp", "email"]);
});
test("sale link panel shows the masked destinations and can replace its newly generated QR", () => {
  const panel = saleLinksPanel("https://example.test/c/current", false, {
    hasEmail: true, phoneHint: "(11) *****-2222", emailHint: "l***@example.test",
  });
  const body = text(panel);
  assert.ok(body.includes("(11) *****-2222"));
  assert.ok(body.includes("l***@example.test"));
  assert.equal(nodes(panel, n => n.type === "ModalAction" && n.props.label === "Substituir link e gerar QR").length, 1);
});
test("QR and channel selection reuse the active token and require confirmation before replacing it", async t => {
  const previousHost = process.env.STORE_HOST;
  process.env.STORE_HOST = "crediario.example";
  t.after(() => {
    if (previousHost === undefined) delete process.env.STORE_HOST;
    else process.env.STORE_HOST = previousHost;
  });
  const applicationId = "a0000000-0000-4000-8000-000000000001";
  const saleId = "a0000000-0000-4000-8000-000000000002";
  const savedToken = "A".repeat(43);
  const newToken = "B".repeat(43);
  let cookieToken = savedToken;
  let created = 0;
  let canAccept = true;
  let blocked = false;
  const recorded = [];
  const sent = [];
  let providerResult = "accepted";
  let sale = { application_id: applicationId };
  const client = {
    from(table) {
      return {
        select() { return this; }, eq() { return this; }, is() { return this; }, gt() { return this; }, order() { return this; }, limit() { return this; },
        async maybeSingle() { return { data: table === "sales" ? sale : { token_hash: "active-hash" }, error: null }; },
      };
    },
    async rpc(name, args) {
      if (name === "store_billing_block") return { data: blocked, error: null };
      if (name === "create_portal_link") { created++; return { data: newToken, error: null }; }
      if (name === "record_sale_links_sent") recorded.push(args.p_channels);
      return { data: null, error: null };
    },
  };
  const { shareSaleLinks } = load("../src/app/actions/ux-wave.ts", {
    zod: require("zod"),
    "@/lib/store/application-list-return": load("../src/lib/store/application-list-return.ts"),
    "next/cache": { revalidatePath() {} },
    "next/headers": { cookies: async () => ({ get: () => ({ value: cookieToken }), set() {} }) },
    "next/navigation": { redirect() { throw Error("Unexpected redirect"); } },
    "@/lib/billing/portal-link": { portalLinkCookieName: () => "portal", portalLinkTokenHash: token => token === savedToken ? "active-hash" : null, async rememberPortalLink() {} },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, store_id: "store", role: "store_admin" } }) },
    "@/lib/operator/permissions": { operatorCan: () => false },
    "@/lib/store/permissions": { storeCan: (_, capability) => capability === "propostas_aceite" ? canAccept : capability === "propostas_complementar" && !canAccept },
    "@/lib/ai/document-precheck": { runDocumentPrecheck: async () => "not_allowed" },
    "@/lib/bank/entry-charge": { ENTRY_METHODS: [], issueEntryCharge: async () => "failed" },
    "@/lib/bank/pix-automatic": { startEntryAuthorization: async () => "failed" },
    "@/lib/messages/welcome": { sendSaleLinks: async (...args) => { sent.push(args); return providerResult; } },
    "@/lib/ui/money": { parseMoneyCents: () => 0 },
  });
  const form = (replace, send = "qr") => ({ get: key => ({ sale_id: saleId, send, replace: replace ? "yes" : null })[key] ?? null });

  canAccept = false;
  assert.match((await shareSaleLinks({}, form(false))).message, /aceite/);
  canAccept = true;
  blocked = true;
  assert.match((await shareSaleLinks({}, form(false))).message, /mensalidade|bloqueado/);
  blocked = false;

  const current = await shareSaleLinks({}, form(false));
  assert.ok(current.url.endsWith(`/c/${savedToken}`));
  assert.equal(created, 0);
  const replacement = await shareSaleLinks({}, form(true));
  assert.ok(replacement.url.endsWith(`/c/${newToken}`));
  assert.equal(created, 1);

  cookieToken = "C".repeat(43);
  const refused = await shareSaleLinks({}, form(false, "whatsapp"));
  assert.match(refused.message, /link ativo em outro acesso/);
  assert.deepEqual(recorded, []);

  cookieToken = savedToken;
  const invalid = await shareSaleLinks({}, form(false, "both"));
  assert.equal(invalid.url, undefined);
  assert.deepEqual(recorded, []);
  assert.equal(sent.length, 0);

  const accepted = await shareSaleLinks({}, form(false, "email"));
  assert.equal(accepted.url, current.url);
  assert.equal(accepted.sent, true);
  assert.match(accepted.message, /provedor aceitou o envio por e-mail.*não confirma a entrega.*assinatura/);
  assert.deepEqual(recorded, [["email"]]);
  assert.deepEqual(sent.map(args => [args[1], args[2], args.at(-1)]), [[saleId, current.url, "email"]]);

  for (const [result, message] of [["unknown", /sem confirmação/], ["failed", /falhou/], ["skipped", /não tem WhatsApp/]]) {
    providerResult = result;
    const retry = await shareSaleLinks({}, form(false, "whatsapp"));
    assert.equal(retry.url, current.url);
    assert.equal(retry.sent, false);
    assert.match(retry.message, message);
  }
  assert.deepEqual(recorded, [["email"], ["whatsapp"], ["whatsapp"], ["whatsapp"]]);
  assert.equal(sent.length, 4);
  recorded.length = sent.length = 0;
  sale = null;
  const closed = await shareSaleLinks({}, form(false, "whatsapp"));
  assert.match(closed.message, /contrato pendente/);
  assert.deepEqual(recorded, []);
  assert.equal(sent.length, 0);
});
test("contract summary shows a single first installment when one cent remains", () => {
  const body = text(brief().ContractBrief({ facts: { ...facts, count: 3, installmentCents: 334, totalInstallmentsCents: 1000 } }));
  assert.match(body, /1ª de R\$ 3\.34 e 2 de R\$ 3\.33/);
});
test("public acceptance reports a network failure rather than claiming success", async () => {
  const states = [];
  const oldFetch = globalThis.fetch, oldFormData = globalThis.FormData;
  globalThis.fetch = async () => { throw Error("offline"); };
  globalThis.FormData = class { get() { return "Cliente QA"; } };
  const { ContractAcceptForm } = load("../src/app/c/[token]/contract-form.tsx", { "@/lib/billing/entry-payment": load("../src/lib/billing/entry-payment.ts"), "@/components/contracts/hold-to-accept": { HoldToAccept: "HoldToAccept" }, react: { useState: value => [value, n => states.push(n)] }, "next/navigation": { useRouter: () => ({ replace() { throw Error("Unexpected navigation"); } }) } });
  const tree = ContractAcceptForm({ token: "a".repeat(43), sha256: "b".repeat(64) });
  try { await tree.props.onSubmit({ preventDefault() {}, currentTarget: null }); }
  finally { globalThis.fetch = oldFetch; globalThis.FormData = oldFormData; }
  assert.ok(states.some(value => typeof value === "string" && /conex/i.test(value)));
});
test("public acceptance recovers from a rejected server response without recording consent", async () => {
  const states = [];
  const oldFetch = globalThis.fetch, oldFormData = globalThis.FormData;
  globalThis.fetch = async () => Response.json({ result: "unavailable" }, { status: 503 });
  globalThis.FormData = class { get() { return "Cliente QA"; } };
  const { ContractAcceptForm } = load("../src/app/c/[token]/contract-form.tsx", { "@/lib/billing/entry-payment": load("../src/lib/billing/entry-payment.ts"), "@/components/contracts/hold-to-accept": { HoldToAccept: "HoldToAccept" }, react: { useState: value => [value, n => states.push(n)] }, "next/navigation": { useRouter: () => ({ replace() { throw Error("Unexpected navigation"); } }) } });
  try { await ContractAcceptForm({ token: "a".repeat(43), sha256: "b".repeat(64) }).props.onSubmit({ preventDefault() {}, currentTarget: null }); }
  finally { globalThis.fetch = oldFetch; globalThis.FormData = oldFormData; }
  assert.ok(states.includes(false));
  assert.ok(states.some(value => typeof value === "string" && /Não foi possível registrar/i.test(value)));
});test("contract reader exposes the full saved clauses and a separate PDF without truncation", () => {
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
  const { contractPdfResponse } = load("../src/lib/contracts/pdf.ts", { "@/lib/pdf": pdf, "node:crypto": { createHash }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => null }, "@/lib/logger": { logger: { warn: () => {} } } });
  const hash = "a".repeat(64);
  const response = contractPdfResponse({ body: "1. COMPRA\nCliente: Rosângela.\n\n2. VALORES\nTotal: R$ 15,00", body_sha256: hash, template_version: 8, status: "accepted", accepted_at: "2026-11-13T01:00:00Z", accepted_name: "Rosângela" }, "contrato.pdf");
  const bytes = Buffer.from(await response.arrayBuffer()).toString("latin1");
  assert.ok(bytes.startsWith("%PDF-"));
  assert.ok(bytes.includes("Rosângela"));
  assert.ok(bytes.includes(hash));
  assert.ok(bytes.includes("1. COMPRA"));
  assert.match(bytes, /CredCompras/);
  assert.match(bytes, /0\.03 0\.4 0\.95/);
  assert.match(response.headers.get("cache-control"), /no-store/);
});

test("accepted contract PDF is deterministic and exposes the digest of the exact bytes", async () => {
  const pdf = load("../src/lib/pdf.ts");
  const { contractPdfResponse } = load("../src/lib/contracts/pdf.ts", { "@/lib/pdf": pdf, "node:crypto": { createHash }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => null }, "@/lib/logger": { logger: { warn: () => {} } } });
  const contract = { body: "Contrato de teste.", body_sha256: "a".repeat(64), template_version: 1, status: "accepted", accepted_at: "2026-11-16T12:34:56.000Z", accepted_name: "Cliente QA" };
  const initial = contractPdfResponse(contract, "contrato.pdf");
  const bytes = Buffer.from(await initial.arrayBuffer());
  const expected = createHash("sha256").update(bytes).digest("hex");
  const response = contractPdfResponse({ ...contract, accepted_pdf_sha256: expected }, "contrato.pdf", bytes);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  assert.equal(response.headers.get("x-contract-pdf-sha256"), expected);
  assert.equal(contractPdfResponse({ ...contract, accepted_pdf_sha256: expected }, "contrato.pdf").status, 500);
  assert.equal(contractPdfResponse({ ...contract, accepted_pdf_sha256: "b".repeat(64) }, "contrato.pdf", bytes).status, 500);
});

test("accepted PDF loader reads only the private contract bucket", async () => {
  const original = Uint8Array.from([37, 80, 68, 70]);
  const calls = [];
  const { loadAcceptedContractPdf } = load("../src/lib/contracts/pdf.ts", {
    "@/lib/pdf": load("../src/lib/pdf.ts"), "node:crypto": { createHash },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ storage: { from: bucket => ({ download: async path => { calls.push({ bucket, path }); return { data: new Blob([original]), error: null }; } }) } }) },
    "@/lib/logger": { logger: { warn: () => {} } },
  });
  assert.deepEqual(await loadAcceptedContractPdf("sale/contract.pdf"), original);
  assert.deepEqual(calls, [{ bucket: "sale-contracts", path: "sale/contract.pdf" }]);
});

test("stored contract lookup ties the private object to the authorized sale", async () => {
  const original = Uint8Array.from([37, 80, 68, 70]);
  const calls = [];
  let found = true;
  const admin = {
    from(table) { calls.push(table); return this; },
    select(fields) { calls.push(fields); return this; },
    eq(field, value) { calls.push([field, value]); return this; },
    async maybeSingle() { return { data: found ? { accepted_pdf_path: "sale/preserved.pdf" } : null, error: null }; },
    storage: { from: bucket => ({ async download(path) {
      calls.push([bucket, path]);
      return { data: new Blob([original]), error: null };
    } }) },
  };
  const { loadAcceptedContractPdfBySale } = load("../src/lib/contracts/pdf.ts", {
    "@/lib/pdf": load("../src/lib/pdf.ts"), "node:crypto": { createHash },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/logger": { logger: { warn: () => {} } },
  });
  assert.deepEqual(await loadAcceptedContractPdfBySale("authorized-sale"), original);
  assert.deepEqual(calls.splice(0), ["sale_contracts", "accepted_pdf_path", ["sale_id", "authorized-sale"], ["sale-contracts", "sale/preserved.pdf"]]);
  found = false;
  assert.equal(await loadAcceptedContractPdfBySale("missing-sale"), null);
  assert.deepEqual(calls, ["sale_contracts", "accepted_pdf_path", ["sale_id", "missing-sale"]]);
});

test("hold-to-accept submits directly only for keyboard or assistive clicks", () => {
  const submits = [];
  const ref = { current: { form: { requestSubmit: () => submits.push(1) } } };
  const { HoldToAccept } = load("../src/components/contracts/hold-to-accept.tsx", { react: { useRef: (value) => value === 0 ? { current: 0 } : ref, useState: (value) => [value, () => {}], useEffect() {} } });
  const button = nodes(HoldToAccept({ busy: false, label: "Aceitar contrato", icon: null }), n => n.type === "button")[0];
  button.props.onClick({ detail: 1 });
  assert.equal(submits.length, 0, "a pointer tap must not sign");
  button.props.onClick({ detail: 0 });
  assert.equal(submits.length, 1);
  assert.equal(button.props.type, "button");
});
