import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";
import { readSource, routeSource } from "./_source.mjs";

// Real modules (TypeScript/TSX transpiled on the fly), with React hooks, router, network and server calls faked.
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const cache = new Map();
function resolveSource(name) {
  const base = root + "src/" + name.slice(2);
  return [base, base + ".ts", base + ".tsx", base + ".mjs"].find((path) => /\.(ts|tsx|mjs)$/.test(path) && existsSync(path));
}
function loadModule(path, overrides = {}, globals = {}) {
  const code = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  const load = (name) => {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (name.endsWith(".css") || name === "server-only") return {};
    if (name.startsWith("@/") || (name.startsWith(".") && name.endsWith(".ts"))) {
      const file = name.startsWith("@/") ? resolveSource(name) : resolve(dirname(path), name);
      if (!file) throw new Error(`unresolved ${name}`);
      if (file.endsWith(".mjs")) return require(file);
      if (!cache.has(file)) cache.set(file, loadModule(file, {}, globals));
      return cache.get(file);
    }
    return require(name);
  };
  new Function("require", "module", "exports", ...Object.keys(globals), code)(load, module, module.exports, ...Object.values(globals));
  return module.exports;
}
const src = (file) => root + "src/" + file;

// Minimal hooks: state survives between renders of the same component.
function mount(file, name, props, overrides = {}, globals = {}) {
  let cursor = 0;
  const values = [], effects = [];
  const react = {
    useState(initial) { const i = cursor++; if (!(i in values)) values[i] = typeof initial === "function" ? initial() : initial; return [values[i], (next) => { values[i] = typeof next === "function" ? next(values[i]) : next; }]; },
    useRef(initial) { const i = cursor++; if (!(i in values)) values[i] = { current: initial }; return values[i]; },
    useEffect(fn) { const i = cursor++; if (!effects[i]) { effects[i] = true; fn(); } },
    useCallback(fn) { cursor++; return fn; }, useId() { cursor++; return "id"; },
    createContext(value) { return { value }; }, use(context) { return context.value; },
  };
  const jsx = (type, p) => ({ type, props: p });
  const exports = loadModule(src(file), { react, "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" }, "lucide-react": {}, "next/image": { default: () => null }, "@/components/credcompras-identity": { CredComprasIdentity: () => null }, ...overrides }, globals);
  const walk = (node) => !node || typeof node !== "object" ? [] : Array.isArray(node) ? node.flatMap(walk) : [node, ...walk(node.props?.children)];
  const text = (node) => node == null || typeof node === "boolean" ? "" : typeof node !== "object" ? String(node) : Array.isArray(node) ? node.map(text).join("") : text(node.props?.children);
  let tree;
  const render = () => { cursor = 0; tree = exports[name](props); return walk(tree); };
  return { render, exports, text: () => text(tree), values, buttons: () => render().filter((node) => node.type === "button"), label: (node) => text(node) };
}
const fakeWindow = () => {
  const target = new EventTarget();
  target.location = new URL("https://example.invalid/loja/clientes");
  target.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  return target;
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
const CPF = "11144477735";
const CNPJ = "12.ABC.345/01DE-35";

test("the store tour waits to load until a manual request or eligible dashboard", () => {
  let pathname = "/loja/ajuda";
  const props = { unitKey: "seller:unit-1", enabled: true };
  const provider = mount("components/store/store-tour-launcher.tsx", "StoreTourProvider", props, {
    "next/dynamic": { default: () => "lazy-tour" }, "next/navigation": { usePathname: () => pathname },
  });
  const { RestartTourButton, StoreTourMount } = provider.exports;
  const refreshProvider = () => {
    const element = provider.render()[0];
    element.type.value = element.props.value;
  };
  const tour = (scope = props.unitKey) => StoreTourMount({ canSell: false, scope });
  refreshProvider();
  assert.equal(tour(), null);
  RestartTourButton({}).props.onClick();
  refreshProvider();
  assert.deepEqual(tour(), { type: "lazy-tour", props: { canSell: false, scope: "seller:unit-1", autoOpen: false, manualRequest: 1, manualOpenerId: "id" } });

  props.unitKey = "seller:unit-2";
  refreshProvider();
  assert.equal(tour(), null);
  props.unitKey = "seller:unit-1";
  refreshProvider();
  assert.equal(tour(), null);

  RestartTourButton({}).props.onClick();
  pathname = "/loja/solicitacoes";
  refreshProvider();
  assert.equal(tour(), null);
  pathname = "/loja/ajuda";
  refreshProvider();
  assert.equal(tour(), null);

  pathname = "/loja";
  refreshProvider();
  assert.equal(StoreTourMount({ canSell: false }), null);
  assert.equal(tour().props.autoOpen, true);
  props.enabled = false;
  refreshProvider();
  assert.equal(tour(), null);
  assert.equal(RestartTourButton({}), null);
});

test("closing a manually started tour restores focus to the trigger even after delayed loading", () => {
  const focus = [];
  const document = {
    activeElement: { focus: () => focus.push("other") },
    getElementById: id => id === "launcher" ? { focus: () => focus.push("launcher") } : null,
    querySelectorAll: () => [],
  };
  const view = mount("components/store/store-tour.tsx", "StoreTour", { canSell: false, manualRequest: 1, manualOpenerId: "launcher" }, {}, { window: fakeWindow(), document });
  view.render();
  view.buttons().find(button => view.label(button) === "Fechar").props.onClick();
  assert.deepEqual(focus, ["launcher"]);
});

test("the help tour uses visible controls and skips steps without a reachable target", () => {
  const window = fakeWindow();
  window.innerWidth = 390;
  window.innerHeight = 844;
  const box = { width: 250, height: 42, top: 20, bottom: 62, left: 10, right: 260 };
  const target = (inert = false) => ({ getBoundingClientRect: () => box, closest: () => inert ? {} : null });
  const targets = {
    '.sidebar-nav a[href="/loja"]': [target(true)],
    ".mobile-tabbar": [target()],
    '.hc-shortcuts a[href="/loja/solicitacoes/nova"]': [target()],
    '.sidebar-nav a[href="/loja/simulador"]': [target(true)],
    "#help-search": [target()],
  };
  const document = { querySelectorAll: selector => targets[selector] ?? [] };
  const view = mount("components/store/store-tour.tsx", "StoreTour", { canSell: true, manualRequest: 1 }, {}, { window, document });
  view.render();
  for (const title of ["Conheça o painel da loja", "Encontre as tarefas da loja", "Nova solicitação", "Central de ajuda"]) {
    assert.equal(view.render().find(node => node.type === "h2").props.children, title);
    view.buttons().find(button => ["Próximo", "Concluir"].includes(view.label(button))).props.onClick();
  }
  assert.equal(view.render().length, 0);
});

test("store tour waits for the real dashboard and visible targets and opens once per user and unit", () => {
  const persisted = new Map();
  function boot(scope, { autoOpen = true, storage = true, manualRequest = 0 } = {}) {
    const window = fakeWindow();
    window.innerWidth = 390; window.innerHeight = 844;
    window.localStorage = { getItem: key => persisted.get(key), setItem: (key, value) => { if (!storage) throw Error("storage blocked"); persisted.set(key, value); } };
    let dashboard = false, visible = false, modal = false, mutation;
    const target = { getBoundingClientRect: () => ({ width: 250, height: 42, top: 20, bottom: 62, left: 10, right: 260 }), closest: () => null };
    const document = {
      body: {},
      querySelector: selector => selector.includes(".store-home") ? dashboard : selector.includes("dialog") ? modal : null,
      querySelectorAll: selector => visible && selector === ".mobile-tabbar" ? [target] : [],
    };
    const view = mount("components/store/store-tour.tsx", "StoreTour", { canSell: false, autoOpen, scope, manualRequest }, {}, {
      window, document,
      MutationObserver: class { constructor(fn) { mutation = fn; } observe() {} disconnect() {} },
      requestAnimationFrame: callback => { callback(); return 1; }, cancelAnimationFrame() {},
    });
    view.render();
    return { view, ready: (home, target, otherModal = false) => { dashboard = home; visible = target; modal = otherModal; mutation?.(); } };
  }
  const first = boot("seller:unit-1");
  first.ready(true, false);
  assert.equal(first.view.render().length, 0);
  first.ready(true, true, true);
  assert.equal(first.view.render().length, 0);
  first.ready(true, true, false);
  assert.match(first.view.render().find(node => node.type === "h2").props.children, /Conheça o painel/);
  first.view.buttons().find(button => first.view.label(button) === "Pular tour").props.onClick();
  const seen = boot("seller:unit-1");
  seen.ready(true, true);
  assert.equal(seen.view.render().length, 0);
  const manual = boot("seller:unit-1", { autoOpen: false, manualRequest: 1 });
  assert.ok(manual.view.render().length);
  const other = boot("seller:unit-2");
  other.ready(true, true);
  assert.ok(other.view.render().length);
  for (const skipped of [boot(undefined), boot("seller:unit-3", { autoOpen: false }), boot("seller:blocked-storage", { storage: false })]) {
    skipped.ready(true, true);
    assert.equal(skipped.view.render().length, 0);
  }
});

// 1 — checklist of the phone upload follows the proposal rules
test("phone checklist: three statements and a separate proof of income are required", async () => {
  const { phoneChecklist } = await import("../src/lib/uploads/phone-checklist.ts");
  const incomplete = phoneChecklist(new Set(["identity", "address", "bank_statement_1"]));
  assert.deepEqual(incomplete.map((item) => item.done), [true, true, false, false]);
  assert.equal(incomplete[2].detail, "1 de 3");
  assert.ok(phoneChecklist(new Set(["identity", "address", "bank_statement_1", "bank_statement_2", "bank_statement_3"])).some((item) => !item.done));
  assert.ok(phoneChecklist(new Set(["identity", "address", "bank_statement_1", "bank_statement_2", "bank_statement_3", "payslip"])).every((item) => item.done));
});

test("company phone checklist and requested slots use representation proof", async () => {
  const { phoneChecklist, requestedPhoneSlots, phoneDocumentSlotsFor } = await import("../src/lib/uploads/phone-checklist.ts");
  const docs = new Set(["identity", "address", "bank_statement_1", "bank_statement_2", "bank_statement_3", "payslip"]);
  assert.equal(phoneChecklist(docs, true).at(-1).done, false);
  docs.add("other_income");
  assert.ok(phoneChecklist(docs, true).every(item => item.done));
  assert.deepEqual(requestedPhoneSlots("other_income", true), ["other_income"]);
  assert.equal(requestedPhoneSlots("other_income"), null);
  assert.match(phoneDocumentSlotsFor(true).find(item => item.slot === "other_income").label, /poderes de representação/);
});

// 11 — the file inputs are real focusable controls (no `hidden` attribute)
test("phone upload pickers keep a focusable file input", () => {
  const source = readSource(src("app/enviar/[token]/phone-uploader.tsx"));
  const input = source.match(/<input type="file"[^>]*>/)?.[0] ?? "";
  assert.ok(input && !/\bhidden\b/.test(input), "file input must not be hidden");
  assert.match(source, /className="button-secondary file-pick"/);
  assert.match(readSource(src("app/globals.css")), /\.file-pick:focus-within \{ outline/);
});

// 3 — next file walks A, B, C even when opening a file reorders the queue
test("analysis queue goes A-B-C and never loops back early", async () => {
  const { nextAnalysis, parseSeen } = await import("../src/lib/operator/analysis-next.ts");
  const id = (letter) => letter.repeat(8) + "-0000-4000-8000-000000000000";
  const [A, B, C] = [id("a"), id("b"), id("c")];
  let ordered = [{ id: A }, { id: B }, { id: C }];
  const first = nextAnalysis(ordered, A, undefined, []);
  assert.equal(first.id, B);
  ordered = [{ id: B }, { id: A }, { id: C }]; // opening B put it first in the queue
  const second = nextAnalysis(ordered, B, undefined, parseSeen(first.seen.join(",")));
  assert.equal(second.id, C);
  assert.equal(nextAnalysis(ordered, C, undefined, second.seen).id, null);
  assert.equal(nextAnalysis(ordered, A, B, []).id, C, "the file just decided is skipped");
  assert.deepEqual(parseSeen(`${A},not-an-id,${B}`), [A, B]);
});

test("analysis sequence retains queues of 51 and 301 applications", async () => {
  const { nextAnalysis, parseSeen } = await import("../src/lib/operator/analysis-next.ts");
  const id = (index) => `${String(index).padStart(8, "0")}-0000-4000-8000-000000000000`;
  for (const size of [51, 301]) {
    const rows = Array.from({ length: size }, (_, index) => ({ id: id(index) }));
    const seen = parseSeen(rows.map((row) => row.id).join(","));
    assert.equal(seen.length, size);
    assert.equal(nextAnalysis(rows, rows.at(-1).id, undefined, seen).id, null);
  }
});

// 4 — every advance is reachable by pages
test("advance cards paginate so the seventh stays reachable", async () => {
  const { pageSlice } = await import("../src/lib/operator/page-slice.ts");
  const rows = Array.from({ length: 7 }, (_, index) => index + 1);
  assert.deepEqual(pageSlice(rows, undefined, 6).rows, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(pageSlice(rows, "2", 6), { page: 2, rows: [7] });
  assert.equal(pageSlice(rows, "99", 6).page, 2);
  assert.equal(pageSlice(rows, "abc", 6).page, 1);
  assert.equal(pageSlice([], "3", 6).page, 1);
});

// 12 — a product outside the capped list is read on its own, same store and active rules
test("a wanted product beyond the list is fetched with store and active filters", async () => {
  const { withWantedProduct } = await import("../src/lib/store/wanted-product.ts");
  const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const calls = [];
  const client = (result) => ({ from: (table) => { const call = { table, filters: [] }; calls.push(call); const chain = { select() { return chain; }, eq(column, value) { call.filters.push([column, value]); return chain; }, maybeSingle: async () => result }; return chain; } });
  const listed = [{ id: uuid(1) }];
  const found = await withWantedProduct(client({ data: { id: uuid(201) }, error: null }), "store-1", "id", listed, uuid(201));
  assert.deepEqual(found.rows.map((row) => row.id), [uuid(1), uuid(201)]);
  assert.deepEqual(calls[0].filters, [["id", uuid(201)], ["store_id", "store-1"], ["active", true]]);
  calls.length = 0;
  assert.equal((await withWantedProduct(client({ data: null, error: null }), "store-1", "id", listed, uuid(202))).rows.length, 1, "other store or inactive stays out");
  assert.equal((await withWantedProduct(client({ data: null, error: { code: "x" } }), "store-1", "id", listed, uuid(203))).failed, true);
  calls.length = 0;
  await withWantedProduct(client({ data: null, error: null }), "store-1", "id", listed, uuid(1));
  await withWantedProduct(client({ data: null, error: null }), "store-1", "id", listed, "not-a-uuid");
  assert.equal(calls.length, 0, "nothing is read when the product is listed or the id is malformed");
});

// 5 — documents never reach the URL as readable text
test("search terms: documents are sealed, never plain, unless the read-only demo", async () => {
  const { termForUrl } = loadModule(src("lib/ui/search-seal.ts"));
  let sealed = 0;
  const ok = async () => { sealed++; return "sealed"; };
  const broken = async () => { throw new Error("network"); };
  assert.deepEqual(await termForUrl(CPF, ok, ""), { ref: "sealed" });
  assert.deepEqual(await termForUrl("12.345.678/0001-95", ok, ""), { ref: "sealed" });
  assert.deepEqual(await termForUrl(CNPJ, ok, ""), { ref: "sealed" }, "alphanumeric CNPJ is sealed too");
  for (const term of [CPF, "529.982.247-25", CNPJ]) assert.deepEqual(await termForUrl(term, broken, ""), { failed: true });
  assert.deepEqual(await termForUrl(CPF, broken, "cmp_preview_browser=1"), { text: CPF }, "fictitious demo keeps the plain term");
  sealed = 0;
  assert.deepEqual(await termForUrl("Joana Silva", ok, ""), { text: "Joana Silva" });
  assert.deepEqual(await termForUrl("CMP-2026-0001", ok, ""), { text: "CMP-2026-0001" });
  assert.equal(sealed, 0, "names and protocols are not sealed");
});

async function live(value, seal) {
  let timer, url;
  const win = fakeWindow();
  win.setTimeout = (fn) => (timer = fn, 1); win.clearTimeout = () => {};
  const view = mount("app/loja/clientes/live-search.tsx", "LiveSearchInput", {}, { "next/navigation": { useRouter: () => ({ replace: (target) => { url = target; } }) }, "@/app/actions/search": { sealSearchTerm: seal } }, { window: win, document: { cookie: "" } });
  view.render().find((node) => node.type === "input").props.onChange({ currentTarget: { value } });
  await timer();
  return { url, view };
}
test("live search: a failed seal keeps the page and shows an error; names still search", async () => {
  for (const value of [CPF, CNPJ]) {
    const { url, view } = await live(value, async () => { throw new Error("network"); });
    assert.equal(url, undefined, "the URL is not touched");
    view.render();
    assert.match(view.text(), /Não foi possível proteger/);
  }
  assert.match((await live(CNPJ, async () => "sealed-ref")).url, /ref=sealed-ref/);
  assert.match((await live("Joana", async () => assert.fail("not a document"))).url, /q=Joana/);
});
test("command palette: a failed seal keeps the dialog open and never puts the document in the URL", async () => {
  let url, closed = false;
  const win = fakeWindow();
  const view = mount("components/shell/command-palette.tsx", "CommandPalette", { entries: [] }, { "next/navigation": { useRouter: () => ({ push: (target) => { url = target; } }) }, "@/app/actions/search": { sealSearchTerm: async () => { throw new Error("network"); } } }, { window: win, document: { getElementById: () => null, cookie: "" } });
  view.render().find((node) => node.type === "input").props.onChange({ target: { value: CPF } });
  view.render().find((node) => node.type === "li").props.onClick();
  await flush();
  assert.equal(url, undefined);
  view.render();
  assert.match(view.text(), /Não foi possível proteger/);
  assert.equal(closed, false);
});

test("operator palette seals documents through the operator guard and returns to operator search", async () => {
  let url;
  const checkedRoles = [];
  const actions = loadModule(src("app/actions/search.ts"), {
    "@/lib/auth/access": { requireRole: async (roles) => { checkedRoles.push(roles); } },
    "@/lib/security/document-ref.mjs": { documentTerm: () => CPF, sealDocument: () => "protected" },
    "next/navigation": { redirect: (path) => { throw new Error(path); } },
  });
  const view = mount("components/shell/command-palette.tsx", "CommandPalette", { entries: [], area: "operator" }, {
    "next/navigation": { useRouter: () => ({ push: (target) => { url = target; } }) },
    "@/app/actions/search": actions,
  }, { window: fakeWindow(), document: { getElementById: () => null, cookie: "" } });
  view.render().find((node) => node.type === "input").props.onChange({ target: { value: CPF } });
  view.render().find((node) => node.type === "li").props.onClick();
  await flush();
  assert.deepEqual(checkedRoles, [["operator"]]);
  assert.equal(url, "/operador/busca?ref=protected");
});

// 6 — registration errors hand the typed values back
test("customer registration returns the typed values on error", async () => {
  const calls = [];
  let failure = "23505";
  const client = { rpc: async (name, fields) => { calls.push({ name, fields }); return { data: null, error: { code: failure } }; } };
  const actions = loadModule(src("app/actions/customer-management.ts"), {
    "next/cache": { revalidatePath() {} }, "next/navigation": { redirect: (path) => { throw new Error(path); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "store_admin", store_id: "00000000-0000-4000-8000-000000000001" } }) },
    "@/lib/store/permissions": { storeCan: () => true }, "@/lib/operator/permissions": { operatorCan: () => true },
  });
  const form = (values) => { const data = new FormData(); for (const [key, value] of Object.entries(values)) data.set(key, value); return data; };
  const typed = { full_name: "Maria Souza", cpf: "529.982.247-25", phone: "(11) 91234-5678", email: "maria@exemplo.com.br", address_line: "Rua A", monthly_income: "2.500,00" };
  const duplicated = await actions.saveCustomerRegistration({}, form(typed));
  assert.equal(duplicated.error, "Este CPF já está cadastrado nesta loja.");
  assert.equal(duplicated.values.address_line, "Rua A");
  assert.equal(duplicated.values.monthly_income, "2.500,00");
  const invalid = await actions.saveCustomerRegistration({}, form({ ...typed, cpf: "111.111.111-11" }));
  assert.equal(invalid.error, "Informe um CPF válido.");
  assert.equal(invalid.values.full_name, "Maria Souza");
  const historicalEmail = await actions.saveCustomerRegistration({}, form({ ...typed, email: "sem-email+52998224725@cliente.invalid" }));
  assert.match(historicalEmail.error, /e-mail/);
  assert.equal(historicalEmail.values.email, "sem-email+52998224725@cliente.invalid");
  const invalidBirth = await actions.saveCustomerRegistration({}, form({ ...typed, birth_date: "0000-01-01" }));
  assert.match(invalidBirth.error, /data de nascimento/);
  assert.equal(invalidBirth.values.birth_date, "0000-01-01");
  const reservedName = await actions.saveCustomerRegistration({}, form({ ...typed, full_name: "Titular anonimizado" }));
  assert.equal(reservedName.error, "Informe o nome do cliente.");
  assert.equal(calls.length, 1, "invalid form fields never reach the database");
  failure = "P04A1";
  const anonymized = await actions.saveCustomerRegistration({}, form({ ...typed, id: "00000000-0000-4000-8000-000000000002" }));
  assert.match(anonymized.error, /anonimizado/);
  const editId = "00000000-0000-4000-8000-000000000002";
  failure = "P04A2";
  const fakeEdit = await actions.saveCustomerRegistration({}, form({ ...typed, id: editId, email: "sem-email+52998224725@cliente.invalid" }));
  assert.match(fakeEdit.error, /e-mail/);
  assert.equal(calls.at(-1).fields.p_data.keep_existing_email, false);
  const invalidChange = await actions.saveCustomerRegistration({}, form({ ...typed, id: editId, email: "a..b@example.test" }));
  assert.match(invalidChange.error, /e-mail/);
  assert.equal(calls.at(-1).fields.p_data.keep_existing_email, true);
  failure = "23505";
  await actions.saveCustomerRegistration({}, form({ ...typed, id: editId, email: "x", address_line: "Rua B" }));
  assert.equal(calls.at(-1).fields.p_data.keep_existing_email, true);
  assert.equal(calls.at(-1).fields.p_data.email, "x");
  assert.equal(calls.at(-1).fields.p_data.address_line, "Rua B");
  const registrationFormSource = readSource(src("components/customer-registration-form.tsx"));
  assert.match(registrationFormSource, /const saved = name === "email" \? existingEmail : customer\?\.\[name\]/);
  assert.match(registrationFormSource, /const value = String\(state\.values\?\.\[name\] \?\? saved/);
  assert.match(registrationFormSource, /defaultValue=\{mask \? mask\(value\) : value\}/);
});

test("the registration form preserves anonymized records and shows the normal form for active customers", () => {
  const form = (customer) => mount("components/customer-registration-form.tsx", "CustomerRegistrationForm", { customer }, {
    react: { useActionState: () => [{}, () => {}, false], useEffect() {}, useRef: () => ({ current: null }) },
    "@/app/actions/customer-management": { saveCustomerRegistration() {} }, "next/link": { default: "a" },
  });
  const base = { id: "fixture", store_id: "store", cpf: CPF, email: null };
  const anonymized = form({ ...base, full_name: "Titular anonimizado", phone: "" });
  assert.equal(anonymized.render()[0].props.role, "status");
  assert.match(anonymized.text(), /anonimizado/);
  assert.equal(anonymized.render().some(node => node.type === "form"), false);
  const legacy = form({ ...base, full_name: "Titular anonimizado", phone: "11999990000" });
  assert.ok(legacy.render().some(node => node.type === "form"));
  const active = form({ ...base, full_name: "Cliente QA", phone: "11999990000", email: "x" });
  const editEmail = active.render().find(node => node.type === "input" && node.props.name === "email");
  assert.equal(editEmail.props.type, "text");
  assert.equal(editEmail.props.inputMode, "email");
  assert.equal(editEmail.props.defaultValue, "x");
  const createEmail = form(undefined).render().find(node => node.type === "input" && node.props.name === "email");
  assert.equal(createEmail.props.type, "email");
});

// 7 — a temporary failure keeps the valid login link
async function linkPage(responses, returnTo) {
  let timer;
  const win = fakeWindow();
  win.location = { hash: "#" + "A".repeat(43), pathname: "/cliente/link" }; win.history = { replaceState() {} };
  win.setTimeout = (fn) => (timer = fn, 1); win.clearTimeout = () => {};
  const sent = [];
  let replaced;
  const view = mount("app/cliente/link/link-sign-in.tsx", "LinkSignIn", { returnTo }, { "next/navigation": { useRouter: () => ({ replace: (target) => { replaced = target; }, refresh() {} }) } },
    { window: win, fetch: async (_url, options) => { sent.push(JSON.parse(options.body).token); const next = responses.shift(); return Response.json(next.body, { status: next.status }); } });
  view.render(); timer();
  return { view, sent, replaced: () => replaced };
}
test("login link: 503 and 429 keep the token and the button; the same token then signs in", async () => {
  for (const [status, error, pattern] of [[503, "unavailable", /instável/], [429, "too_many", /Muitas tentativas/]]) {
    const page = await linkPage([{ status, body: { error } }, { status: 200, body: { ok: true } }]);
    await page.view.buttons()[0].props.onClick();
    page.view.render();
    assert.match(page.view.text(), pattern);
    assert.equal(page.view.buttons().length, 1, "the retry button stays");
    await page.view.buttons()[0].props.onClick();
    assert.equal(page.sent[0], page.sent[1]);
    assert.equal(page.replaced(), "/cliente/inicio");
  }
});
test("login link: used, expired or invalid links end the attempt", async () => {
  for (const error of ["used", "expired", "invalid"]) {
    const page = await linkPage([{ status: 401, body: { error } }]);
    await page.view.buttons()[0].props.onClick();
    page.view.render();
    assert.equal(page.view.buttons().length, 0);
  }
});

test("sign-in from a collection notice resumes authenticated contact preferences", async () => {
  const target = "/cliente/seguranca#preferencias-de-contato";
  const page = await linkPage([{ status: 200, body: { ok: true } }], target);
  assert.equal(page.replaced(), undefined);
  await page.view.buttons()[0].props.onClick();
  assert.equal(page.replaced(), target);
});

// 8 — switching channel is blocked while a code is being sent or checked
test("two-step login: method buttons are disabled while busy and the challenge stays with its method", async () => {
  let finish;
  const challenge = new Promise((resolve) => { finish = resolve; });
  const view = mount("app/entrar/verificar/verify-form.tsx", "VerifyForm", { totpId: "app", phoneId: "phone" }, { "next/navigation": { useRouter: () => ({}) }, "@/lib/auth/mfa-channel": { sendMessageCode: () => challenge }, "@/lib/supabase/client": { createSupabaseBrowserClient: () => ({}) } });
  const pending = view.buttons().find((node) => view.label(node).startsWith("Enviar")).props.onClick();
  const app = view.buttons().find((node) => view.label(node).startsWith("Aplicativo"));
  assert.equal(app.props.disabled, true);
  app.props.onClick();
  finish("challenge-whatsapp");
  await pending;
  view.render();
  assert.equal(view.values[0], "whatsapp", "the method did not change under the pending send");
  assert.equal(view.values[1], "challenge-whatsapp");
  assert.ok(view.text().includes("enviado pelo WhatsApp"));
});
test("two-step login: a thrown send failure does not leave the form busy", async () => {
  const view = mount("app/entrar/verificar/verify-form.tsx", "VerifyForm", { totpId: "app", phoneId: "phone" }, { "next/navigation": { useRouter: () => ({}) }, "@/lib/auth/mfa-channel": { sendMessageCode: async () => { throw new Error("network"); } }, "@/lib/supabase/client": { createSupabaseBrowserClient: () => ({}) } });
  await view.buttons().find((node) => view.label(node).startsWith("Enviar")).props.onClick();
  view.render();
  assert.match(view.text(), /Não foi possível enviar/);
  assert.notEqual(view.buttons().find((node) => view.label(node).startsWith("Aplicativo")).props.disabled, true);
});

test("two-step login: local validation and an expired challenge produce distinct recovery steps", async () => {
  let code = "123";
  const checks = [], sends = [];
  const view = mount("app/entrar/verificar/verify-form.tsx", "VerifyForm", {
    totpId: "app", phoneId: "phone",
  }, {
    "next/navigation": { useRouter: () => ({}) },
    "@/lib/auth/mfa-channel": { sendMessageCode: async (_client, id) => { sends.push(id); return "whatsapp-" + sends.length; } },
    "@/lib/supabase/client": { createSupabaseBrowserClient: () => ({
      auth: { mfa: { verify: async (request) => { checks.push(request); return { error: { code: "mfa_challenge_expired" } }; } } },
    }) },
  }, { FormData: class { get() { return code; } } });
  const button = (label) => view.buttons().find((node) => view.label(node).startsWith(label));
  const submit = () => view.render().find((node) => node.type === "form").props.onSubmit({ preventDefault() {}, currentTarget: {} });
  await button("Enviar código").props.onClick();
  await submit();
  const input = view.render().find((node) => node.type === "input");
  assert.equal(input.props.autoComplete, "one-time-code");
  assert.equal(input.props["aria-invalid"], true);
  assert.deepEqual(checks, []);
  assert.match(view.text(), /Digite os 6 dígitos/);
  code = "001-234";
  await submit();
  view.render();
  assert.deepEqual(checks, [{ factorId: "phone", challengeId: "whatsapp-1", code: "001234" }]);
  assert.match(view.text(), /O código expirou/);
  await button("Reenviar código").props.onClick();
  view.render();
  assert.doesNotMatch(view.text(), /O código expirou/);
  assert.match(view.text(), /Código enviado pelo WhatsApp/);
  assert.deepEqual(sends, ["phone", "phone"]);
});

test("staff login: a rejected auth request shows an error and unlocks the form", async () => {
  const view = mount("app/entrar/login-form.tsx", "LoginForm", {}, {
    "next/navigation": { useRouter: () => ({ replace() {}, refresh() {} }) },
    "@/lib/supabase/client": { supabaseConfigured: true, createSupabaseBrowserClient: () => ({ auth: { signInWithPassword: async () => { throw new Error("network"); } } }) },
  }, { FormData: class { get() { return "operator@example.com"; } } });
  const form = view.render().find((node) => node.type === "form");
  await form.props.onSubmit({ preventDefault() {}, currentTarget: {} });
  const nodes = view.render();
  assert.ok(nodes.some((node) => node.props?.role === "alert"), "the connection failure is announced");
  assert.equal(nodes.find((node) => node.type === "button" && node.props.type === "submit").props.disabled, false, "the form can be retried");
});

test("a successful login clears the previous unit before opening the new session", async () => {
  const steps = [];
  const view = mount("app/entrar/login-form.tsx", "LoginForm", {}, {
    "@/lib/store/active-unit.mjs": { clearBrowserUnitSelection: () => steps.push("clear") },
    "@/lib/supabase/client": { supabaseConfigured: true, createSupabaseBrowserClient: () => ({
      auth: { signInWithPassword: async () => ({ error: null }), mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: null }) } },
    }) },
  }, {
    FormData: class { get() { return "qa@example.invalid"; } },
    window: { location: { assign: (path) => steps.push(path) } },
  });
  const form = view.render().find((node) => node.type === "form");
  await form.props.onSubmit({ preventDefault() {}, currentTarget: {} });
  assert.deepEqual(steps, ["clear", "/inicio"]);
});

