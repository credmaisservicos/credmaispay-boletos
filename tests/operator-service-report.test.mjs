import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

function mockReport(response) {
  const calls = [], ranks = new Map();
  let exportRows;
  const { default: Page } = loadTs("src/app/operador/relatorios/atendimentos/page.tsx", {
    zod: { z }, "react/jsx-runtime": jsxRuntime,
    "next/link": { default: props => createElement("a", props) },
    "@/components/charts": {
      RankBars: ({ title, rows }) => { ranks.set(title, rows); return null; },
      SegmentBar: ({ title, caption }) => createElement("p", null, `${title}: ${caption}`),
    },
    "@/components/operator/csv-button": { CsvButton: ({ rows, label }) => { exportRows = rows; return createElement("button", null, label); } },
    "@/components/ui": { ErrorNote: ({ children, retry }) => createElement("p", { role: "alert", "data-retry": retry }, children) },
    "@/lib/operator/context": { requireOperator: async () => ({ client: { rpc: async (...args) => (calls.push(args), response) } }) },
    "@/lib/support-form-state": loadTs("src/lib/support-form-state.ts"),
  });
  return { calls, ranks, render: async () => renderToStaticMarkup(await Page()), csv: () => exportRows };
}

const metrics = { total: 5203, open: 5200, answered: 1, closed: 1, response_count: 2, average_ms: 120000 };
const report = {
  requests: metrics,
  tickets: { ...metrics, total: 5214, open: 5211, answered: 2, average_ms: 1200000 },
  agents: Array.from({ length: 9 }, (_, i) => ({ label: `Operador …00000${i + 1}`, requests: 10 - i, request_average_ms: 3600000, tickets: 8, ticket_average_ms: 7200000 })),
  categories: [{ key: "documentos", total: 5201 }],
  stores: [{ label: "Loja QA · São Paulo", total: 5203 }],
};

test("the service report displays the complete totals and ranking from one authorized aggregate read", async () => {
  const { calls, ranks, render, csv } = mockReport({ data: report });
  const html = await render();
  assert.deepEqual(calls, [["operator_service_report"]]);
  assert.match(html, /Pedidos do app do cliente: 5203 no período · média 2 min/);
  assert.match(html, /Suporte das lojas: 5214 no período · média 20 min/);
  assert.match(html, /<dt>Ainda em aberto<\/dt><dd>10411<\/dd>/);
  assert.match(html, /<dt>Respostas no período<\/dt><dd>4<\/dd>/);
  assert.doesNotMatch(html, /Até 5.000|@example/);
  assert.deepEqual(ranks.get("Quem mais respondeu").map(row => row.value), [18, 17, 16, 15, 14, 13, 12, 11]);
  assert.deepEqual(ranks.get("Chamados por categoria")[0], { key: "documentos", label: "Documentos", value: 5201, display: "5201" });
  assert.equal(ranks.get("Chamados por loja e filial")[0].label, "Loja QA · São Paulo");
  assert.equal(csv().length, 10);
  assert.deepEqual(csv()[9], ["Operador …000009", "2", "1 h", "8", "2 h"]);
});

test("an unavailable or invalid aggregate offers a retry without presenting zero or enabling export", async () => {
  for (const response of [{ data: report, error: { code: "42501" } }, { data: {} }]) {
    const { render, csv } = mockReport(response);
    const html = await render();
    assert.match(html, /role="alert" data-retry="true">Não foi possível carregar os atendimentos/);
    assert.doesNotMatch(html, /no período|Exportar por operador|Por situação/);
    assert.equal(csv(), undefined);
  }
});

test("the preview uses the same aggregate shape and only attributes the first operator response", () => {
  const now = Date.now();
  const iso = (offset) => new Date(now + offset).toISOString();
  const { previewRpc } = loadTs("src/lib/preview/rpc.ts", {
    "@/lib/preview/fixtures": { PREVIEW_OPERATOR_ID: "admin", PREVIEW_TABLES: {
      customer_requests: [{ status: "answered", created_at: iso(-120000), responded_at: iso(-60000), responded_by: "admin" }],
      support_tickets: [{ id: "ticket-a", store_id: "qa", category: "vendas", status: "answered", created_at: iso(-120000) },
        { id: "ticket-b", store_id: "qa", category: "sistema", status: "open", opened_by_operator: true, created_at: iso(-120000) }],
      support_messages: [{ id: "b", ticket_id: "ticket-a", from_operator: true, author_id: "later", created_at: iso(-60000) },
        { id: "a", ticket_id: "ticket-a", from_operator: true, author_id: "admin", created_at: iso(-60000) },
        { id: "c", ticket_id: "ticket-a", from_operator: false, author_id: "store", created_at: iso(-120000) }],
      stores: [{ id: "qa", name: "Loja QA", city: "São Paulo" }],
    } },
  });
  assert.equal(previewRpc("operator_service_report", {}, "qa"), null);
  const { data } = previewRpc("operator_service_report", {}, null);
  assert.deepEqual(data.requests, { total: 1, open: 0, answered: 1, closed: 0, response_count: 1, average_ms: 60000 });
  assert.deepEqual(data.tickets, { total: 2, open: 1, answered: 1, closed: 0, response_count: 1, average_ms: 60000 });
  assert.deepEqual(data.agents, [{ label: "administrador@exemplo.com.br", requests: 1, request_average_ms: 60000, tickets: 1, ticket_average_ms: 60000 }]);
  assert.deepEqual(data.categories, [{ key: "vendas", total: 1 }]);
  assert.deepEqual(data.stores, [{ label: "Loja QA · São Paulo", total: 1 }]);
});
