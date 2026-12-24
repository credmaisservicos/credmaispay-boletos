import assert from "node:assert/strict";
import vm from "node:vm";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as terms from "../src/lib/billing/payment-terms.ts";
import * as format from "../src/lib/format.ts";
import { parseMoneyCents } from "../src/lib/ui/money.ts";
import { UFS } from "../src/lib/ui/cep.ts";
import { monthBefore } from "../src/lib/ui/dates.ts";
import { calculateCommissionChoice } from "../src/app/loja/simulador/sale-comparison.mjs";
import { readFileSync } from "node:fs";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const LEGACY = "credmaispay-ficha-rascunho";
const scope = (store, user, origin = "nova") => `${LEGACY}:v2:${store}:${user}:${origin}`;
const saved = (at = Date.now()) => JSON.stringify({ at, values: { full_name: "Cliente de teste", cpf: "529.982.247-25" } });
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree && typeof tree === "object" ? [tree, ...nodes(tree.props?.children)] : [];
const step = (tree, number) => tree.find(node => node.props.id === `application-step-${number}`);
const open = (tree, number) => step(tree, number).props.children[0].props.onClick({ preventDefault() {} });

function applicationHarness(entries = [], { unavailable = false, deferDocuments = false } = {}) {
  const storage = new Map(entries), reads = [], removed = [], confirmations = [];
  const hooks = [], effects = [];
  let cursor = 0;
  const react = {
    useState(initial) { const index = cursor++; if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial; return [hooks[index], value => { hooks[index] = typeof value === "function" ? value(hooks[index]) : value; }]; },
    useRef(initial) { const index = cursor++; return hooks[index] ??= { current: initial }; },
    useCallback(callback) { cursor++; return callback; },
    useEffect(callback, deps) { const index = cursor++; const previous = hooks[index]; if (!previous || deps.some((value, i) => !Object.is(value, previous[i]))) effects.push(callback); hooks[index] = deps; },
  };
  const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
  const fakeComponent = new Proxy({}, { get: (_, name) => String(name) });
  const inputs = {};
  class TestInput {
    validity = { valid: true };
    setCustomValidity() {}
  }
  const LazyDocuments = Symbol("LazyDocuments");
  let canLoadDocuments = !deferDocuments;
  const overrides = {
    react, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    "next/dynamic": { default: () => LazyDocuments },
    "next/link": { default: "link" }, "next/navigation": { useRouter: () => ({ push() { throw new Error("No navigation in draft tests"); } }) },
    "lucide-react": fakeComponent,
    "@/app/actions/applications": {}, "@/lib/billing/payment-terms": terms, "@/lib/format": format,
    "@/app/loja/simulador/sale-comparison.mjs": { calculateCommissionChoice },
    "@/lib/ui/dates": { addDays: value => value, monthBefore },
    "@/lib/ui/masks": { formatBytes: String, maskCep: String, maskCpf: String, maskPhone: String },
    "@/lib/validation/cpf": { validCpf: () => true }, "@/lib/ui/cep": { UFS, validPhone: () => true }, "@/lib/ui/money": { parseMoneyCents }, "@/lib/ui/field-checks": { customerFieldError: () => "" }, "@/lib/ui/image": {},
    "@/components/phone-upload-panel": { PhoneUploadPanel: "phone-upload" },
    "@/components/confirmation-dialog": { useConfirmation: () => ({ ask: (request) => confirmations.push(request), dialog: null }) },
    "@/components/buyer-company-fields": { BuyerCompanyFields: "buyer-company-fields" },
    "@/lib/billing/buyer-company": { parseBuyerCompany: () => ({ ok: true, value: null }) },
  };
  const context = {
    localStorage: {
      getItem(key) { reads.push(key); if (unavailable) throw new Error("Storage disabled"); return storage.get(key) ?? null; },
      removeItem(key) { removed.push(key); storage.delete(key); },
      setItem(key, value) { storage.set(key, value); },
    },
    sessionStorage: { removeItem() {} },
    window: { setTimeout(callback) { callback(); return 1; }, clearTimeout() {}, addEventListener() {}, removeEventListener() {}, confirm: () => true },
    document: { addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {},
    HTMLInputElement: TestInput, HTMLSelectElement: class {}, FormData: class extends Map { constructor() { super(); } },
  };
  const modules = new Map();
  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const module = { exports: {} };
    const source = readFileSync(new URL(`../src/components/${name}`, import.meta.url), "utf8"); // raw: compiled
    const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    vm.runInNewContext(output, { ...context, module, exports: module.exports,
      require(dependency) {
        if (Object.hasOwn(overrides, dependency)) return overrides[dependency];
        if (dependency === "@/components/ui/field") return load("ui/field.tsx");
        if (dependency === "@/components/ui/notice") return load("ui/notice.tsx");
        if (dependency === "./application-document-rules") return load("application-document-rules.ts");
        if (dependency === "./application-customer") return load("application-customer.tsx");
        if (dependency === "./application-proposal") return load("application-proposal.tsx");
        if (dependency === "./application-review") return load("application-review.tsx");
        return require(dependency);
      },
    });
    modules.set(name, module.exports);
    return module.exports;
  }
  const { ApplicationForm } = load("application-form.tsx");
  const props = { defaultPaymentRatesBps: terms.DEFAULT_PAYMENT_RATES_BPS, today: "2026-11-08" };
  function render(draftStorageKey, extra = {}) {
    cursor = 0; effects.length = 0;
    const tree = nodes(ApplicationForm({ ...props, draftStorageKey, ...extra }));
    const { ApplicationCustomer } = load("application-customer.tsx");
    const customer = tree.find(node => node.type === ApplicationCustomer);
    if (customer) tree.push(...nodes(ApplicationCustomer(customer.props)));
    const { ApplicationProposal } = load("application-proposal.tsx");
    const proposal = tree.find(node => node.type === ApplicationProposal);
    if (proposal) tree.push(...nodes(ApplicationProposal(proposal.props)));
    const documents = tree.find(node => node.type === LazyDocuments);
    if (documents && canLoadDocuments) tree.push(...nodes(load("application-documents.tsx").ApplicationDocuments(documents.props)));
    const { ApplicationReview } = load("application-review.tsx");
    const review = tree.find(node => node.type === ApplicationReview);
    if (review) tree.push(...nodes(ApplicationReview(review.props)));
    for (const effect of [...effects]) effect();
    return tree;
  }
  return { storage, reads, removed, confirmations, render, loadDocuments() { canLoadDocuments = true; },
    trySubmit(tree, requestSubmit) {
      const form = tree.find(node => node.type === "form");
      const stub = { elements: Object.assign([], { namedItem: name => inputs[name] ??= new TestInput() }), querySelector: () => null, requestSubmit };
      form.props.ref.current = stub;
      return form.props.onSubmit({ currentTarget: stub, preventDefault() {} });
    },
    mount(key, extra) { render(key, extra); return render(key, extra); },
  };
}
const recover = tree => tree.find(node => node.type === "button" && node.props.children === "Recuperar");
const discard = tree => tree.find(node => node.type === "button" && node.props.children === "Descartar");

