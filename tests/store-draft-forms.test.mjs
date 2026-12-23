import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as commercial from "../src/lib/commercial-reporting.ts";
import * as rules from "../src/lib/store-modules.ts";
import { noteUndoRemaining } from "../src/lib/store/note-undo.ts";
import * as customerEmail from "../src/lib/customer/email.ts";
import { loadTsTree } from "./_ts-module.mjs";
const require = createRequire(import.meta.url);
const ID = "11111111-1111-4111-8111-111111111111";
function load(path, imports = {}) {
  const module = { exports: {} };
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  new Function("require", "module", "exports", js)(name => imports[name] ?? require(name), module, module.exports);
  return module.exports;
}
const helpers = load("../src/lib/store/form-state.ts", { "@/lib/commercial-reporting": commercial });
const form = fields => { const data = new FormData(); for (const [key, value] of Object.entries(fields)) data.set(key, value); return data; };
function boardHarness({ denied = false, error = null, network = false, changed = true, admin = false } = {}) {
  const writes = [], filters = [], redirects = [], invalidated = [];
  const query = { insert(value) { writes.push(value); return this; }, update(value) { writes.push(value); return this; }, eq(...args) { filters.push(args); return this; }, select() { return this; }, then(resolve, reject) { return (network ? Promise.reject(Error("offline")) : Promise.resolve({ data: changed ? [{ id: ID }] : [], error })).then(resolve, reject); } };
  const imports = {
    "next/cache": { revalidatePath: path => invalidated.push(path) },
    "next/navigation": { redirect(path) { redirects.push(path); throw Error(`REDIRECT ${path}`); } },
    "@/lib/auth/access": { getAccessContext: async () => denied ? null : ({ client: { from: () => query }, membership: { active: true, store_id: "own-store", role: admin ? "store_admin" : "store_staff" }, user: { id: "own-user" } }) },
    "@/lib/customer/session": {}, "@/lib/messages/welcome": {}, "@/lib/operator/permissions": {}, "@/lib/store/permissions": {}, "@/lib/store/performance-filters": {},
    "@/lib/store/form-state": helpers, "@/lib/store/customer-tags": {}, "@/lib/store/store-logo": {}, "@/lib/security/document-ref.mjs": {},
    "@/lib/store/note-undo": { noteUndoRemaining },
    "@/lib/bank/agreement-boletos": {},
  };
  return { ...load("../src/app/actions/wave2.ts", imports), ...load("../src/app/actions/store-edits.ts", imports), writes, filters, redirects, invalidated };
}

test("board errors preserve body and pin selection; unauthorized edits cannot become successful writes", async () => {
  const bad = boardHarness();
  const invalid = await bad.postBoard({}, form({ body: " ", pinned: "yes" }));
  assert.equal(invalid.values.body, " "); assert.equal(invalid.values.pinned, "yes"); assert.equal(bad.writes.length, 0);
  for (const options of [{ error: { code: "42501" } }, { network: true }, { changed: false }]) {
    const h = boardHarness(options);
    const state = await h.updateBoardPost({}, form({ id: ID, body: "Texto preservado" }));
    assert.equal(state.values.body, "Texto preservado"); assert.ok(state.message); assert.equal(h.redirects.length, 0); assert.equal(h.invalidated.length, 0);
    assert.ok(h.filters.some(([key, value]) => key === "store_id" && value === "own-store"));
  }
  const denied = boardHarness({ denied: true });
  await assert.rejects(denied.postBoard({}, form({ body: "Texto" })), /REDIRECT \/entrar/); assert.equal(denied.writes.length, 0);
});

