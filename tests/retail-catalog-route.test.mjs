import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const productId = "11111111-1111-4111-8111-111111111111";

function fixture({ allowed = ["produtos_ler", "caixa_lancar"], result = { data: { matches: [], hasMore: false }, error: null } } = {}) {
  const calls = [];
  const client = { async rpc(name, args) { calls.push([name, args]); return result; } };
  const { GET } = loadTs("src/app/loja/vendas-pagas/catalogo/route.ts", {
    zod: { z },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/store/context": { requireStore: async () => ({ client, membership: {} }) },
    "@/lib/store/permissions": { storeCan: (_, capability) => allowed.includes(capability) },
    "@/lib/store/retail-catalog": { RETAIL_CATALOG_QUERY_LIMIT: 120 },
  });
  return { calls, get: query => GET(new Request(`https://loja.example.test/loja/vendas-pagas/catalogo?${query}`)) };
}

test("paid sales catalog authorizes checkout capability and forwards only bounded filters", async () => {
  const { calls, get } = fixture();
  const response = await get("q=%20sku-120%20&pagina=2&unidade=ignored");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual(await response.json(), { matches: [], hasMore: false });
  assert.deepEqual(calls, [["store_retail_catalog", { p_query: "sku-120", p_page: 2, p_product_id: null }]]);
});

test("paid sales catalog rejects history-only members and malformed selectors before querying", async () => {
  for (const allowed of [["produtos_ler", "propostas_ler"], ["vendas_concluir"]]) {
    const { calls, get } = fixture({ allowed });
    assert.equal((await get("")).status, 403);
    assert.deepEqual(calls, []);
  }
  const { calls, get } = fixture();
  for (const query of ["pagina=0", "pagina=100001", "pagina=1.5", "produto=broken", `q=${"x".repeat(121)}`]) {
    assert.equal((await get(query)).status, 400);
  }
  assert.deepEqual(calls, []);
});

test("paid sales catalog distinguishes denied, unavailable and missing product from empty search", async () => {
  for (const [result, status] of [
    [{ data: null, error: { code: "42501" } }, 403],
    [{ data: null, error: { code: "XX000" } }, 503],
    [{ data: null, error: null }, 404],
  ]) {
    const { calls, get } = fixture({ result });
    const response = await get(`produto=${productId}`);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.deepEqual(calls, [["store_retail_catalog", { p_query: "", p_page: 1, p_product_id: productId }]]);
  }
});