test("a new proposal opens as an individual and a saved company remains selected", () => {
  const type = tree => tree.find(node => node.type === "select" && node.props.id === "buyer-type").props.value;
  const key = scope("store-a", "user-a");
  assert.equal(type(applicationHarness().mount(key, { allowCompanyBuyer: true })), "individual");
  assert.equal(type(applicationHarness().mount(key, { allowCompanyBuyer: true, initialValues: { buyer_type: "company" } })), "company");
});

test("changing stages retains the customer fields and the CEP announcement", () => {
  const key = scope("store-a", "user-a");
  const harness = applicationHarness();
  const props = { initialValues: { full_name: "Cliente QA", postal_code: "11700-000" } };
  const customerFields = tree => tree.filter(node => ["full_name", "postal_code", "postal_code-check"].includes(node.props.id))
    .map(node => {
      const { props } = typeof node.type === "function" ? node.type(node.props) : node;
      return [props.id, props.defaultValue, props["aria-describedby"], props["aria-live"]];
    });
  const initial = harness.mount(key, props);
  assert.deepEqual(customerFields(initial), [
    ["full_name", "Cliente QA", undefined, undefined],
    ["postal_code", "11700-000", "postal_code-check", undefined],
    ["postal_code-check", undefined, undefined, "polite"],
  ]);
  open(initial, 1);
  const proposal = harness.render(key, props);
  assert.equal(step(proposal, 1).props.open, true);
  assert.deepEqual(customerFields(proposal), customerFields(initial));
});

