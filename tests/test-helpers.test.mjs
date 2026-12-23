import assert from "node:assert/strict";
import test from "node:test";
import { readSource, routeSource } from "./_source.mjs";
import { loadTs, loadTsTree } from "./_ts-module.mjs";

test("loadTsTree loads relative imports for real, loadTs keeps them empty", () => {
  const tree = loadTsTree("src/lib/ui/field-checks.ts");
  assert.equal(tree.customerFieldError("cpf", "111.111.111-11"), "CPF inválido: confira os dígitos.");
  assert.equal(tree.customerFieldError("phone", "11 91234-5678"), "");
  assert.throws(() => loadTs("src/lib/ui/field-checks.ts").customerFieldError("cpf", "11111111111"));
  const mocked = loadTsTree("src/lib/ui/field-checks.ts", { "../validation/cpf.ts": { validCpf: () => true } });
  assert.equal(mocked.customerFieldError("cpf", "111.111.111-11"), "");
});

test("source helpers ignore formatting and cover files split next to a page, but not sub-routes", () => {
  assert.doesNotMatch(readSource("tests/_source.mjs"), /\n|  /);
  const route = routeSource("src/app/operador/analise/page.tsx");
  assert.ok(route.includes("export default async function"));
  assert.ok(route.includes("OperatorDocumentViewer"));
  const store = routeSource("src/app/loja/solicitacoes/[id]/page.tsx");
  assert.ok(!store.includes(readSource("src/app/loja/solicitacoes/[id]/resumo/page.tsx")));
});
