import assert from "node:assert/strict";
import test from "node:test";
import * as format from "../src/lib/format.ts";
import * as documents from "../src/lib/security/document-ref.mjs";
import { loadTs } from "./_ts-module.mjs";

const jsx = (type, props) => ({ type, props });
const runtime = { jsx, jsxs: jsx };
const customerCpf = "00000000042";
const phone = "(11) 90000-0042";
const labels = loadTs("src/lib/ui/labels.ts", { "../format.ts": format });
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree?.props ? [tree, ...Object.values(tree.props).flatMap(nodes)] : [];

async function proposalList(role, query, cpf = customerCpf) {
  const queryCalls = [];
  const savedViews = {
    select() { return this; }, eq() { return this; }, order() { return this; },
    async limit() { return { data: [], error: null }; },
  };
  const { default: page } = loadTs("src/app/operador/solicitacoes/page.tsx", {
    "react/jsx-runtime": runtime,
    "@/lib/operator/context": {
      requireOperator: async () => ({ client: { from: () => savedViews }, membership: { operator_role: role }, user: { id: "operator-qa" } }),
    },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/operator/application-list": loadTs("src/lib/operator/application-list.ts"),
    "@/lib/operator/saved-requests-view": { normalizeSavedRequestsView: query => query },
    "@/lib/security/document-ref.mjs": documents,
    "@/lib/ui/labels": labels,
    "@/lib/ui/masks": loadTs("src/lib/ui/masks.ts"),
    "@/lib/billing/payment-terms": { frequencyLabel: () => "Mensal" },
    "@/components/list-pagination": { positivePage: () => 1 },
    "./operator-application-table": { OperatorApplicationTable: "applications-table" },
    "@/components/search-form": { SearchForm: "search-form" },
    "@/lib/queries/applications": {
      APPLICATION_PAGE_SIZE: 50,
      requestGroupCount: () => 0,
      async loadApplicationRequestList(_client, args) {
        queryCalls.push(args);
        return {
          page: 1, count: 1, daily: {}, current_funnel: [0, 0, 0, 0],
          items: [{
            id: "application-qa", protocol: "QA-042", cpf, status: "submitted",
            proposed_installment_count: 2, proposed_installment_cents: 12_500,
            proposed_sale_amount_cents: 25_000, created_at: "2026-11-01T12:00:00Z",
          }],
        };
      },
    },
  });
  return { tree: nodes(await page({ searchParams: Promise.resolve(query) })), queryCalls };
}

test("Financeiro receives only the final two digits in the proposal drawer, for either RPC shape", async () => {
  for (const cpf of [customerCpf, "***.***.***-42"]) {
    const { tree, queryCalls } = await proposalList("finance", { q: phone }, cpf);
    assert.equal(queryCalls[0].p_query, phone);
    assert.equal(tree.find(node => node.type === "applications-table").props.rows[0].cpf, "***.***.***-42");
    assert.equal(tree.find(node => node.type === "search-form").props["aria-label"], "Buscar solicitações");
    assert.equal(tree.find(node => node.type === "input" && node.props.type === "search").props.placeholder, "Cliente, telefone ou protocolo");
    assert.equal(tree.some(node => typeof node.props?.href === "string" && node.props.href.includes("/exportar")), false);
  }
});

test("a sealed search remains in links without exposing its value to Financeiro", async () => {
  const ref = documents.sealDocument(customerCpf);
  const { tree, queryCalls } = await proposalList("finance", { ref });
  assert.equal(queryCalls[0].p_query, customerCpf);
  const search = tree.find(node => node.type === "input" && node.props.type === "search");
  assert.equal(search.props.defaultValue, "");
  assert.equal(JSON.stringify(tree).includes(customerCpf), false, "the active filter never echoes the sealed CPF");
  assert.match(tree.find(node => node.type === "applications-table").props.returnTo, /\?ref=/);
  assert.equal(tree.find(node => node.type === "applications-table").props.returnTo.includes(customerCpf), false);
});

test("credit keeps the full CPF and the authorized proposal export", async () => {
  const { tree } = await proposalList("analyst", { ref: documents.sealDocument(customerCpf) });
  assert.equal(tree.find(node => node.type === "applications-table").props.rows[0].cpf, "000.000.000-42");
  assert.equal(tree.some(node => typeof node.props?.href === "string" && node.props.href.includes("/exportar")), true);
});


