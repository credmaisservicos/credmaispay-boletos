import * as format from "../src/lib/format.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import { loadTs } from "./_ts-module.mjs";

const storeId = "61000000-0000-4000-8000-000000000001";
const otherId = "61000000-0000-4000-8000-000000000002";
const dependencies = { zod: { z }, "@/lib/store/active-unit.mjs": activeUnit };
const vintage = loadTs("src/lib/operator/vintage.ts", dependencies);
const riskSource = loadTs("src/lib/operator/store-risk.ts", {
  ...dependencies,
  "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
  "@/lib/operator/portfolio-report": loadTs("src/lib/operator/portfolio-report.ts", dependencies),
  "@/lib/operator/vintage": vintage,
});
const { loadOperatorStoreRisk, loadStoreCreditCeiling } = riskSource;
const asOf = "2026-11-27";
const rates = [300, 1000, 3000, 5000, 10000];
const policy = { version: 1, rates_bps: rates, changed_at: `${asOf}T12:00:00Z` };
const aging = { store_id: storeId, store_name: "Loja QA", current_cents: 65000, d1_30_cents: 15000,
  d31_60_cents: 10000, d61_90_cents: 7000, d90_plus_cents: 3000, overdue_count: 4 };
const portfolioReport = { as_of: asOf, policy, history: [policy], aging: [aging], buckets: rates.map((rate, index) => ({
  bucket: index + 1, rate_bps: rate, item_count: 0, amount_cents: 0, provision_cents: 0,
})) };
const cohorts = [11, 10, 9, 8].map(month => ({
  month: `2026-${String(month).padStart(2, "0")}-01`, sales: 4, financed_cents: 50000,
  late30_cents: 10000, late60_cents: 2000, late90_cents: 1000, paid_cents: 35000,
  first_observed: 2, first_late: 1, first_unverified: 1, second_observed: 2, second_late: 0, second_unverified: 0,
}));

test("unit risk uses the same store-scoped aging and vintage aggregates as the reports", async () => {
  const calls = [];
  const client = { rpc: async (name, args) => { calls.push([name, args]); return { data: name === "operator_portfolio_report" ? portfolioReport : cohorts }; } };
  const risk = await loadOperatorStoreRisk(client, storeId);
  assert.deepEqual(calls, [
    ["operator_portfolio_report", { p_store_id: storeId, p_segment: null }],
    ["vintage_installment_defaults", { p_store_id: storeId, p_segment: null, p_agent_id: null }],
  ]);
  assert.deepEqual(risk, { delinquency: { asOf, openCents: 100000, overdueCents: 35000, overdueCount: 4 }, vintage: cohorts });
  assert.equal((await loadOperatorStoreRisk(client, otherId)).delinquency, null);

  const failed = await loadOperatorStoreRisk({ rpc(name) {
    if (name === "vintage_installment_defaults") throw Error("unavailable");
    return { data: portfolioReport };
  } }, storeId);
  assert.deepEqual(failed, { delinquency: risk.delinquency, vintage: null });
});

test("only operator credit roles request the active ceiling and only the exact store can populate it", async () => {
  const calls = [];
  let result = { data: [{ store_id: storeId, limit_cents: 0, open_cents: 65000 }] };
  const client = { rpc: async (name, args) => { calls.push([name, args]); return result; } };
  for (const role of ["finance", null, undefined]) assert.equal(await loadStoreCreditCeiling(client, storeId, role), null);
  assert.deepEqual(calls, []);
  assert.deepEqual(await loadStoreCreditCeiling(client, storeId, "analyst"), { kind: "configured", limit_cents: 0, open_cents: 65000 });
  assert.deepEqual(calls, [["store_credit_portfolios", { p_store_ids: [storeId] }]]);
  result = { data: [] };
  assert.deepEqual(await loadStoreCreditCeiling(client, storeId, "admin"), { kind: "uncapped" });
  result = { data: [{ store_id: otherId, limit_cents: 1000, open_cents: 6000 }] };
  assert.deepEqual(await loadStoreCreditCeiling(client, storeId, "admin"), { kind: "unavailable" });
  result = { data: [], error: { code: "42501" } };
  assert.deepEqual(await loadStoreCreditCeiling(client, storeId, "admin"), { kind: "unavailable" });
});

