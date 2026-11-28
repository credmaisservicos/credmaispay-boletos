import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";
import { documentTerm } from "../src/lib/security/document-term.mjs";

const fixtureMetrics = {
  days: Array.from({ length: 14 }, (_, i) => ({ day: `2026-11-${14 + i}`, count: i === 13 ? 5201 : 0 })),
  kinds: [{ kind: "segunda_via", count: 5201 }, { kind: "renegociacao", count: 10 },
    { kind: "atualizar_dados", count: 0 }, { kind: "duvida", count: 0 }],
  responded_count: 5201, average_response_ms: 123000, rating_count: 5102, average_rating: 4.5,
};

function inbox(metrics = { data: fixtureMetrics }, { role = "admin", items = [], contacts = [] } = {}) {
  const calls = [], requests = [];
  const client = {
    rpc: async (...args) => {
      calls.push(args);
      if (args[0] === "operator_customer_request_inbox") {
        await new Promise(resolve => setImmediate(resolve));
        calls.push(["inbox loaded"]);
        return { data: { items, count: 10, selected: null, contacts }, error: null };
      }
      if (args[0] === "operator_customer_inbox_metrics") return metrics;
      if (args[0] === "customer_request_history_pages") return { data: {} };
      throw new Error(`Unexpected RPC ${args[0]}`);
    },
    from: table => {
      let late = false;
      const query = {
        select(columns, options) { if (table === "customer_requests") requests.push([columns, options]); return query; },
        eq: () => query,
        lt() { late = true; return query; },
        order: () => query,
        in: () => query,
        limit: async () => ({ data: [], error: null }),
        then: resolve => resolve({ data: [], count: late ? 12 : 77, error: null }),
      };
      return query;
    },
  };
  const hidden = () => null;
  const jsx = (type, props, key) => jsxRuntime.jsx(type ?? hidden, props, key);
  const jsxs = (type, props, key) => jsxRuntime.jsxs(type ?? hidden, props, key);
  const { default: Page } = loadTs("src/app/operador/atendimentos/page.tsx", {
    zod: { z }, "react/jsx-runtime": { ...jsxRuntime, jsx, jsxs },
    "next/link": { default: "a" }, "lucide-react": { ArrowUpRight: hidden, Headset: hidden },
    "@/components/search-form": { SearchForm: ({ children }) => jsx("form", { children }) },
    "@/components/ui": { ErrorNote: ({ children, retry }) => jsx("p", { role: "alert", "data-retry": retry, children }) },
    "@/components/list-pagination": { ListPagination: hidden, positivePage: () => 1 },
    "@/lib/operator/context": { requireOperator: async () => ({ client, membership: { operator_role: role } }) },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/ui/masks": loadTs("src/lib/ui/masks.ts"),
    "@/lib/ui/labels": { formatCpf: () => "000.000.001-91", formatDateTime: String, waitLabel: () => "hoje" },
    "@/lib/operator/service-rules.mjs": { contactLinks: () => ({ wa: "https://wa.me/5511900000000", tel: "tel:+5511900000000" }) },
    "@/lib/case-followup.mjs": { caseFocusedItems: rows => rows },
    "@/lib/security/document-ref.mjs": { documentTerm, searchTerm: ({ q, ref }) => ({ term: q ?? "", ref: ref ?? "" }), cpfHref: () => "/operador/cpf/r/referencia-de-credito" },
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [] }) },
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [], error: null }) },
  });
  return { calls, requests, render: async (params = {}) => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) })) };
}

