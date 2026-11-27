import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { parseImportCsv } from "../src/lib/store/import-file.ts";
import { loadTs } from "./_ts-module.mjs";

const jobId = "00000000-0000-4000-8000-000000000001";
const lines = [{ line: 2, cpf: "00000000000", full_name: "Cliente QA" }];
const parseCustomerImportCsv = text => parseImportCsv("customers", text);

function fixture({ demo = false, applyError = null } = {}) {
  const calls = [];
  const client = {
    async rpc(name, args) {
      calls.push([name, args]);
      if (name === "preview_store_customer_import") return { data: jobId };
      return applyError ? { error: { code: applyError } } : { data: { created: 1, updated: 2, skipped: 3, rejected: 4 } };
    },
    from(table) {
      let after = 0;
      const query = {
        select() { return this; },
        eq(key, value) { calls.push([table, key, value]); return this; },
        order(key) { calls.push(["order", key]); return this; },
        gt(key, value) { calls.push(["cursor", key, value]); after = value; return this; },
        limit(value) { calls.push(["limit", value]); return Promise.resolve({ data: Array.from({ length: after === 0 ? 26 : 3 }, (_, i) => ({ row_number: after + i + 1 })) }); },
        maybeSingle() { return Promise.resolve({ data: { status: "staged", total_rows: 28, rejected_rows: 4 } }); },
      };
      return query;
    },
  };
  const actions = loadTs("src/app/loja/clientes/importar/actions.ts", {
    zod: { z }, "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    "@/lib/store/context": { requireStoreCan: async key => { calls.push(["capability", key]); return { client, storeId: "unit-qa", user: { id: "owner-qa" } }; } },
    "@/lib/preview/client": { isPreviewMode: async () => demo },
  });
  return { actions, calls };
}

test("customer CSV preserves leading zeroes, physical line numbers, quoted addresses and PJ markers", () => {
  const parsed = parseCustomerImportCsv('\uFEFF\r\nnome;cpf;endereço;cnpj;renda mensal centavos\r\n"QA; Pessoa";00000000000;"Rua, 1\nLinha \"\"dois\"\"";;500\r\n\r\nEmpresa QA;;;00000000000000;\r\n');
  assert.deepEqual(parsed, [
    { line: 3, full_name: "QA; Pessoa", cpf: "00000000000", address_line: 'Rua, 1\nLinha "dois"', monthly_income_cents: 500 },
    { line: 6, full_name: "Empresa QA", cnpj: "00000000000000", person_type: "pj" },
  ]);
  assert.throws(() => parseCustomerImportCsv('nome;cpf\n"sem aspas finais'), /aspas/);
  assert.throws(() => parseCustomerImportCsv("nome;telefone\nQA;11990000000"), /coluna CPF/);
  assert.throws(() => parseCustomerImportCsv("nome;cpf;telefone;WhatsApp\nQA;00000000000"), /uma coluna por campo/);
});

test("customer staging requires a declaration and active-unit match and paginates by row number", async () => {
  const { actions, calls } = fixture();
  assert.match((await actions.previewCustomerImport("outra", lines, "overwrite", true)).error, /unidade ativa/);
  assert.match((await actions.previewCustomerImport("unit-qa", lines, "fill_missing", false)).error, /base legal/);
  assert.match((await actions.previewCustomerImport("unit-qa", Array(501).fill(lines[0]), "fill_missing", true)).error, /500/);
  assert.equal(calls.filter(([name]) => name === "preview_store_customer_import").length, 0);
  const first = (await actions.previewCustomerImport("unit-qa", lines, "fill_missing", true)).data;
  assert.equal(first.rows.length, 25);
  assert.equal(first.nextAfter, 25);
  assert.ok(calls.some(([name, args]) => name === "preview_store_customer_import" && args.p_basis_confirmed === true && args.p_mode === "fill_missing" && args.p_origin === "spreadsheet"));
  assert.ok(calls.some(([table, key, value]) => table === "import_rows" && key === "import_jobs.created_by" && value === "owner-qa"));
  const next = (await actions.readCustomerImportPreview("unit-qa", jobId, 25)).data;
  assert.equal(next.rows[0].row_number, 26);
  assert.equal(next.nextAfter, null);
  assert.ok(calls.some(call => call.join(":") === "cursor:row_number:25"));
});

test("customer apply honors preview mode, revalidates stale jobs and refreshes after success", async () => {
  const demo = fixture({ demo: true });
  assert.match((await demo.actions.applyCustomerImport("unit-qa", jobId)).error, /Entre no painel/);
  assert.equal(demo.calls.some(([name]) => name === "apply_store_customer_import"), false);
  const stale = fixture({ applyError: "P0D05" });
  assert.match((await stale.actions.applyCustomerImport("unit-qa", jobId)).error, /prévia expirou/);
  assert.equal(stale.calls.some(([name]) => name === "revalidate"), false);
  const successful = fixture();
  assert.deepEqual((await successful.actions.applyCustomerImport("unit-qa", jobId)).data, { created: 1, updated: 2, skipped: 3, rejected: 4 });
  assert.deepEqual(successful.calls.at(-1), ["revalidate", "/loja/clientes"]);
});