test("customer login: database failure is unavailable, not an invalid code", async () => {
  class BodyTooLargeError extends Error {}
  const route = loadModule(src("app/api/cliente/entrar/route.ts"), {
    "@/lib/customer/session": { finishCustomerLogin: async () => new Response(), loginCodeHash: () => "hash", newSessionToken: () => "token", sha256: () => "hash" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async () => ({ data: null, error: { code: "08006" } }) }) },
    "@/lib/http/bounded-body": { BodyTooLargeError, readBoundedJson: async () => ({ cpf: "11144477735", code: "123456" }) },
    "@/lib/customer/request-origin": { checkCustomerRequestOrigin: async () => "ok" },
  });
  const response = await route.POST(new Request("https://example.invalid/api/cliente/entrar", { method: "POST" }));
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "unavailable" });
});

test("customer login: the daily lock sends one notice to the registered contact after responding", async () => {
  let outcome = "locked_daily_notice";
  const deliveries = [];
  const scheduled = [];
  const { POST } = loadModule(src("app/api/cliente/entrar/route.ts"), {
    "next/server": { NextResponse: { json: Response.json }, after: fn => scheduled.push(fn) },
    "@/lib/customer/session": { loginCodeHash: () => "fixture", newSessionToken: () => "fixture", sha256: () => "fixture" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name) => ({
      data: name === "customer_login_contacts" ? [{ email: "synthetic@example.invalid" }] : outcome,
      error: null,
    }) }) },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: async () => ({ cpf: "11144477735", code: "123456" }) },
    "@/lib/customer/request-origin": { checkCustomerRequestOrigin: async () => "ok" },
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/messages/delivery": { sendCustomerMessageDelivery: async message => deliveries.push(message) },
  });
  const input = new Request("https://example.invalid/api/cliente/entrar", { method: "POST" });
  const initial = await POST(input);
  assert.equal(initial.status, 429);
  assert.deepEqual(await initial.json(), { error: "locked_daily" });
  assert.equal(scheduled.length, 1);
  assert.equal(deliveries.length, 0);
  await scheduled[0]();
  assert.equal(deliveries[0].email, "synthetic@example.invalid");
  outcome = "locked_daily";
  assert.equal((await POST(input)).status, 429);
  assert.equal(scheduled.length, 1);
});