test("the inbox renders complete monthly metrics and starts their RPC with the paged inbox", async () => {
  const { render, calls, requests } = inbox();
  const html = await render();
  assert.ok(calls.findIndex(([name]) => name === "operator_customer_inbox_metrics") > 0, "aggregate RPC was not started");
  assert.ok(calls.findIndex(([name]) => name === "operator_customer_inbox_metrics") < calls.findIndex(([name]) => name === "inbox loaded"));
  assert.deepEqual(calls.filter(([name]) => name === "operator_customer_inbox_metrics"), [["operator_customer_inbox_metrics"]]);
  assert.deepEqual(requests, [["id", { count: "exact", head: true }], ["id", { count: "exact", head: true }]]);
  assert.match(html, /ob-big">2 min/);
  assert.match(html, /ob-big">5201/);
  assert.match(html, /ob-big">4,5/);
  assert.match(html, /5102 avaliação/);
  assert.match(html, /title="5201 pedido\(s\)"/);
  assert.match(html, /Segunda via.*5201/);
  assert.doesNotMatch(html, /Não foi possível carregar os indicadores/);
});

test("failed or malformed inbox metrics keep the queue available and do not show false zeros", async () => {
  for (const response of [{ data: fixtureMetrics, error: { code: "42501" } }, { data: { ...fixtureMetrics, days: [] } }]) {
    const html = await inbox(response).render();
    assert.match(html, /data-retry="true">Não foi possível carregar os indicadores/);
    assert.match(html, /ob-big">77/);
    assert.match(html, /ob-big">12/);
    assert.match(html, /10 pedidos no filtro/);
    assert.doesNotMatch(html, /Pedidos por dia · 14 dias|Tipos mais pedidos · 30 dias|ob-big">5201/);
  }
});

test("the legacy inbox masks CPF for finance and keeps its contact and customer record", async () => {
  const item = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", cpf: "00000000191", customer_name: "Titular QA",
    store_id: null, sale_id: null, kind: "duvida", message: "Pedido de teste", status: "closed",
    created_at: "2026-11-28T12:00:00Z", responded_at: null };
  const customerId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const data = { items: [item], contacts: [{ id: customerId, phone: "11900000000" }] };
  const financeInbox = inbox(undefined, { ...data, items: [{ ...item, cpf: "***.***.***-91" }], role: "finance" });
  const finance = await financeInbox.render({ q: "000.000.001-91" });
  assert.equal(financeInbox.calls.find(([name]) => name === "operator_customer_request_inbox")[1].p_query, "");
  assert.match(finance, /Busque o atendimento por nome, loja ou protocolo/);
  assert.match(finance, /CPF \*\*\*\.\*\*\*\.\*\*\*-91/);
  assert.doesNotMatch(finance, /000[. ]?000[. ]?001-?91|referencia-de-credito/);
  assert.match(finance, new RegExp(`href="/operador/cpf/r/${customerId}"`));
  assert.match(finance, /href="tel:\+5511900000000"/);
  const analyst = await inbox(undefined, { ...data, role: "analyst" }).render();
  assert.match(analyst, /CPF 000\.000\.001-91/);
  assert.match(analyst, /href="\/operador\/cpf\/r\/referencia-de-credito"/);
});

test("preview uses the same rolling metrics without exposing request data", () => {
  const now = Date.now(), day = 86_400_000;
  const at = offset => new Date(now + offset).toISOString();
  const { previewRpc } = loadTs("src/lib/preview/rpc.ts", {
    "@/lib/preview/fixtures": { PREVIEW_TABLES: { customer_requests: [
      { id: "a", kind: "segunda_via", created_at: at(-60_000), responded_at: at(0), feedback: 5, message: "synthetic request" },
      { id: "b", kind: "renegociacao", created_at: at(-30 * day + 5000), responded_at: at(-31 * day), feedback: 3 },
      { id: "c", kind: "duvida", created_at: at(-30 * day - 5000), responded_at: at(0), feedback: 1 },
    ] } },
  });
  assert.equal(previewRpc("operator_customer_inbox_metrics", {}, "qa-store"), null);
  const { data } = previewRpc("operator_customer_inbox_metrics", {}, null);
  assert.equal(data.responded_count, 2);
  assert.equal(data.average_response_ms, 30000);
  assert.equal(data.rating_count, 2);
  assert.equal(data.average_rating, 4);
  assert.equal(data.days.length, 14);
  assert.equal(data.days.reduce((total, point) => total + point.count, 0), 1);
  assert.deepEqual(data.kinds, [{ kind: "segunda_via", count: 1 }, { kind: "renegociacao", count: 1 },
    { kind: "atualizar_dados", count: 0 }, { kind: "duvida", count: 0 }]);
  assert.doesNotMatch(JSON.stringify(data), /synthetic request/);
});