test("choosing a product variation updates the sale price unless it is locked", () => {
  const key = scope("store-a", "user-a");
  const base = { products: [{ id: "p", name: "Produto QA", price_cents: 75001, entry_cents: 0,
    installment_count: 6, payment_frequency: "monthly", variants: [{ id: "v", label: "Variação QA", price_cents: 82002 }] }],
  initialValues: { product_id: "p", proposed_sale_amount: "750.01" } };
  for (const locked of [false, true]) {
    const harness = applicationHarness();
    const props = locked ? { ...base, existingDocuments: [], savedCommission: { priceCents: 75001, rateBps: 500 } } : base;
    const initial = harness.mount(key, props);
    initial.find(node => node.props.id === "saved_variant").props.onChange({ target: { value: "v" } });
    const selected = harness.render(key, props);
    assert.equal(selected.find(node => node.props.id === "saved_variant").props.value, "v");
    assert.equal(selected.find(node => node.props.id === "proposed_sale_amount").props.value, locked ? "750.01" : "820.02");
  }
});

test("proposal previews Brazilian money without losing decimal cents", () => {
  const tree = applicationHarness().mount(scope("store-a", "user-a"), { initialValues: {
    proposed_sale_amount: "1.500,50", proposed_entry: "250,25", proposed_installment_count: "5",
  } });
  const amount = tree.find((node) => node.props?.name === "proposed_sale_amount");
  assert.equal(amount.props.type, "text");
  assert.equal(amount.props.inputMode, "decimal");
  assert.ok(tree.some((node) => node.type === "dd" && String(node.props.children).includes("1.250,25")));
});

test("commission requires an explicit choice and preserves a submitted quote", () => {
  const key = scope("store-a", "user-a");
  const props = { initialValues: { proposed_sale_amount: "1.000,00" }, commissionRateBps: 500 };
  const input = (tree, name) => tree.find(node => node.type === "input" && node.props.name === name);
  const cashValues = tree => tree.filter(node => node.type === "dd").map(node => String(node.props.children));
  assert.equal(input(applicationHarness().mount(key, props), "include_commission"), undefined);
  const app = applicationHarness();
  const eligible = { ...props, canIncludeCommission: true };
  const choice = input(app.mount(key, eligible), "include_commission");
  assert.equal(choice.props.checked, false);
  assert.ok(cashValues(app.render(key, eligible)).some(value => value.endsWith("950,00")));
  choice.props.onChange({ target: { checked: true } });
  const updated = app.render(key, eligible);
  assert.equal(input(updated, "quoted_commission_bps").props.value, 500);
  assert.ok(cashValues(updated).some(value => value.endsWith("1.050,00")));
  const resumed = applicationHarness().mount(key, {
    ...props, commissionRateBps: 700, existingDocuments: [], savedCommission: { priceCents: 100000, rateBps: 500 },
  });
  assert.equal(input(resumed, "proposed_sale_amount").props.readOnly, true);
  assert.equal(input(resumed, "include_commission").props.type, "hidden");
  assert.equal(input(resumed, "quoted_commission_bps").props.value, 500);
  assert.ok(cashValues(resumed).some(value => value.endsWith("1.050,00")));
  const draft = applicationHarness();
  const saved = { ...eligible, commissionRateBps: 700, savedCommission: { priceCents: 100000, rateBps: 500 } };
  input(draft.mount(key, saved), "include_commission").props.onChange({ target: { checked: false } });
  assert.ok(cashValues(draft.render(key, saved)).some(value => value.endsWith("930,00")));
});

test("combined statements show one PDF field and prepare the same slot for phone upload", () => {
  const key = scope("store-a", "user-a");
  const app = applicationHarness();
  open(app.mount(key), 2);
  const initial = app.render(key);
  initial.find(node => node.type === "select" && node.props.id === "statement-layout").props.onChange({ currentTarget: { value: "combined" } });
  const tree = app.render(key);
  const statementFields = tree.filter(node => node.type?.name === "FileField" && /^bank_statement_/.test(node.props.name) && !node.props.hidden);
  assert.deepEqual(statementFields.map(node => [node.props.name, node.props.pdfOnly]), [["bank_statement_1", true]]);
  const phone = tree.find(node => node.type === "phone-upload");
  assert.deepEqual(Array.from(phone.props.pdfSlots), ["bank_statement_1"]);
  assert.equal(phone.props.slots.includes("bank_statement_2"), false);
});