test("set password: an unexpected auth failure unlocks the form and preserves a retry path", async () => {
  const view = mount("components/set-password-form.tsx", "SetPasswordForm", {}, {
    "@/app/actions/account-security": { changeAccountPassword: async () => { throw new Error("unexpected account action"); } },
    "next/navigation": { useRouter: () => ({ replace() {}, refresh() {} }) },
    "@/lib/supabase/client": { createSupabaseBrowserClient: () => ({ auth: { updateUser: async () => { throw new Error("network"); } } }) },
  }, { FormData: class { get(name) { return name === "password" ? "long-password-123" : "long-password-123"; } } });
  const form = view.render().find((node) => node.type === "form");
  await form.props.onSubmit({ preventDefault() {}, currentTarget: {} });
  const nodes = view.render();
  assert.ok(nodes.some((node) => node.props?.role === "alert"), "the failure is announced");
  assert.equal(nodes.find((node) => node.type === "button").props.disabled, false, "the user can retry");
});

// 9 — service request route answers JSON so the form keeps its data
test("customer request route returns the target as JSON for the background post", async () => {
  class BodyTooLargeError extends Error {}
  const route = (rpc) => loadModule(src("app/api/cliente/pedido/route.ts"), {
    "@/lib/customer/session": { customerToken: async () => "token", customerRpc: rpc },
    "@/lib/customer/attachment": { attachCustomerFile: async () => "1" },
    "@/lib/bank/payment-proof": { prepareCustomerPaymentProof: async () => "00000000-0000-4000-8000-000000000009" },
    "@/lib/http/bounded-body": { BodyTooLargeError, readBoundedFormData: async (request) => request.formData() },
  });
  const post = (handler, headers = {}) => { const body = new FormData(); body.set("kind", "duvida"); body.set("message", "Preciso de ajuda"); return handler.POST(new Request("https://example.invalid/api/cliente/pedido", { method: "POST", body, headers })); };
  const limited = route(async () => "too_many");
  const json = await post(limited, { accept: "application/json" });
  assert.equal(json.status, 200);
  assert.match((await json.json()).location, /erro=too_many/);
  const redirect = await post(limited);
  assert.equal(redirect.status, 303);
  assert.match(redirect.headers.get("location"), /erro=too_many/);
  assert.match((await (await post(route(async () => "00000000-0000-4000-8000-000000000009"), { accept: "application/json" })).json()).location, /enviado=1/);
});
test("new request form checks the file size and keeps the form after an error", () => {
  const source = readSource(src("app/cliente/(app)/atendimento/new-request-form.tsx"));
  assert.match(source, /file\.size > MAX_REQUEST_FILE_BYTES/);
  assert.match(source, /setBusy\(false\); return; \}/, "an error returns without resetting the form");
  assert.doesNotMatch(source, /form\.reset|\.reset\(\)/);
  assert.match(readSource(src("app/cliente/(app)/atendimento/page.tsx")), /<NewRequestForm/);
});

