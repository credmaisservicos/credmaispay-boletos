import { test } from "node:test";
import assert from "node:assert/strict";
import { activePanelItem } from "../src/components/orbyn/navigation.mjs";

test("Orbyn navigation selects the deepest authorized route without leaking between panels", () => {
  const items = [{ href: "/loja" }, { href: "/loja/clientes", children: [{ href: "/loja/clientes/arquivo" }] }, { href: "/loja/clientes/importar" }];
  assert.equal(activePanelItem(items, "/loja"), items[0]);
  assert.equal(activePanelItem(items, "/loja/clientes/123"), items[1]);
  assert.equal(activePanelItem(items, "/loja/clientes/importar"), items[2]);
  assert.equal(activePanelItem(items, "/loja/clientes-outro"), undefined);
  assert.equal(activePanelItem(items, "/operador/clientes"), undefined);
  assert.equal(activePanelItem([], "/loja"), undefined);
});

test("operator aliases preserve the active section and deeper sections win", () => {
  const items = [{ href: "/operador/lojas", also: ["/operador/vendas"] }, { href: "/operador/lojas/cadastros" }];
  assert.equal(activePanelItem(items, "/operador/vendas/123"), items[0]);
  assert.equal(activePanelItem(items, "/operador/lojas/cadastros"), items[1]);
});
