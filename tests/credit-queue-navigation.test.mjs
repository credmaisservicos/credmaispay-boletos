import * as jsx from "react/jsx-runtime";
import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

const id = "55555555-2222-4555-8555-333333333333";
async function queue(result, status = "submitted", canRead = true) {
  const customer = { full_name: "Cliente QA", cpf: "52998224725" };
  const request = { id, customer_id: "c", store_id: "s", protocol: "QA", status, late: true, assigned_to: "other" };
  let filters;
  const page = loadTs("src/app/operador/fila/page.tsx", {
    "react/jsx-runtime": jsx,
    "next/link": { default: "a" },
    "@/components/op/icon": { Icon: () => null },
    "./queue-keyboard-controls": { QueueKeyboardControls: () => null },
    "@/lib/ui/labels": { waitLabel: () => "1h", formatCents: String, APPLICATION_STATUS_LABELS: {} },
    "@/lib/ui/money": loadTs("src/lib/ui/money.ts"),
    "@/lib/operator/context": { requireOperator: async () => ({
      user: { id: "me" }, membership: {}, client: { from: () => ({ select: () => ({ in: () => ({ count: 0 }) }) }) }
    }) },
    "@/lib/operator/load-queue": { loadOperatorQueue: async (_, f) => {
      filters = f;
      return { result, counts: {}, pageRows: result?.count ? [request] : [], customerOf: new Map([["c", customer]]),
        storeById: new Map(), viewerOf: new Map(), contextOf: new Map(), operatorName: new Map([["other", "Analista QA"]]), creditTeam: [] };
    } },
    "@/lib/ui/masks": { hideCpf: () => "***" },
    "@/lib/operator/permissions": { operatorCan: (_, permission) => canRead && permission === "credit" },
    "@/lib/operator/saved-queue-filter": { normalizeSavedQueueFilter: value => value },
  }).default;
  const tree = await page({ searchParams: Promise.resolve({
    filtro: "em-analise", ordem: "maior", pagina: "2", q: "João", min: "1500.50", abrir: id,
  }) });
  return { html: renderToStaticMarkup(tree).replaceAll("&amp;", "&"), filters, customer };
}

test("queue retains filters, drawer, pagination, responsible analyst and exact cents", async () => {
  const { html, filters } = await queue({ count: 60, page: 2, page_count: 3 });
  assert.equal(filters.minCents, 150050);
  assert.match(html, /name="filtro" value="em-analise"/);
  assert.match(html, /ordem=maior&pagina=2&abrir=55555555/);
  assert.match(html, /pagina=3"/);
  assert.match(html, /Fora da meta/);
  assert.match(html, /Analista QA/);
  assert.doesNotMatch(html, /Analisar esta ficha/);
});

test("masked drawer does not mutate the data and cannot launch a credit decision", async () => {
  const { html, customer } = await queue({ count: 1 }, "needs_information", false);
  assert.doesNotMatch(html, /52998224725|Analisar esta ficha/);
  assert.equal(customer.cpf, "52998224725");
  assert.match(html, /Loja precisa responder/);
});

test("no matches keeps filters and navigation; read failure has its own message", async () => {
  const { html } = await queue({ count: 0 });
  assert.match(html, /Nenhuma ficha para analisar/);
  assert.match(html, /Limpar filtros/);
  assert.match(html, /Filtrar nesta fila/);
  const failed = await queue(null);
  assert.match(failed.html, /Não foi possível carregar a fila/);
  assert.doesNotMatch(failed.html, /Nenhuma ficha para analisar/);
});