// 10 — installation prompt
test("dismissing the install prompt keeps the manual fallback available", async () => {
  const win = fakeWindow();
  win.setTimeout = setTimeout; win.clearTimeout = clearTimeout;
  let prompts = 0;
  const view = mount("app/cliente/install-app.tsx", "InstallApp", { variant: "compact" }, {}, { window: win, document: { referrer: "" }, navigator: { userAgent: "Chrome", platform: "Win32", maxTouchPoints: 0 }, location: { pathname: "/cliente" } });
  view.render();
  const event = () => { const item = new Event("beforeinstallprompt", { cancelable: true }); item.prompt = async () => { prompts++; }; item.userChoice = Promise.resolve({ outcome: "dismissed" }); return item; };
  win.dispatchEvent(event());
  await view.buttons()[0].props.onClick();
  assert.equal(view.buttons().length, 1, "the user can open manual instructions after dismissing");
  win.dispatchEvent(event());
  assert.equal(view.buttons().length, 1, "a new event restores the invite");
  await view.buttons()[0].props.onClick();
  assert.equal(prompts, 2);
});

test("desktop install remains available and explains browser installation when no prompt is offered", async () => {
  const win = fakeWindow();
  win.setTimeout = (callback) => { callback(); return 1; };
  win.clearTimeout = () => {};
  const view = mount("app/cliente/install-app.tsx", "InstallApp", { variant: "compact" }, {}, {
    window: win,
    document: { referrer: "" },
    navigator: { userAgent: "Chrome", platform: "Win32", maxTouchPoints: 0 },
    location: { pathname: "/loja" },
  });
  view.render();
  assert.equal(view.buttons().length, 1, "the desktop install entry stays visible without beforeinstallprompt");
  await view.buttons()[0].props.onClick();
  view.render();
  assert.match(view.text(), /Google Chrome/);
  assert.match(view.text(), /Microsoft Edge/);
});

