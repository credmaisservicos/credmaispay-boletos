import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

test("financial empty states keep a plain paragraph and its established appearance", () => {
  const { EmptyState } = loadTs("src/components/ui/empty-state.tsx", { "react/jsx-runtime": jsxRuntime });
  const html = renderToStaticMarkup(jsxRuntime.jsx(EmptyState, { children: "Nenhum aviso nesta página." }));
  assert.equal(html, '<p class="ob-ghost">Nenhum aviso nesta página.</p>');
});

test("Asaas notices show neutral empty content only when the finance read succeeds", async () => {
  let response = { data: [], error: null, count: 0 };
  const { default: Page } = loadTs("src/app/operador/conciliacao/asaas/page.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "@/components/ui/empty-state": loadTs("src/components/ui/empty-state.tsx", { "react/jsx-runtime": jsxRuntime }),
    "@/components/ui": { ErrorNote: ({ children }) => jsxRuntime.jsx("p", { role: "alert", children }) },
    "@/components/list-pagination": { ListPagination: () => null },
    "@/lib/bank/asaas": { getBankConfig: () => null },
    "next/link": { default: "a" },
    "@/lib/operator/context": { requireOperatorPermission: async (permission) => {
      assert.equal(permission, "finance");
      const query = { select: () => query, is: () => query, order: () => query, range: async () => response };
      return { client: { from: () => query } };
    } },
  });
  const render = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  const empty = await render();
  assert.match(empty, /Nenhum aviso nesta página/);
  assert.doesNotMatch(empty, /role="alert"/);
  assert.doesNotMatch(empty, /role="alert"/);

  response = { data: null, error: { code: "XX000" }, count: null };
  const failed = await render();
  assert.match(failed, /role="alert">Não foi possível carregar os avisos/);
  assert.doesNotMatch(failed, /Nenhum aviso nesta página/);
});
