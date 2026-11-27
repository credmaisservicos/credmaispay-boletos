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
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree?.props ? [tree, ...nodes(tree.props.children)] : [];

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
    "./applications-table": { ApplicationsTable: "applications-table" },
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
    assert.equal(tree.find(node => node.props.id === "operator-search").props.placeholder, "Cliente, telefone, protocolo ou loja");
    assert.equal(tree.some(node => node.type === "a" && node.props.href.includes("/exportar")), false);
  }
});

test("a sealed search remains in links without exposing its value to Financeiro", async () => {
  const ref = documents.sealDocument(customerCpf);
  const { tree, queryCalls } = await proposalList("finance", { ref });
  assert.equal(queryCalls[0].p_query, customerCpf);
  assert.equal(tree.find(node => node.props.id === "operator-search").props.defaultValue, "");
  assert.match(tree.find(node => node.type === "applications-table").props.returnTo, /\?ref=/);
  assert.equal(tree.find(node => node.type === "applications-table").props.returnTo.includes(customerCpf), false);
});

test("credit keeps the full CPF and the authorized proposal export", async () => {
  const { tree } = await proposalList("analyst", { ref: documents.sealDocument(customerCpf) });
  assert.equal(tree.find(node => node.type === "applications-table").props.rows[0].cpf, "000.000.000-42");
  assert.equal(tree.some(node => node.type === "a" && node.props.href.includes("/exportar")), true);
});