// 13/14 — bulk answers
function requestActions({ sent = { whatsapp: true, email: false }, answered = true } = {}) {
  const calls = [];
  const rows = (ids) => ids.map((id) => ({ id, customer_name: "Ana Souza", store_id: null }));
  const client = {
    rpc: async (name, args) => { calls.push([name, args]); return { data: answered ? { name: "Ana Souza", phone: null, email: null } : null, error: null }; },
    from: (table) => {
      let ids = [];
      const chain = { select: () => chain, in: (_column, list) => { ids = list; return chain; }, eq: () => chain, maybeSingle: async () => ({ data: { body: "Olá, {nome}!" } }), then: (resolve) => resolve({ data: table === "customer_requests" ? rows(ids) : [] }) };
      return chain;
    },
  };
  const actions = loadModule(src("app/actions/customer-requests.ts"), {
    "next/cache": { revalidatePath() {} }, "next/navigation": { redirect: (path) => { throw new Error(path); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, user: { id: "operator" }, membership: { active: true, role: "operator" } }) },
    "@/lib/messages/welcome": { sendCustomerMessage: async () => sent },
  });
  return { actions, calls };
}
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const bulk = (count) => { const data = new FormData(); data.set("template", uuid(999)); for (let n = 1; n <= count; n++) data.append("ids", uuid(n)); return data; };
const target = async (promise) => { try { await promise; } catch (error) { return error.message; } };
test("bulk reply: 21 requests are refused before anything is saved; 20 go through", async () => {
  const over = requestActions();
  assert.match(await target(over.actions.answerSelectedRequests(bulk(21))), /erro=lote_limite/);
  assert.equal(over.calls.length, 0, "no partial batch");
  const exact = requestActions();
  assert.match(await target(exact.actions.answerSelectedRequests(bulk(20))), /lote=20&falhas=0/);
  assert.equal(exact.calls.length, 20);
});
test("bulk reply: saved answers and external notices are counted apart", async () => {
  assert.match(await target(requestActions({ sent: { whatsapp: false, email: false } }).actions.answerSelectedRequests(bulk(2))), /lote=2&falhas=0&sem_aviso=2/);
  assert.match(await target(requestActions({ sent: { whatsapp: true, email: false } }).actions.answerSelectedRequests(bulk(2))), /lote=2&falhas=0&sem_aviso=0/);
  assert.match(await target(requestActions({ answered: false }).actions.answerSelectedRequests(bulk(2))), /lote=0&falhas=2&sem_aviso=0/);
});

