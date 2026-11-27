import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

test("scrolling belongs to a named keyboard region around a native table", () => {
  const { DataTable } = loadTs("src/components/ui/data-table.tsx", { "react/jsx-runtime": jsxRuntime });
  const html = renderToStaticMarkup(h(DataTable, { caption: "Parcelas", className: "installment-table", scrollClassName: "store-financial-table" },
    h("thead", null, h("tr", null, h("th", { scope: "col" }, "Valor"))),
    h("tbody", null, h("tr", null, h("td", null, "R$ 10,00"))),
  ));
  assert.match(html, /^<div class="[^"]*overflow-x-auto[^"]*store-financial-table" role="region" aria-label="Parcelas" tabindex="0"><table class="installment-table">/);
  assert.match(html, /<caption class="screen-reader-only">Parcelas<\/caption><thead><tr><th scope="col">Valor<\/th>/);
  assert.match(html, /<td>R\$ 10,00<\/td><\/tr><\/tbody><\/table><\/div>$/);
});

test("store installment and catalog tables use the shared scroll region and keep mobile installment cards", () => {
  const read = (path) => readFileSync(new URL(`../src/app/loja/${path}`, import.meta.url), "utf8");
  const sale = read("solicitacoes/[id]/page.tsx");
  assert.match(sale, /<ul className="store-financial-cards store-installment-cards"/);
  assert.match(sale, /<DataTable caption="Parcelas da venda".+scrollClassName="store-financial-table mt-3"/);
  assert.match(read("solicitacoes/[id]/resumo/page.tsx"), /<DataTable caption="Parcelas no resumo da compra"/);
  assert.match(read("produtos/precos/price-adjustment-form.tsx"), /<DataTable caption="Comparação de preços"/);
  assert.match(read("produtos/estoque/page.tsx"), /<DataTable caption="Movimentações do estoque" className="data-table sk-history/);
  assert.doesNotMatch(read("produtos/estoque/page.tsx"), /store-cards sk-history/);
});
