import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import * as summary from "../src/lib/store/units-summary.mjs";
import { loadTs } from "./_ts-module.mjs";

const formatter = loadTs("src/lib/store/network-export.ts", { zod: { z } });
const csv = loadTs("src/lib/csv.ts");
const base = "https://example.invalid/unidades/resumo/exportar?de=2018-11-25&ate=2018-11-25";
const unit = "12345678-0000-4000-8000-000000000001";
const credit = "12345678-0000-4000-8000-000000000002";
const sampleRow = {
  store_id: unit, store_name: "=QA unidade", neighborhood: null, is_head_office: false,
  sale_count: 2, sale_cents: "9007199254740993", retail_count: 1, retail_cents: "20002",
  decided_count: 3, approved_count: 2, advance_count: 0, advance_cents: "0", late_sales: 1,
};

function makeRoute(response, { role = "store_admin", preview = false } = {}) {
  const calls = [];
  const { GET } = loadTs("src/app/unidades/resumo/exportar/route.ts", {
    zod: { z }, "@/lib/csv": csv, "@/lib/preview/client": { isPreviewMode: () => preview },
    "@/lib/store/network-export": formatter, "@/lib/store/units-summary.mjs": summary,
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role, active: true },
      client: { rpc: async (name, args) => { calls.push({ name, args }); return response; } } }) },
  });
  return { get: query => GET(new Request(`${base}${query}`)), calls };
}

test("CSV passes both dates and the unit to the audited RPC and preserves exact cents", async () => {
  const { get, calls } = makeRoute({ data: { rows: [sampleRow] } });
  const report = await get(`&formato=csv&unidade=${unit}`);
  assert.equal(report.status, 200);
  assert.match(report.headers.get("content-disposition"), /comparativo-rede-credmaispay\.csv/);
  assert.match(await report.text(), /'=QA unidade;.*;25\/11\/2018;25\/11\/2018;2;90071992547409,93;1;200,02;3;2;66,7%;0;0,00;1/);
  assert.deepEqual(calls, [{ name: "export_store_network", args: {
    p_from: "2018-11-25", p_to: "2018-11-25", p_store: unit, p_format: "csv",
  } }]);
});

test("OFX separates network and single-unit accounts, escapes memo markup and uses reported UTC limits", async () => {
  const scope = { account_id: unit, network: true, starts_at: "20181125020000", ends_at: "20181126015959" };
  const rows = [{ id: credit, store_id: unit, store_name: "Filial <&>", source: "entry",
    completed_at: "2018-11-25T02:01:00+00:00", amount_cents: "12501" }];
  const { get, calls } = makeRoute({ data: { ...scope, rows } });
  const report = await get("&formato=ofx");
  assert.equal(report.status, 200);
  assert.equal(report.headers.get("cache-control"), "no-store");
  assert.match(report.headers.get("content-disposition"), /creditos-rede-credmaispay\.ofx/);
  const body = await report.text();
  assert.match(body, /<ACCTID>R[a-f0-9]{21}<ACCTTYPE>/);
  assert.match(body, /<DTSTART>20181125020000<DTEND>20181126015959/);
  assert.match(body, new RegExp(`<DTPOSTED>20181125020100<TRNAMT>125.01<FITID>${credit}<MEMO>Entrada - Filial    </STMTTRN>`));
  assert.match(body, /<LEDGERBAL><BALAMT>125.01<DTASOF>20181126015959/);
  assert.doesNotMatch(body, /Filial <&>/);
  assert.match(formatter.networkCreditsOfx({ ...scope, network: false }, rows, "2018-11-25T12:00:00Z"), /<ACCTID>U[a-f0-9]{21}<ACCTTYPE>/);
  assert.equal(calls[0].args.p_store, null);
});

test("invalid filters, another role and preview trigger no database export", async () => {
  const route = makeRoute({});
  assert.equal((await route.get("&formato=csv&unidade=all")).status, 400);
  assert.equal((await route.get(`&formato=csv&unidade=${unit}&unidade=${unit}`)).status, 400);
  assert.equal((await route.get("&formato=csv&ate=2018-12-01")).status, 400);
  assert.equal((await route.get("&formato=pdf")).status, 400);
  assert.equal(route.calls.length, 0);
  for (const options of [{ role: "operator" }, { preview: true }]) {
    const unavailable = makeRoute({}, options);
    assert.equal((await unavailable.get("&formato=csv")).status, 403);
    assert.equal(unavailable.calls.length, 0);
  }
});

test("access denial, too many credits, failed audit and malformed data never produce a partial download", async () => {
  for (const [result, status] of [
    [{ error: { code: "42501" } }, 403], [{ error: { code: "54000" } }, 413],
    [{ data: { rows: [sampleRow] }, error: { code: "23514" } }, 503],
    [{ data: { rows: [{ ...sampleRow, approved_count: 4 }] } }, 503],
    [{ data: null }, 503],
  ]) {
    const response = await makeRoute(result).get(`&formato=csv&unidade=${unit}`);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("content-disposition"), null);
    assert.doesNotMatch(await response.text(), /QA unidade/);
  }
});

test("the comparison shows all four requested metrics, uses matching filters and supports keyboard scrolling", () => {
  const source = readFileSync(new URL("../src/app/unidades/network-overview.tsx", import.meta.url), "utf8");
  assert.match(source, /client\.rpc\("store_network_overview", args\), client\.rpc\("store_network_comparison", args\)/);
  assert.match(source, /<TableScroll [^>]*label="Comparativo por unidade">[\s\S]*?<table/);
  for (const text of ["Vendas no crediário", "Aprovação", "Antecipações creditadas", "Atraso informativo"]) {
    assert.ok(source.includes(`<th scope="col">${text}</th>`));
  }
  assert.match(source, /!preview && !filters\.invalid[\s\S]*?exportLink\("csv"\)[\s\S]*?exportLink\("ofx"\)/);
});