test("documents load on first visit and keep the same native input mounted when changing steps", () => {
  const key = scope("store-a", "user-a");
  const app = applicationHarness();
  const initial = app.mount(key);
  assert.equal(initial.some(node => node.props.id === "statement-layout" || node.type === "phone-upload"), false);
  open(initial, 2);
  const visited = app.render(key);
  const statement = tree => tree.find(node => node.type?.name === "FileField" && node.props.name === "bank_statement_1");
  assert.equal(step(visited, 2).props.open, true);
  const selected = statement(visited);
  assert.ok(selected);
  selected.props.onPick("bank_statement_1", true, "", false, "application/pdf");
  open(visited, 1);
  const back = app.render(key);
  assert.equal(step(back, 2).props.open, false);
  assert.equal(statement(back).type, selected.type);
  assert.equal(statement(back).key, selected.key);
  open(back, 2);
  const reopened = app.render(key);
  assert.equal(step(reopened, 2).props.open, true);
  assert.ok(reopened.some(node => node.props.items?.some(item => item.label === "Extratos dos 3 meses" && item.progress === "1/3")));
});

test("review requested before the document chunk resumes validation when it mounts", async () => {
  const key = scope("store-a", "user-a");
  const app = applicationHarness([], { deferDocuments: true });
  const tree = app.mount(key);
  let resumed = 0;
  await app.trySubmit(tree, () => resumed++);
  assert.equal(step(app.render(key), 2).props.open, true);
  assert.equal(resumed, 0);
  app.loadDocuments();
  app.render(key);
  assert.equal(resumed, 1);
  app.render(key);
  assert.equal(resumed, 1);
});

test("leaving the loading document step cancels the queued review", async () => {
  const key = scope("store-a", "user-a");
  const app = applicationHarness([], { deferDocuments: true });
  let resumed = 0;
  await app.trySubmit(app.mount(key), () => resumed++);
  const loading = app.render(key);
  assert.equal(step(loading, 2).props.open, true);
  open(loading, 1);
  app.loadDocuments();
  assert.equal(step(app.render(key), 1).props.open, true);
  assert.equal(resumed, 0);
});

test("a requested resubmission opens its documents first and only shows the requested group", () => {
  const tree = applicationHarness().mount(scope("store-a", "user-a"), { existingDocuments: [], requestedDocuments: ["identity"] });
  assert.equal(step(tree, 2).props.open, true);
  assert.deepEqual(tree.filter(node => node.type?.name === "FileField").map(node => node.props.name), ["identity"]);
});

test("another account cannot be offered an unidentified legacy draft", () => {
  const data = saved();
  const app = applicationHarness([[LEGACY, data]]);
  assert.equal(recover(app.mount(scope("store-a", "user-b"))), undefined);
  assert.equal(app.storage.get(LEGACY), data, "Legacy data remains untouched because its owner is unknown");
  assert.ok(!app.reads.includes(LEGACY));
});

test("the current account can recover only its own store and intake context", () => {
  const own = scope("store-a", "user-a");
  const app = applicationHarness([[own, saved()]]);
  assert.ok(recover(app.mount(own)));
  for (const key of [scope("store-a", "user-b"), scope("store-b", "user-a"), scope("store-a", "user-a", "ficha:other")]) {
    const foreign = applicationHarness([[own, saved()]]);
    assert.equal(recover(foreign.mount(key)), undefined);
    assert.deepEqual(foreign.reads, [key]);
  }
});

test("discard removes only the current scoped draft and leaves other accounts and legacy data", () => {
  const own = scope("store-a", "user-a"), other = scope("store-a", "user-b");
  const app = applicationHarness([[own, saved()], [other, saved()], [LEGACY, saved()]]);
  const button = discard(app.mount(own));
  assert.ok(button); button.props.onClick();
  assert.deepEqual(app.removed, []);
  assert.match(app.confirmations[0].title, /Descartar/);
  app.confirmations[0].onConfirm();
  assert.deepEqual(app.removed, [own]);
  assert.ok(app.storage.has(other)); assert.ok(app.storage.has(LEGACY));
});