test("board success derives store and author from session, ignores forged state and keeps only list context", async () => {
  const h = boardHarness();
  await assert.rejects(h.postBoard({ values: { body: "forged" } }, form({ body: "Recado real", pinned: "yes", store_id: "foreign", created_by: "foreign", return_query: "q=equipa&pagina=3&filtro=meus&redirect=https://evil.test" })), error => {
    const url = new URL(error.message.replace("REDIRECT ", ""), "https://example.test");
    assert.equal(url.pathname, "/loja/mural"); assert.equal(url.searchParams.get("pagina"), "3"); assert.equal(url.searchParams.has("redirect"), false); return true;
  });
  assert.deepEqual(h.writes[0], { body: "Recado real", pinned: false, store_id: "own-store", created_by: "own-user" });
});

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...nodes(tree.props?.children)];
}
test("client forms restore submitted text, dates and selectors; network failure preserves values without swallowing redirects", async () => {
  let state = { message: "Falha", values: { request_key: "original-request", sale_id: ID, kind: "delivered", scheduled_on: "2026-11-20", notes: "Texto digitado", body: "Recado digitado", pinned: "yes", amount: "1.234,56", description: "Produto digitado" } }, reducer;
  const fail = async () => { throw Error("offline"); };
  const imports = {
    react: { useActionState(fn) { reducer = fn; return [state, "submit", false]; } },
    "next/link": { default: "link" }, "next/navigation": { unstable_rethrow(error) { if (error.message === "NEXT_REDIRECT") throw error; } },
    "@/app/actions/store-modules": { saveStoreQuotation: fail, addStoreAftersale: fail }, "@/app/actions/wave2": { postBoard: fail }, "@/app/actions/store-edits": { updateBoardPost: fail },
    "@/lib/store-modules": rules, "@/lib/store/form-state": helpers, "@/components/store-modules-forms": load("../src/components/store-modules-forms.tsx"),
  };
  const components = load("../src/components/store-draft-forms.tsx", imports);
  const event = nodes(components.StoreAftersaleForm({ choices: [{ id: ID, label: "Compra" }], requestKey: ID, today: "2026-11-10", returnQuery: "" }));
  for (const key of ["sale_id", "kind", "scheduled_on", "notes"]) assert.equal(event.find(node => node.props.name === key).props.defaultValue, state.values[key]);
  assert.equal(event.find(node => node.props.name === "request_key").props.value, "original-request");
  const offline = await reducer({}, form({ notes: "Meu texto" })); assert.equal(offline.values.notes, "Meu texto"); assert.ok(offline.message);
  const board = nodes(components.StoreBoardForm({ canPin: true, preview: false, returnQuery: "" }));
  assert.equal(board.find(node => node.props.name === "body").props.defaultValue, "Recado digitado"); assert.equal(board.find(node => node.props.name === "pinned").props.defaultChecked, true);
  const quote = nodes(components.StoreQuotationForm({ customers: [], requestKey: ID, maxInstallments: 12, today: "2026-11-10", returnQuery: "" }));
  const terms = quote.find(node => node.type === imports["@/components/store-modules-forms"].StoreModuleTerms);
  assert.equal(nodes(terms.type(terms.props)).find(node => node.props.name === "amount").props.defaultValue, "1.234,56");
  imports["@/app/actions/store-modules"].addStoreAftersale = async () => { throw Error("NEXT_REDIRECT"); };
  components.StoreAftersaleForm({ choices: [], requestKey: ID, today: "2026-11-10", returnQuery: "" });
  await assert.rejects(reducer({}, form({ notes: "Texto" })), /NEXT_REDIRECT/);
  state = {};
});

test("preview aftersale RPC filters name, product and protocol before pagination with exact scoped totals", () => {
  const customers = [{ id: "c", store_id: "own", full_name: "Ana Silva" }, { id: "foreign", store_id: "other", full_name: "Ana Silva" }];
  const applications = Array.from({ length: 1205 }, (_, i) => ({ id: `a${i}`, store_id: "own", customer_id: "c", protocol: `P-${i}`, sale_description: "Geladeira" }));
  applications.push({ id: "foreign", store_id: "other", customer_id: "foreign", protocol: "foreign", sale_description: "Geladeira" });
  const sales = applications.map(app => ({ id: app.id, store_id: app.store_id, application_id: app.id, sale_amount_cents: 10000, status: "active", created_at: "2026-11-10T12:00:00Z" }));
  const store_aftersale_events = [
    { id: "qa-late", store_id: "own", sale_id: "a1204", kind: "in_review", scheduled_on: "2020-01-01", created_at: "2026-11-10T12:00:00Z" },
    { id: "qa-done", store_id: "own", sale_id: "a1203", kind: "delivered", scheduled_on: "2020-01-01", created_at: "2026-11-10T12:00:00Z" },
  ];
  const { previewRpc } = loadTsTree("src/lib/preview/rpc.ts", { "@/lib/customer/email": customerEmail, "@/lib/preview/fixtures": { PREVIEW_TABLES: { customers, applications, sales, store_aftersale_events } } });
  const result = previewRpc("store_aftersales_page", { p_query: "ana", p_page: 51, p_id: "foreign" }, "own").data;
  assert.equal(result.total, 1205); assert.equal(result.items.length, 20); assert.equal(result.focused, null);
  assert.equal(previewRpc("store_aftersales_page", { p_query: "Geladeira" }, "own").data.total, 1205);
  assert.equal(previewRpc("store_aftersales_page", { p_query: "P-1204" }, "own").data.total, 1);
  assert.equal(previewRpc("store_aftersales_page", { p_query: "Ana", p_stage: "cancelled" }, "own").data.total, 0);
  const overdue = previewRpc("store_aftersales_page", { p_aftersale: "in_review", p_deadline: "late", p_id: "a1203" }, "own").data;
  assert.equal(overdue.total, 1);
  assert.equal(overdue.items[0].id, "a1204");
  assert.equal(overdue.focused.deadline_state, "closed");
});
