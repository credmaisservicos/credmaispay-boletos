import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { auditedCsvResponse } = loadTs("src/lib/csv.ts");
const url = new URL("https://test.invalid/loja/clientes/exportar");
url.searchParams.set("q", "nome sintético");
url.searchParams.set("filtro", "arquivados");

test("export masks every CPF column and only sends filter names and counts to the audit", async () => {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } };
  const response = await auditedCsvResponse(client, new Request(url), "loja/clientes", "clientes.csv",
    ["Nome", "CPF", "CPF"], [["Cliente QA", "123.456.789-09", "12345678909"]]);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /Cliente QA;\*\*\*\.\*\*\*\.\*\*\*-09;\*\*\*\.\*\*\*\.\*\*\*-09/);
  assert.deepEqual(calls, [{ name: "record_data_export", args: { p_scope: "loja/clientes", p_filters: ["filtro", "q"], p_row_count: 1,
    p_full_document: false, p_period: {}, p_operator_store: null } }]);
});

test("a missing audit acknowledgement blocks the export", async () => {
  const response = await auditedCsvResponse({ rpc: async () => ({ data: false }) }, new Request(url), "loja/clientes", "clientes.csv", ["Nome"], [["Cliente QA"]]);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("content-disposition"), null);
  assert.doesNotMatch(await response.text(), /Cliente QA/);
});

test("the complete CPF option requires a fresh confirmation and a database audit", async () => {
  let confirmed = false;
  const { auditedCsvResponse: download } = loadTs("src/lib/csv.ts", {
    "@/lib/auth/step-up": { requireFreshMfa: async (_client, path) => {
      assert.match(path, /cpf_completo=1/);
      if (!confirmed) throw new Error("confirmation required");
    } },
  });
  const client = { rpc: async (_name, args) => {
    assert.equal(args.p_full_document, true);
    return { data: true, error: null };
  } };
  const request = new Request(`${url}&cpf_completo=1`);
  const use = () => download(client, request, "loja/clientes", "clientes.csv", ["CPF"], [["123.456.789-09"]]);
  await assert.rejects(use(), /confirmation required/);
  confirmed = true;
  assert.match(await (await use()).text(), /123\.456\.789-09/);
});

test("every panel export route registers the download or calls the audited LGPD function", () => {
  const app = new URL("../src/app/", import.meta.url);
  const files = readdirSync(app, { recursive: true }).map(name =>name.replaceAll("\\", "/"));
  for (const route of files.filter(name => /\/(exportar|exportar-modulos)\/route\.ts$/.test(name))) {
    const source = readFileSync(new URL(route, app), "utf8");
    if (route === "operador/configuracoes/contratos-loja/exportar/route.ts") {
      assert.match(source, /rpc\("export_store_terms_acceptances", \{ p_publication_id: publication\.data \}\)/);
      assert.match(source, /if \(error \|\| !parsed\.success\)[\s\S]*?status: 503[\s\S]*?return csvResponse/);
      const migration = readFileSync(new URL("../supabase/migrations/202611260362_store_terms_acceptance_export.sql", import.meta.url), "utf8");
      assert.match(migration, /create function public\.export_store_terms_acceptances/);
      assert.match(migration, /insert into public\.audit_events\([\s\S]*?'data\.exported'[\s\S]*?'publication_id',p_publication_id[\s\S]*?'row_count',jsonb_array_length\(v_rows\)[\s\S]*?return v_rows/);
      continue;
    }
    if (route === "unidades/resumo/exportar/route.ts") {
      assert.match(source, /rpc\("export_store_network",\s*\{[\s\S]*?p_store: filters\.unit, p_format: format\.data/);
      assert.match(source, /if \(error\) return unavailable\(\)/);
      const migration = readFileSync(new URL("../supabase/migrations/202611260410_store_network_comparison_export.sql", import.meta.url), "utf8");
      assert.match(migration, /create function public\.export_store_network/);
      assert.match(migration, /insert into public\.audit_events\([\s\S]*?'data\.exported'[\s\S]*?'scope','unidades\/rede'[\s\S]*?'unit_id',p_store,'row_count',jsonb_array_length\(v_rows\)[\s\S]*?return jsonb_build_object/);
      continue;
    }
    assert.match(source, /auditDataExport\(|auditedCsv(?:Batch)?Response\(|handleModuleExport\(|rpc\("customer_data_export"/, route);
  }
});