test("expiry removes only the current draft after 24 hours", () => {
  const own = scope("store-a", "user-a"), other = scope("store-b", "user-b");
  const app = applicationHarness([[own, saved(Date.now() - 25 * 3600000)], [other, saved()], [LEGACY, saved()]]);
  assert.equal(recover(app.mount(own)), undefined);
  assert.deepEqual(app.removed, [own]);
  assert.ok(app.storage.has(other)); assert.ok(app.storage.has(LEGACY));
});

test("disabled or corrupt Storage never blocks filling the application", () => {
  const own = scope("store-a", "user-a");
  for (const app of [applicationHarness([], { unavailable: true }), applicationHarness([[own, "not-json"]])]) {
    const tree = app.mount(own);
    assert.ok(tree.some(node => node.type === "form"));
    assert.equal(recover(tree), undefined);
  }
});

test("an online intake can recover a sale price before the shop submits it", () => {
  const own = scope("store-a", "user-a", "ficha:incoming");
  const app = applicationHarness([[own, JSON.stringify({ at: Date.now(), values: { proposed_sale_amount: "100.00" } })]]);
  assert.ok(recover(app.mount(own, { initialRequestKey: "incoming", onlineIntake: true, initialValues: { full_name: "Cadastro online" } })));
  assert.deepEqual(app.reads, [own]);
});

test("a server draft never restores a browser draft over its saved values", () => {
  const own = scope("store-a", "user-a", "solicitacao:saved");
  const app = applicationHarness([[own, saved()]]);
  assert.equal(recover(app.mount(own, { initialRequestKey: "saved-request", initialValues: { full_name: "Cadastro do servidor" } })), undefined);
  assert.deepEqual(app.reads, []);
});
test("the device draft keeps only sale fields, never customer data", async () => {
  const source = readSource("src/components/application-form.tsx");
  const fields = [...source.match(/const DRAFT_FIELDS = new Set\((\[[^\]]*\])\)/)[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  for (const personal of ["full_name", "cpf", "birth_date", "phone", "email", "postal_code", "address_line", "address_number", "neighborhood", "city", "state", "monthly_income", "other_income", "occupation", "buyer_type", "buyer_cnpj", "buyer_legal_name", "buyer_address"]) assert.ok(!fields.includes(personal), personal);
  assert.ok(fields.includes("proposed_sale_amount"));
});

test("retomar a proposta devolve as despesas declaradas aos campos do formulário", () => {
  const app = applicationHarness();
  const tree = app.mount(scope("store-a", "user-a", "solicitacao:k"), { initialRequestKey: "k", initialValues: { full_name: "Cliente", exp_moradia: "1200.00", exp_alimentacao: "800.50" } });
  const input = (name) => tree.find(node => node.type === "input" && node.props.name === name);
  assert.equal(input("exp_moradia").props.defaultValue, "1200.00");
  assert.equal(input("exp_alimentacao").props.defaultValue, "800.50");
  assert.equal(input("exp_pensao").props.defaultValue, "");
});

test("changing the buyer type does not reclassify an earlier attachment", () => {
  const app = applicationHarness();
  const key = scope("store-a", "user-a", "ficha:company");
  const props = {
    allowCompanyBuyer: true,
    initialValues: { buyer_type: "company", buyer_cnpj: "12ABC34501DE35" },
    initialPhoneFiles: { other_income: { object_path: "company-proof.pdf", mime_type: "application/pdf", file_size_bytes: 100 } },
  };
  const buyerType = tree => tree.find(node => node.type === "select" && node.props.name === "buyer_type");
  const document = tree => tree.find(node => node.type?.name === "FileField" && node.props.name === "other_income");
  const phone = tree => tree.find(node => node.type === "phone-upload");
  open(app.mount(key, props), 2);
  const company = app.render(key, props);
  assert.equal(document(company).props.phone, true);
  assert.equal(phone(company).key, "company");
  buyerType(company).props.onChange({ currentTarget: { value: "individual" } });
  const individual = app.render(key, props);
  assert.equal(document(individual).props.phone, false);
  assert.equal(phone(individual).key, "individual");
  buyerType(individual).props.onChange({ currentTarget: { value: "company" } });
  assert.equal(document(app.render(key, props)).props.phone, true);
});
