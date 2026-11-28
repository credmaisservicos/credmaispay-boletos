import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const unit = "b2000000-0000-4000-8000-000000000001";
const otherUnit = "b2000000-0000-4000-8000-000000000002";
const productId = (number) => `c3000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const product = (number, store_id = unit) => ({ id: productId(number), store_id, name: `Pneu ${number}`, kind: "product",
  niche: "pneus", category: "Passeio", unit: "un", brand: "Marca QA", sku: `QA-${number}`, barcode: "00110989",
  price_cents: 150001, entry_cents: 1, installment_count: 3, payment_frequency: "monthly", active: true });

function route({ products = [], storeId = unit, preview = false, needsChoice = false, blocked = false, billingError = false,
  pageError = false, auditOk = true, membership = { role: "store_staff", staff_profile: "vendedor", active: true } } = {}) {
  const reads = [], audits = [];
  let contextReads = 0;
  const client = {
    async rpc(name, args) {
      if (name === "store_billing_block") {
        reads.push(name);
        assert.deepEqual(args, { p_store_id: storeId });
        return { data: blocked, error: billingError ? { code: "XX000" } : null };
      }
      assert.equal(name, "record_data_export");
      audits.push(args);
      return { data: auditOk, error: null };
    },
    from(table) {
      assert.equal(table, "store_products");
      let unitFilter, cursor;
      const query = {
        select(columns) {
          assert.doesNotMatch(columns, /cost_cents|stock_qty|network_source_product_id|created_by|photo_paths|\*/);
          return query;
        },
        eq(key, value) { assert.equal(key, "store_id"); unitFilter = value; return query; },
        order(key) { assert.equal(key, "id"); return query; },
        gt(key, value) { assert.equal(key, "id"); cursor = value; return query; },
        async limit(size) {
          assert.equal(unitFilter, storeId);
          assert.ok(size <= 1000);
          reads.push({ unit: unitFilter, cursor, size });
          if (pageError && cursor) return { data: null, error: { code: "XX000" } };
          return { data: products.filter(row => row.store_id === unitFilter && (!cursor || row.id > cursor)).slice(0, size), error: null };
        },
      };
      return query;
    },
  };
  const csv = loadTs("src/lib/csv.ts");
  const { GET } = loadTs("src/app/loja/produtos/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => { contextReads++; return { client, unit: { needsChoice }, membership: membership && { ...membership, store_id: storeId } }; } },
    "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/store/permissions": loadTs("src/lib/store/permissions.ts"),
    "@/lib/csv": csv,
    "@/lib/csv-batches": loadTs("src/lib/csv-batches.ts", { "@/lib/csv": csv }),
  });
  return { reads, audits, contextReads: () => contextReads,
    run: (query = "") => GET(new Request(`https://example.invalid/loja/produtos/exportar${query}`)) };
}

test("catalog export rejects unauthorized, preview and blocked requests before reading products", async () => {
  for (const options of [{ membership: null }, { membership: { role: "operator", active: true } },
    { membership: { role: "store_staff", staff_permissions: { produtos_ler: false }, active: true } },
    { membership: { role: "store_admin", active: false } }, { needsChoice: true }, { storeId: null }, { preview: true }]) {
    const subject = route(options);
    const response = await subject.run();
    assert.equal(response.status, 403);
    assert.deepEqual(subject.reads, []);
    assert.deepEqual(subject.audits, []);
    assert.equal(subject.contextReads(), options.preview ? 0 : 1);
  }
  for (const options of [{ blocked: true }, { billingError: true }, { blocked: null }]) {
    const subject = route(options);
    const response = await subject.run();
    assert.equal(response.status, options.blocked === true ? 403 : 503);
    assert.deepEqual(subject.reads, ["store_billing_block"]);
    assert.deepEqual(subject.audits, []);
  }
});

test("catalog CSV reads every page in the authorized unit, preserves cents and neutralizes cells", async () => {
  const products = Array.from({ length: 1001 }, (_, index) => product(index + 1));
  products[0].name = "=1+1";
  products[0].active = false;
  products.push({ ...product(1002, otherUnit), name: "Produto da outra unidade" });
  const subject = route({ products });
  const response = await subject.run(`?loja=${otherUnit}&filtro=produtos`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.match(response.headers.get("Content-Disposition"), /attachment; filename="produtos.csv"/);
  const lines = (await response.text()).split("\r\n");
  assert.equal(lines.length, 1002);
  assert.match(lines[1], /^'=1\+1;.*;00110989;1500,01;0,01;3;monthly;Não$/);
  assert.match(lines.at(-1), /^Pneu 1001;/);
  assert.ok(!lines.some(line => line.includes("Produto da outra unidade")));
  assert.deepEqual(subject.reads, ["store_billing_block", { unit, cursor: undefined, size: 1000 },
    { unit, cursor: productId(1000), size: 1000 }, { unit, cursor: productId(1001), size: 1000 }]);
  assert.equal(subject.audits.length, 1);
  assert.equal(subject.audits[0].p_row_count, 1001);
  assert.equal(subject.audits[0].p_scope, "loja/produtos");
  assert.equal(subject.audits[0].p_full_document, false);
});

test("catalog fails closed on later data errors, over-limit rows and unsuccessful audit", async () => {
  const products = Array.from({ length: 20_001 }, (_, index) => product(index + 1));
  for (const [options, status, audited] of [
    [{ products: products.slice(0, 1001), pageError: true }, 503, 0],
    [{ products }, 422, 0],
    [{ products: [products[0]], auditOk: false }, 503, 1],
  ]) {
    const subject = route(options);
    const response = await subject.run();
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Content-Disposition"), null);
    assert.equal(subject.audits.length, audited);
    assert.doesNotMatch(await response.text(), /Pneu 1/);
  }
  const exactLimit = route({ products: products.slice(0, 20_000) });
  const response = await exactLimit.run();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-length"), null);
  assert.match(await response.text(), /Pneu 20000;/);
  assert.equal(exactLimit.audits[0].p_row_count, 20_000);
});
