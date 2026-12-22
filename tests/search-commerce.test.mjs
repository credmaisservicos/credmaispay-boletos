import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const saleId = "40000000-0000-4000-8000-000000000001";
const applicationId = "40000000-0000-4000-8000-000000000002";
const loan = { id: saleId, application_id: applicationId, sale_amount_cents: 90000 };
const installment = { id: "inst", sale_id: saleId, installment_number: 1, amount_cents: 30000, due_on: "2026-12-10", boleto_url: "https://example.invalid/boleto" };
const tables = { sales: [loan], installments: [installment], store_payouts: [{ id: "payout", sale_id: saleId, amount_cents: 85000 }] };

function setup(failTable = null) {
  const calls = [];
  const { outputText } = ts.transpileModule(readFileSync(new URL("../src/lib/queries/search-commerce.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const exports = {};
  new Function("require", "exports", outputText)(name => name === "./payouts" ? {
    readPayoutFilters: (filters) => filters,
    loadStorePayoutPage: async (_, filters, page, term) => {
      calls.push(["store_payout_page", filters, page, term]);
      return { rows: [{ id: "payout", sale_id: saleId, application_id: applicationId, amount_cents: 85000, customer_name: "Ana", protocol: "CMP-123" }], error: null };
    },
  } : {}, exports);
  const client = { from(table) {
    calls.push([table]);
    const query = new Proxy({}, { get(_, key) { return key === "then" ? (resolve) => resolve({ data: failTable === table ? null : tables[table], error: failTable === table ? { code: "offline" } : null }) : () => query; } });
    return query;
  } };
  return { client, calls, search: exports.searchCommerce };
}

test("a busca do operador liga venda, parcela e antecipação ao registro já autorizado", async () => {
  const { client, search } = setup();
  const hits = await search(client, "CMP-123", [{id:applicationId,protocol:"CMP-123"}], "operator");
  assert.equal(hits.vendas[0].href, `/operador/solicitacoes/${applicationId}?aba=venda`);
  assert.equal(hits.boletos[0].href, `/operador/solicitacoes/${applicationId}?aba=venda#venda`);
  assert.equal(hits.antecipacoes[0].href, "/operador/repasses?q=CMP-123#historico");
});

test("a loja consulta antecipações sem exigir acesso a propostas e pula dados proibidos", async () => {
  const { client, calls, search } = setup();
  const hits = await search(client, "Ana", [], "store", { sales: false, payouts: true });
  assert.equal(hits.vendas.length, 0);
  assert.equal(hits.boletos.length, 0);
  assert.equal(hits.antecipacoes[0].href, "/loja/repasses?origem=antecipacao&q=CMP-123#extrato");
  assert.deepEqual(calls, [["store_payout_page", { origem: "antecipacao" }, 1, "Ana"]]);
});

test("a busca financeira não mostra resultados parciais quando uma leitura falha", async () => {
  const { client, search } = setup("sales");
  const hits = await search(client, "CMP-123", [{ id: applicationId, protocol: "CMP-123" }], "operator");
  assert.equal(hits.error, true);
  assert.deepEqual(hits.vendas, []);
  assert.deepEqual(hits.boletos, []);
  assert.deepEqual(hits.antecipacoes, []);
});