test("the overview distinguishes the current delinquency from monthly vintages without exposing the ceiling to finance", () => {
  const { StoreRiskOverview } = loadTs("src/app/operador/lojas/[id]/store-risk-overview.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: props => createElement("a", props) },
    "@/components/ui": { ErrorNote: ({ children }) => createElement("p", { role: "alert" }, children) },
    "@/lib/operator/vintage": vintage, "@/lib/ui/labels": loadTs("src/lib/ui/labels.ts", { "../format.ts": format }),
  });
  const risk = { delinquency: { asOf, openCents: 100000, overdueCents: 35000, overdueCount: 4 }, vintage: cohorts };
  const render = (overrides = {}) => renderToStaticMarkup(createElement(StoreRiskOverview, { storeId, risk, ceiling: null, ...overrides }));
  const finance = render();
  assert.match(finance, /35% da carteira ativa vencida/);
  assert.match(finance, /<td>20%<\/td><td>4%<\/td><td>2%<\/td>/);
  assert.match(finance, new RegExp(`href="/operador/safra\\?loja=${storeId}"`));
  assert.doesNotMatch(finance, /Teto de exposição|agosto de 2026/);

  const admin = render({ ceiling: { kind: "configured", limit_cents: 220000, open_cents: 65000 }, settingsHref: "?aba=config#carteira" });
  assert.match(admin, /Teto vigente<\/dt><dd[^>]*>R\$\s+2\.200,00<\/dd>/);
  assert.match(admin, /Principal comprometido<\/dt><dd[^>]*>R\$\s+650,00<\/dd>/);
  assert.match(admin, /href="\?aba=config#carteira">Configurar teto/);
  assert.match(render({ risk: { delinquency: null, vintage: [] }, ceiling: { kind: "uncapped" } }),
    /Não foi possível consultar a carteira ativa\.[\s\S]*Sem teto configurado[\s\S]*Nenhuma venda parcelada/);
  assert.match(render({ risk: { delinquency: { asOf, openCents: 0, overdueCents: 0, overdueCount: 0 }, vintage: null }, ceiling: { kind: "unavailable" } }),
    /Sem saldo em aberto[\s\S]*Não foi possível consultar o teto vigente[\s\S]*Não foi possível consultar as safras/);
});

test("the authenticated store detail loads risk only on the overview and keeps ceiling changes admin-only", () => {
  const page = readFileSync(new URL("../src/app/operador/lojas/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /await requireOperator\(\)[\s\S]*await loadOperatorStore\(context, id, searchParams\)/);
  assert.match(page, /<StoreRiskOverview[^\n]*settingsHref=\{canAdmin \?/);
  assert.match(page, /\{canAdmin && <section className="detail-card" id="carteira">[\s\S]*?<form action=\{saveStoreCreditPortfolio\}/);
});

test("the store loader keeps risk, contract records and signup invitations scoped to the right tab and role", async () => {
  const { loadOperatorStore } = loadTs("src/lib/operator/load-store.ts", {
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/operator/store-risk": riskSource,
    "@/lib/store/registration": loadTs("src/lib/store/registration.ts"),
    "@/lib/ui/labels": { todayInBrazil: () => asOf },
    "@/lib/ui/dates": loadTs("src/lib/ui/dates.ts"),
  });
  const reads = [];
  const client = {
    from(table) {
      const chain = { data: table === "stores" ? { id: storeId, active: true, parent_store_id: otherId } : null, error: null,
        select() { return chain; }, eq() { return chain; }, in() { return chain; }, gte() { return chain; },
        order() { return chain; }, limit() { return chain; }, maybeSingle() { return chain; } };
      reads.push([table]);
      return chain;
    },
    rpc(name, args) {
      reads.push([name, args]);
      const result = { data: null, error: null };
      return { ...result, maybeSingle: () => result };
    },
  };
  const load = async (operator_role, query) => {
    reads.length = 0;
    return loadOperatorStore({ client, membership: { operator_role } }, storeId, Promise.resolve(query));
  };
  assert.equal((await load("finance", {})).tab, "visao");
  assert.ok(reads.some(([name, args]) => name === "operator_portfolio_report" && args.p_store_id === storeId));
  assert.ok(!reads.some(([name]) => ["store_credit_portfolios", "operator_store_signup_invitation", "store_terms_acceptances", "store_terms_representation"].includes(name)));

  assert.equal((await load("admin", { repasse: "ok" })).tab, "config");
  assert.ok(reads.some(([name, args]) => name === "operator_store_signup_invitation" && args.p_store_id === storeId));
  assert.ok(reads.some(([name, args]) => name === "store_credit_portfolios" && args.p_store_ids[0] === storeId));
  assert.ok(reads.some(([name]) => name === "store_terms_acceptances"));
  assert.ok(reads.some(([name]) => name === "store_terms_representation"));
  assert.ok(!reads.some(([name]) => name === "operator_portfolio_report"));
});
