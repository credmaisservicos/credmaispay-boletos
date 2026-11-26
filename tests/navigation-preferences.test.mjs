import assert from "node:assert/strict";
import test from "node:test";
import { addRecent, allowedVisit, readNavigationPreferences } from "../src/lib/ui/navigation-preferences.mjs";

const screens = ["/loja", "/loja/clientes", "/loja/solicitacoes", "/loja/caixa", "/loja/mural", "/loja/notificacoes"];
const application = "/loja/solicitacoes/40000000-0000-4000-8000-000000000001";

test("recentes mantém cinco destinos únicos em ordem e reabrir um registro o promove", () => {
  const visited = [...screens, application, "/loja/caixa"].reduce((items, href) => addRecent(items, href), []);
  assert.deepEqual(visited, ["/loja/caixa", application, "/loja/notificacoes", "/loja/mural", "/loja/solicitacoes"]);
});

test("preferências descartam páginas sem acesso, parâmetros e caminhos externos", () => {
  const raw = JSON.stringify({ pinned: ["/loja/mural", "/loja/mural", "/operador/fila", application], recent: [application, "/loja/clientes/12345678900", "/loja/busca?q=cpf", "//example.invalid"] });
  assert.deepEqual(readNavigationPreferences(raw, screens, "store"), { pinned: ["/loja/mural"], recent: [application] });
  assert.deepEqual(readNavigationPreferences(raw, ["/loja"], "store"), { pinned: [], recent: [] });
  assert.deepEqual(readNavigationPreferences("malformed", screens, "store"), { pinned: [], recent: [] });
  assert.equal(allowedVisit(`${application}/venda`, screens, "store"), `${application}/venda`);
});
