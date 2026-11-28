import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function fixture({ change = false, duplicate = false } = {}) {
  const records = Array.from({ length: 5201 }, (_, n) => ({ id: `venda-${n}`, paid_at: "2026-11-27T16:00:00Z", payment_method: "pix", total_cents: 1030 }));
  const scopes = [], cutoffs = [], pages = [], audits = [];
  const client = { from(table) {
    assert.equal(table, "store_retail_sales");
    const query = {
      select() { return this; },
      eq(field, value) { scopes.push([field, value]); return this; },
      lte(field, value) { cutoffs.push([field, value]); return this; },
      order() { return this; },
      async range(from, to) {
        pages.push([from, to]);
        const data = records.slice(from, Math.min(to + 1, from + 1000));
        if (duplicate && from === 1000) data[0] = records[0];
        return { data, count: records.length + Number(change && from > 0), error: null };
      },
    };
    return query;
  } };
  const { GET } = loadTs("src/app/loja/vendas-pagas/exportar/route.ts", {
    "@/lib/store/context": { requireStoreCan: async () => ({ client, storeId: "unidade-qa", membership: { role: "store_admin" } }) },
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/csv": { csvDateTime: String, csvMoney: String },
    "@/lib/csv-batches": { auditedCsvBatchResponse: async (_, _request, _scope, _filename, _header, batches) => {
      const rows = [];
      for await (const batch of batches) rows.push(...batch);
      audits.push(rows.length);
      return Response.json(rows);
    } },
    "@/lib/store/daily-cash": { RETAIL_METHOD_LABELS: { pix: "Pix" }, shiftDay: () => "2026-11-28" },
    "@/lib/store/retail-sales.mjs": { normalizeRetailSalesFilters: () => ({ method: "pix" }) },
  });
  return { run: () => GET(new Request("https://loja.example.test/loja/vendas-pagas/exportar")), scopes, cutoffs, pages, audits };
}

test("retail export reads beyond the API and former 5,000-row ceilings and audits the full count", async () => {
  const { run, scopes, cutoffs, pages, audits } = fixture();
  const startedAt = Date.now();
  const response = await run();
  assert.equal(response.status, 200);
  const rows = await response.json();
  assert.equal(rows.length, 5201);
  assert.equal(rows[0][0], "venda-0");
  assert.equal(rows.at(-1)[0], "venda-5200");
  assert.deepEqual(audits, [5201]);
  assert.deepEqual(pages, Array.from({ length: 6 }, (_, n) => [n * 1000, n * 1000 + 999]));
  assert.deepEqual(scopes.slice(0, 2), [["store_id", "unidade-qa"], ["payment_method", "pix"]]);
  assert.equal(cutoffs.length, 1);
  assert.equal(cutoffs[0][0], "created_at");
  const cutoff = Date.parse(cutoffs[0][1]);
  assert.ok(cutoff >= startedAt && cutoff <= Date.now());
});

test("retail export refuses changing counts or duplicate rows before auditing a download", async () => {
  for (const flags of [{ change: true }, { duplicate: true }]) {
    const { run, audits } = fixture(flags);
    const response = await run();
    assert.equal(response.status, 409);
    assert.deepEqual(audits, []);
  }
});