// 15 — honest message
test("proposal form does not promise that a reload recovers typed data", () => {
  const source = readSource("src/components/application-form.tsx");
  assert.doesNotMatch(source, /recarregue a página \(os dados digitados ficam salvos\)/);
  assert.match(source, /os dados e os arquivos continuam na tela/);
});

// 2 — variation price
test("changing the variation applies its price or the product price to editable offers", () => {
  const source = readSource("src/components/application-form.tsx");
  assert.match(source, /if \(product && !priceLocked\) setSaleAmount\(\(\(variant\?\.price_cents \?\? product\.price_cents\) \/ 100\)\.toFixed\(2\)\);/);
});

// 16 — invalid money in the street form
function fieldActions() {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push([name, args]); return { data: { id: uuid(5), store_name: "Loja" }, error: null }; } };
  const actions = loadModule(src("app/actions/field.ts"), {
    "next/cache": { revalidatePath() {} }, "next/navigation": { redirect: (path) => { throw new Error(path); } },
    "next/headers": { cookies: async () => ({ set() {} }) },
    "@/lib/security/field-receipt.mjs": { fieldReceiptCookie: () => ({ name: "qa", value: "receipt" }) },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, user: { id: "agent-qa" }, membership: { active: true, role: "field_agent" } }) },
    "@/lib/auth/invite": {}, "@/lib/messages/welcome": { sendCustomerMessage: async () => ({}) }, "@/lib/operator/permissions": {}, "@/lib/supabase/admin": {},
  });
  return { actions, calls };
}
const fieldForm = (extra) => { const data = new FormData(); for (const [key, value] of Object.entries({ store: "loja-teste", full_name: "Joana Silva QA", cpf: "529.982.247-25", phone: "(11) 91234-5678", consent: "yes", submission_token: "A".repeat(43), ...extra })) data.set(key, value); return data; };
test("street form: invalid money comes back as an error with the typed values", async () => {
  for (const [field, value] of [["monthly_income", "abc"], ["monthly_income", "-5"], ["amount", "1.200,000"]]) {
    const { actions, calls } = fieldActions();
    const state = await actions.submitFieldForm({}, fieldForm({ [field]: value }));
    assert.equal(state.error, field);
    assert.equal(state.values[field], value);
    assert.equal(calls.length, 0, "nothing is sent");
  }
});
test("street form: valid and empty money still go through", async () => {
  const { actions, calls } = fieldActions();
  assert.match(await target(actions.submitFieldForm({}, fieldForm({ monthly_income: "", amount: "1.200,00" }))), /\/rua\/nova\?referencia=/);
  assert.equal(calls[0][1].p_data.amount_cents, "120000");
  assert.equal(calls[0][1].p_data.monthly_income_cents, "");
});

// 17 — confirmed in Next 16 (preview, Edge): the uncontrolled reply box and selects of request A followed the click to B
test("each request detail is its own instance and a typed reply asks before being dropped", () => {
  const page = routeSource("src/app/operador/atendimentos/page.tsx");
  assert.match(page, /const detail = \(row: CustomerRequestRow\) => \{[\s\S]*?return <AdminPanel key=\{row\.id\}/);
  assert.match(page, /<AdminReplyDraftGuard \/>/);
  const guard = readSource(src("components/operator/reply-draft-guard.tsx"));
  assert.match(guard, /textarea\[name=response\]/);
  assert.match(guard, /window\.confirm\(/);
});
