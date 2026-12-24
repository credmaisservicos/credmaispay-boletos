import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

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

test("stores CSV exports more than five thousand rows and keeps one audit record", async () => {
  const csv = loadTs("src/lib/csv.ts");
  const audit = [];
  const ranges = [];
  const query = {
    select: () => query, order: () => query,
    not(column, operation, pattern) {
      assert.deepEqual([column, operation, pattern], ["slug", "like", "loja-teste-qa-%"]);
      return query;
    },
    async range(from, to) {
      ranges.push([from, to]);
      return { error: null, data: Array.from({ length: Math.min(to - from + 1, 5205 - from) }, (_, index) => ({
        name: "Loja " + (from + index + 1), created_at: "2026-10-01T12:00:00Z", active: true,
      })) };
    },
  };
  const client = { from: () => query, rpc: async (name, args) => { assert.equal(name, "record_data_export"); audit.push(args); return { data: true }; } };
  const { GET } = loadTs("src/app/operador/exportar-lojas/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role: "operator", operator_role: "admin", active: true }, client }) },
    "@/lib/operator/permissions": { operatorCan: (role, ability) => role === "admin" && ability === "admin" },
    "@/lib/csv-batches": loadTs("src/lib/csv-batches.ts", { "@/lib/csv": csv }),
  });
  const response = await GET(new Request("https://test.invalid/operador/exportar-lojas"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-length"), null);
  const content = (await response.text()).split("\r\n");
  assert.equal(content.length, 5206);
  assert.match(content.at(-1), /^Loja 5205;.*;sim;2026-10-01$/);
  assert.equal(ranges.length, 6);
  assert.equal(audit.length, 1);
  assert.equal(audit[0].p_scope, "operador/lojas");
  assert.equal(audit[0].p_row_count, 5205);
});

test("report builder streams the chosen columns, audits the full result and masks CPF", async () => {
  const csv = loadTs("src/lib/csv.ts");
  const audits = [];
  const pages = [];
  const query = {
    select: () => query, order: () => query, gte: () => query, lt: () => query,
    async range(from, to) {
      pages.push([from, to]);
      return { error: null, data: Array.from({ length: Math.min(to - from + 1, 5205 - from) }, (_, index) => ({
        stores: { name: "Loja " + (from + index + 1) }, applications: { customers: { cpf: "12345678909" } },
      })) };
    },
  };
  const client = { from: () => query, rpc: async (name, args) => { assert.equal(name, "record_data_export"); audits.push(args); return { data: true }; } };
  const { GET } = loadTs("src/app/operador/relatorios/montar/csv/route.ts", {
    "next/navigation": { unstable_rethrow: () => undefined },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role: "operator", operator_role: "credit", active: true }, client }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/operator/report-builder": loadTs("src/lib/operator/report-builder.ts", { "@/lib/csv": csv }),
    "@/lib/csv-batches": loadTs("src/lib/csv-batches.ts", { "@/lib/csv": csv }),
  });
  const response = await GET(new Request("https://test.invalid/operador/relatorios/montar/csv?base=vendas&c=loja&c=cpf"));
  assert.equal(response.status, 200);
  const lines = (await response.text()).split("\r\n");
  assert.equal(lines[0], "Loja;CPF");
  assert.equal(lines.length, 5206);
  assert.equal(lines.at(-1), "Loja 5205;***.***.***-09");
  assert.equal(pages.length, 6);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].p_row_count, 5205);
});

test("prefilled billing templates keep both column sets and require a registered download", async () => {
  const csv = loadTs("src/lib/csv.ts");
  const audits = [];
  let confirmed = true;
  const clauses = [];
  const query = {
    select: () => query, order: () => query, not: () => query,
    is(...args) { clauses.push(args); return query; },
    range: async () => ({ data: [{ id: "parcela-qa", sale_id: "sale", store_id: "store", installment_number: 2,
      due_on: "2026-11-23", amount_cents: 1234 }] }),
  };
  const client = { from: () => query, rpc: async (name, args) => { assert.equal(name, "record_data_export"); audits.push(args); return { data: confirmed }; } };
  const { GET } = loadTs("src/app/operador/cobrancas/lote/modelo/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role: "operator", operator_role: "analyst", active: true }, client }) },
    "@/lib/csv": csv, "@/lib/csv-batches": loadTs("src/lib/csv-batches.ts", { "@/lib/csv": csv }),
    "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map([["sale", { protocol: "PROTOCOLO QA", customerName: "=1+1" }]]) }) },
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [{ id: "store", name: "Loja QA" }] }) },
  });
  const base = "https://test.invalid/operador/cobrancas/lote/modelo";
  const slip = await GET(new Request(base + "?tipo=boletos"));
  assert.equal(slip.status, 200);
  assert.match(await slip.text(), /id_parcela;protocolo;parcela;cliente;loja;vencimento;valor;link_boleto;linha_digitavel/);
  assert.ok(clauses.some(([column, value]) => column === "boleto_url" && value === null));
  clauses.length = 0;
  const writeOff = await GET(new Request(base + "?tipo=baixas"));
  assert.equal(writeOff.status, 200);
  assert.match(await writeOff.text(), /data_pagamento;valor_recebido\r\nparcela-qa;PROTOCOLO QA;2;'=1\+1;Loja QA;23\/11\/2026;12,34;;/);
  assert.deepEqual(clauses, [["agreement_id", null]]);
  assert.deepEqual(audits.map(event => [event.p_scope,event.p_row_count]), [["operador/cobrancas/lote/modelo",1],["operador/cobrancas/lote/modelo",1]]);
  confirmed = false;
  const rejected = await GET(new Request(base));
  assert.equal(rejected.status, 503);
  assert.equal(rejected.headers.get("content-disposition"), null);
});

test("every panel export route registers the download or calls the audited LGPD function", () => {
  const app = new URL("../src/app/", import.meta.url);
  const files = readdirSync(app, { recursive: true }).map(name =>name.replaceAll("\\", "/"));
  for (const route of files.filter(name => /\/(exportar|exportar-modulos)\/route\.ts$/.test(name))) {
    const source = readSource(new URL(route, app));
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
