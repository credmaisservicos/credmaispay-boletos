import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { importColumnModel, mapImportSpreadsheet, parseImportCsv, suggestImportColumns } from "../src/lib/store/import-file.ts";
import * as errors from "../src/lib/store/import-errors.ts";
import { loadTs } from "./_ts-module.mjs";

const jobId = "00000000-0000-4000-8000-000000000001";

test("saved headers match after reordering, accents and case, and preserve intentionally ignored columns", () => {
  const headers = ["Identificação", "Razão Social", "Telefone", "Contato principal 2"];
  assert.deepEqual(suggestImportColumns("customers", headers), ["", "full_name", "phone", ""]);
  const model = importColumnModel(headers, ["cpf", "full_name", "", "phone"]);
  const reordered = ["Contato PRINCIPAL 2", "Telefone", "RAZAO SOCIAL", "Identificacao"];
  const selection = suggestImportColumns("customers", reordered, model);
  assert.deepEqual(selection, ["phone", "", "full_name", "cpf"]);
  assert.deepEqual(mapImportSpreadsheet("customers", [
    { line: 1, cells: reordered }, { line: 4, cells: ["11990000000", "11990000001", "Cadastro QA", "00000000000"] },
  ], selection), [{ line: 4, phone: "11990000000", full_name: "Cadastro QA", cpf: "00000000000" }]);
  assert.throws(() => importColumnModel(["Identificação", "Identificacao"], ["cpf", "full_name"]), /cabeçalhos repetidos/);
  assert.throws(() => mapImportSpreadsheet("products", [{ line: 1, cells: ["SKU", "EAN"] }, { line: 2, cells: ["A", "B"] }], ["sku", "cpf"]), /campos escolhidos/);
});

test("internal observations are opt-in customer columns and product spreadsheets keep physical line positions", () => {
  assert.deepEqual(parseImportCsv("customers", "CPF;Observações\n00000000000;Nota fictícia QA"), [{
    line: 2, cpf: "00000000000", observation: "Nota fictícia QA",
  }]);
  assert.deepEqual(parseImportCsv("products", "Nome;Preço em centavos;Observações\n\nProduto QA;1050;Campo de cliente"), [{
    line: 3, name: "Produto QA", price_cents: 1050,
  }]);
});

test("model actions reauthorize the kind and unit and return only normalized model metadata", async () => {
  const calls = [];
  const client = { rpc: async (name, body) => { calls.push([name, body]); return { data: jobId }; } };
  const { saveImportColumnModel } = loadTs("src/app/actions/import-column-models.ts", {
    zod: { z }, "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/store/context": { requireStoreCan: async capability => { calls.push(capability); return { storeId: "unit-qa", client }; } },
  });
  assert.match((await saveImportColumnModel("outra", "customers", "Modelo QA", { doc: "cpf" })).error, /unidade ativa/);
  assert.match((await saveImportColumnModel("unit-qa", "customers", "Modelo QA", { "não normalizado": "cpf" })).error, /Confira/);
  const saved = await saveImportColumnModel("unit-qa", "products", " Lote QA ", { referencia: "sku" });
  assert.deepEqual(saved.model, { id: jobId, name: "Lote QA", columns: { referencia: "sku" } });
  assert.deepEqual(calls, ["clientes_importar", "clientes_importar", "produtos_importar",
    ["save_store_import_column_model", { p_kind: "products", p_name: "Lote QA", p_columns: { referencia: "sku" } }]]);
});

test("the report is gated by the audited RPC and emits only line numbers and error text", async () => {
  const outcomes = [
    { error: { code: "42501" }, expected: 404 }, { error: { code: "P0D05" }, expected: 410 }, { data: null, expected: 503 },
    { data: [{ row_number: 2, source_line: 7, error_codes: ["invalid_cpf"], fields: { name: "Cliente privado QA", cpf: "00000000000" } }], expected: 200 },
  ];
  for (const { expected, ...rpc } of outcomes) {
    const { GET } = loadTs("src/app/loja/importacoes/[id]/erros/route.ts", {
      zod: { z }, "@/lib/preview/client": { isPreviewMode: async () => false }, "@/lib/store/import-errors": errors,
      "@/lib/csv": loadTs("src/lib/csv.ts"),
      "@/lib/store/context": { requireStore: async () => ({ client: { rpc: async (name, args) => {
        assert.equal(name, "export_store_import_error_report"); assert.deepEqual(args, { p_job_id: jobId }); return rpc;
      } } }) },
    });
    const href = errors.importErrorsHref(jobId, "00000000-0000-4000-8000-000000000002");
    const request = new Request(`https://app.test${href}`);
    assert.equal(new URL(request.url).searchParams.get("unidade"), "00000000-0000-4000-8000-000000000002");
    const response = await GET(request, { params: Promise.resolve({ id: jobId }) });
    assert.equal(response.status, expected);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.text();
    if (expected === 200) { assert.match(body, /2;7;invalid_cpf;Confira o CPF/); assert.doesNotMatch(body, /privado|00000000000/); }
    else assert.equal(response.headers.get("content-disposition"), null);
  }
});
