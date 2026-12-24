import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

const read = (path) => readSource(new URL(`../${path}`, import.meta.url));

test("sale progress reports independent states instead of inventing a next step", () => {
  const sale = read("src/app/loja/solicitacoes/[id]/venda/page.tsx");
  const summary = read("src/app/loja/solicitacoes/[id]/resumo/page.tsx");
  const progressPath = new URL("../src/components/store/sale-progress.tsx", import.meta.url);
  assert.ok(existsSync(progressPath), "shared sale progress component exists");
  const progress = read("src/components/store/sale-progress.tsx");
  const css = read("src/app/loja/vendas.css");

  for (const page of [sale, summary]) {
    assert.match(page, /<SaleProgress steps=\{steps\}/);
    assert.doesNotMatch(page, /currentStep|aria-current=\{index/);
  }
  assert.match(progress, /aria-label="Andamento da venda"/);
  assert.match(progress, /Concluído/);
  assert.match(progress, /Pendente/);
  assert.match(progress, /Cancelado/);
  assert.match(progress, /Indisponível/);
  assert.match(sale, /contract\?\.status === "cancelled" \? "unavailable"/);
  assert.doesNotMatch(progress, /aria-current|<ol/);
  assert.doesNotMatch(sale, /Agora: \$\{steps\[currentStep\]/);
  assert.match(summary, /Resumo pronto para consultar/);
  assert.doesNotMatch(summary, /Resumo entregue ao cliente/);
  assert.match(summary, /Para entregar ao cliente/);
  assert.match(css, /\.lv-stepcards li\.is-pending/);
  assert.match(css.slice(css.indexOf("@media print")), /\.lv-stepcards \{ display: none; \}/);
});
