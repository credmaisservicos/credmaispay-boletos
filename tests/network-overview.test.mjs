import assert from "node:assert/strict";
import test from "node:test";
import * as summary from "../src/lib/store/units-summary.mjs";

const UNIT = "11111111-1111-4111-8111-111111111111";
const now = new Date("2026-11-25T15:00:00Z");

test("a lista mantém unidade, período, categoria e situação ao paginar", () => {
  const filters = summary.readNetworkFilters("solicitacoes", {
    unidade: UNIT.toUpperCase(), de: "2026-10-01", ate: "2026-10-31",
    categoria: "propostas", situacao: "awaiting_signature", pagina: "2",
  }, now);
  assert.equal(summary.networkHref("solicitacoes", filters, { page: 3 }),
    `/unidades/solicitacoes?unidade=${UNIT}&de=2026-10-01&ate=2026-10-31&categoria=propostas&situacao=awaiting_signature&pagina=3`);
});

test("página malformada e situação de outra categoria não são encaminhadas ao banco", () => {
  const filters = summary.readNetworkFilters("financeiro", {
    categoria: "mensalidades", situacao: "processing", pagina: "4x",
  }, now);
  assert.deepEqual([filters.category, filters.status, filters.page], ["mensalidades", null, 1]);
  assert.ok(filters.invalidStatus);
});

test("valores de uma rede preservam o centavo acima do limite seguro de Number", () => {
  assert.equal(summary.networkCents("9007199254740993").replace(/\s/g, " "), "R$ 90.071.992.547.409,93");
  assert.equal(summary.networkCents("0").replace(/\s/g, " "), "R$ 0,00");
});

test("gráfico ordena valores exatos, limita as barras e mantém a tabela como fonte do recorte", () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({ store_id: String(index),
    sale_cents: (9007199254740993n + BigInt(index)).toString(), retail_cents: "1" }));
  const bars = summary.networkSalesRanking(rows);
  assert.equal(rows.length, 12);
  assert.equal(bars.length, 10);
  assert.deepEqual(bars.map((bar) => bar.store_id), ["11", "10", "9", "8", "7", "6", "5", "4", "3", "2"]);
  assert.equal(bars[0].value, 10_000);
  assert.equal(bars[0].display, summary.networkCents(9007199254741005n));
  assert.deepEqual(summary.networkSalesRanking([{ store_id: UNIT, sale_cents: "0", retail_cents: "0" }]), []);
});
