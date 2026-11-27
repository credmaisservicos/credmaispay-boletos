import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const { loadProductUsage } = loadTs("src/lib/operator/product-usage.ts", { "server-only": {}, zod });
const period = { from: "2026-11-01", to: "2026-11-27" };
const active = "00000000-0000-4000-8000-000000000001";
const usage = { counts: { "analysis.decided": 3, "application.abandoned": 2, "customer.pix_generated": 4, "customer.pix_paid": 3 }, timings: { "analysis.decided": { samples: 2, p50: 10, p90: 38 } },
  contract_counts: { offered: 4, accepted: 3 }, adoption: { rollout: "pilot", enabled_units: 1, events_units: 1 }, inactive_units: 2 };

test("requests only aggregate product usage scoped to dates and the selected unit", async () => {
  const requests = [];
  const client = { rpc: async (name, args) => { requests.push([name, args]); return { data: usage }; } };
  assert.deepEqual(await loadProductUsage(client, period, active), usage);
  assert.deepEqual(requests, [["operator_product_usage", { p_from: period.from, p_to: period.to, p_store_id: active }]]);
});

test("unavailable or inconsistent usage never turns into a successful zero report", async () => {
  for (const response of [{ data: null }, { data: usage, error: { code: "42501" } },
    { data: { ...usage, contract_counts: { accepted: 2, offered: 1 } } }, { data: { ...usage, counts: { "analysis.decided": -1 } } }]) {
    assert.equal(await loadProductUsage({ rpc: async () => response }, period, null), null);
  }
});

test("product usage displays draft abandonment and the two counts of payoff Pix activity", async () => {
  const { default: Page } = loadTs("src/app/operador/configuracoes/uso-do-produto/page.tsx", {
    zod, "react/jsx-runtime": jsxRuntime,
    "next/link": { default: props => createElement("a", props) },
    "@/lib/operator/context": { requireOperatorPermission: async permission => {
      assert.equal(permission, "admin");
      return { client: {} };
    } },
    "@/lib/operator/product-usage": { loadProductUsage: async (_client, _period, storeId) => { assert.equal(storeId, active); return usage; } },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [{ id: active, name: "Loja QA" }] }) },
    "@/lib/ui/labels": { todayInBrazil: () => period.to, formatDay: date => date },
    "../settings-page-heading": { SettingsPageHeading: () => null }, "../sections": { settingsHref: () => "/operador/configuracoes/funcoes-em-teste" },
  });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ loja: active }) }));
  assert.match(html, /<dt>Sem envio em 24 h<\/dt><dd class="tabular-nums">2<\/dd>/);
  assert.match(html, /<h3 class="font-semibold">Pix de quitação no app<\/h3>/);
  assert.match(html, /<dt>Códigos Pix gerados<\/dt><dd class="tabular-nums">4<\/dd>/);
  assert.match(html, /<dt>Pagamentos confirmados<\/dt><dd class="tabular-nums">3<\/dd>/);
});
