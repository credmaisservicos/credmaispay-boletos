import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const person = "20000000-0000-4000-9000-000000000001";
const report = [{ user_id: person, display_name: "Operação QA", active: false, contacts: 8, promises: 5, recovered_installments: 2, recovered_cents: 8800 }];

function loadPage({ preview = false, reportData = report, alerts = { credit: 2, support: 0, collection: 1 }, administrator = true } = {}) {
  const calls = [];
  const { default: Page } = loadTs("src/app/operador/equipe/cobranca/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" }, zod: { z },
    "@/components/ui": { ErrorNote: ({ children }) => jsxRuntime.jsx("aside", { children }), FilterChips: () => null },
    "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/ui/labels": { formatCents: amount => `R$ ${amount / 100}`, formatDay: String, todayInBrazil: () => "2026-02-03" },
    "@/lib/operator/context": { requireOperatorPermission: async permission => {
      assert.equal(permission, "admin");
      if (!administrator) throw new Error("access denied");
      return { client: { rpc: async (name, args) => {
        calls.push([name, args]);
        return { data: name === "operator_collection_productivity" ? reportData : alerts };
      } } };
    } },
  });
  return { render: async period => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ periodo: period }) })), calls };
}

test("team productivity uses the selected Brasília dates and shows distinct queue deadlines", async () => {
  const { render, calls } = loadPage();
  const html = await render("7");
  assert.deepEqual(calls, [["operator_collection_productivity", { p_from: "2026-01-28", p_to: "2026-02-03" }], ["operator_queue_deadline_alerts", undefined]]);
  assert.match(html, /Análise de crédito.*2 com prazo vencido.*Suporte às lojas.*Em dia.*Retornos de cobrança.*1 com prazo vencido/);
  assert.match(html, /Operação QA.*Acesso desativado.*<td>8<\/td><td>5<\/td><td>2<\/td><td>R\$ 88<\/td>/);
  assert.match(html, /7 dias antes do pagamento da mesma parcela vencida/);
});

test("a failed queue read remains distinct from an empty financial report", async () => {
  const { render, calls } = loadPage({ alerts: null, reportData: [] });
  const html = await render("invalido");
  assert.deepEqual(calls[0][1], { p_from: "2026-01-05", p_to: "2026-02-03" });
  assert.match(html, /Não foi possível consultar os prazos/);
  assert.match(html, /Nenhum registro atribuído à equipe neste período/);
  assert.doesNotMatch(html, /Em dia/);
});

test("access control and preview never query operator performance data", async () => {
  const denied = loadPage({ administrator: false });
  await assert.rejects(denied.render("90"), /access denied/);
  assert.deepEqual(denied.calls, []);
  const demo = loadPage({ preview: true });
  assert.match(await demo.render("90"), /Entre na conta da operação/);
  assert.deepEqual(demo.calls, []);
});
