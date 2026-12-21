import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createElement as h } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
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

test("panel table scrolling stays in its wrapper and printing clears that wrapper's scroll limits", () => {
  const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.page-content\s+table(?:\s*\{|:not\()/);
  assert.match(css, /@media print\s*\{\s*\.table-scroll\s*\{[^}]*max-height:\s*none\s*!important;[^}]*overflow:\s*visible\s*!important;/);
  const { TableScroll } = loadTs("src/components/ui/data-table.tsx", { "react/jsx-runtime": jsxRuntime });
  const html = renderToStaticMarkup(h(TableScroll, { label: "Conferências", className: "cc-scroll" }, h("table")));
  assert.match(html, /^<div class="table-scroll [^"]* cc-scroll" role="region" aria-label="Conferências" tabindex="0"><table><\/table><\/div>$/);
});

test("each native table declares an enclosing scroll wrapper rather than relying on panel CSS", () => {
  const root = fileURLToPath(new URL("../src", import.meta.url));
  const missing = [];
  const overviewCss = readFileSync(new URL("../src/app/loja/chronicle-overview.css", import.meta.url), "utf8");
  assert.match(readFileSync(new URL("../src/styles/op-proto.css", import.meta.url), "utf8"), /.op-proto .table-wrap{overflow:auto/);
  assert.match(overviewCss, /\.overview-table-scroll\s*\{[^}]*overflow-x:\s*auto/);
  for (const file of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!file.isFile() || !file.name.endsWith(".tsx")) continue;
    const path = join(file.parentPath, file.name);
    const text = readFileSync(path, "utf8");
    if (!text.includes("<table")) continue;
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText() === "table") {
        let parent = node.parent;
        while (parent && !ts.isJsxElement(parent)) parent = parent.parent;
        const wrapper = parent?.openingElement;
        const attributes = wrapper?.attributes.getText() ?? "";
        const isSharedAdminTable = wrapper?.tagName.getText() === "AdminTable";
        const isAdminTableFrame = attributes.includes('className="a2-table-frame"');
        // Operator panel (prototype v2): .table-wrap is the table's own scroll container (overflow:auto in op-proto.css).
        const isPrototypeTableWrap = /className=(?:"|{`)table-wrap[s"`]/.test(attributes);
        const isOverviewScroll = path === join(root, "app/loja/page.tsx") && /className="overview-table-scroll" role="region" tabIndex=\{0\}/.test(attributes);
        if (wrapper?.tagName.getText() !== "TableScroll" && !attributes.includes("overflow-x-auto") && !isOverviewScroll && !isSharedAdminTable && !isAdminTableFrame && !isPrototypeTableWrap) {
          missing.push(`${path}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  assert.deepEqual(missing, []);
});

test("customer purchase cards preserve their native table and column headers on mobile", () => {
  const css = readFileSync(new URL("../src/styles/mono.css", import.meta.url), "utf8");
  const customer = readFileSync(new URL("../src/components/customer-file.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(css, /\.customer-sales-table\s*,[^{}]+\{[^}]*display:\s*block/);
  assert.match(css, /@media screen and \(max-width: 767px\) \{\s*\.customer-sales-table thead\s*\{[^}]*clip-path:/);
  assert.match(customer, /<TableScroll label="Compras e parcelas"><table[^>]*role="table"/);
  assert.match(customer, /<thead role="rowgroup"><tr role="row">\s+<th scope="col" role="columnheader">Compra/);
});