const storeId = "61000000-0000-4000-8000-000000000001";
const customerId = "61000000-0000-4000-8000-000000000002";
const customer = { id: customerId, full_name: "Cliente QA", cpf: customerCpf, created_at: "2026-11-01T12:00:00Z" };

async function storeCustomers(canReadCpf, search) {
  const calls = [];
  const query = {
    select(...args) { calls.push(["select", ...args]); return this; },
    eq(...args) { calls.push(["eq", ...args]); return this; },
    ilike(...args) { calls.push(["ilike", ...args]); return this; },
    order() { return this; },
    async range() { calls.push(["range"]); return { data: [customer], count: 1, error: null }; },
  };
  const { StoreCustomers } = loadTs("src/app/operador/lojas/[id]/store-customers.tsx", {
    "react/jsx-runtime": runtime,
    "next/link": { default: "a" },
    "@/lib/security/document-ref.mjs": documents,
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [] }) },
    "@/lib/ui/labels": labels,
  });
  return {
    tree: nodes(await StoreCustomers({ client: { from: () => query }, canReadCpf, storeId, search, page: 1 })),
    calls,
  };
}

test("store customer search and financial profile use the customer ID without selecting CPF", async () => {
  const { tree, calls } = await storeCustomers(false, { term: "Cliente QA", ref: "" });
  assert.doesNotMatch(calls[0][1], /\bcpf\b/);
  assert.deepEqual(calls.slice(1), [["eq", "store_id", storeId], ["ilike", "full_name", "%Cliente QA%"], ["range"]]);
  assert.equal(tree.find(node => node.props.className === "osd-customer-name").props.href, "/operador/cpf/r/" + customerId);

  for (const term of [customerCpf, customerCpf.slice(0, 4)]) {
    const rejected = await storeCustomers(false, { term, ref: documents.sealDocument(term) });
    assert.ok(rejected.calls.every(([method]) => method !== "range"));
    assert.equal(rejected.tree.find(node => node.props.id === "store-customer-search").props.defaultValue, "");
    assert.match(JSON.stringify(rejected.tree), /Use o nome para buscar clientes/);
  }

  const credit = await storeCustomers(true, { term: customerCpf, ref: documents.sealDocument(customerCpf) });
  assert.match(credit.calls[0][1], /\bcpf\b/);
  assert.deepEqual(credit.calls[2], ["eq", "cpf", customerCpf]);
  assert.equal(documents.openDocument(credit.tree.find(node => node.props.className === "osd-customer-name").props.href.split("/").at(-1)), customerCpf);
});

async function reminders(role) {
  const reads = [];
  const task = { id: "task-qa", title: "Cliente QA", customer_id: customerId, due_at: "2020-11-01T12:00:00Z", updated_at: "2020-11-01T12:00:00Z" };
  const query = {
    select(...args) { reads.push(args); return this; },
    eq() { return this; }, is() { return this; }, order() { return this; },
    async limit() { return { data: [task], error: null }; },
    async in() { return { data: [customer] }; },
  };
  const { default: page } = loadTs("src/app/operador/tarefas/page.tsx", {
    "react/jsx-runtime": runtime,
    "@/components/operator/task-card": { TaskCard: "task-card" },
    "@/lib/operator/context": {
      requireOperator: async () => ({ client: { from: () => query }, membership: { operator_role: role }, user: { id: "operator-qa" } }),
    },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [], error: null }) },
    "@/lib/security/document-ref.mjs": documents,
    "@/lib/ui/labels": labels,
  });
  const tree = nodes(await page({ searchParams: Promise.resolve({}) }));
  return { href: tree.find(node => node.type === "task-card").props.task.customerHref, reads };
}

test("reminders use the financial profile for Financeiro and preserve the credit link for Análise", async () => {
  const finance = await reminders("finance");
  assert.equal(finance.href, "/operador/cpf/r/" + customerId);
  assert.equal(finance.reads.length, 1);
  const credit = await reminders("analyst");
  assert.equal(documents.openDocument(credit.href.split("/").at(-1)), customerCpf);
  assert.equal(credit.reads[1][0], "id, cpf");
});
