import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import * as zod from "zod";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import { loadTs } from "./_ts-module.mjs";

const store = randomUUID();
const provision = loadTs("src/lib/operator/portfolio-report.ts", {
  zod, "@/lib/store/active-unit.mjs": activeUnit, "@/lib/store/registration": { STORE_SEGMENTS: { otica: "Ótica" } },
});
const rates = [300, 1000, 3000, 5000, 10000];
const policy = { version: 1, rates_bps: rates, changed_at: "2026-11-27T11:00:00.000Z" };
const payload = { as_of: "2026-11-27", aging: [], policy, history: [policy], buckets: rates.map((rate, index) => ({
  bucket: index + 1, item_count: 1, amount_cents: 10000, rate_bps: rate, provision_cents: rate,
})) };

test("the provision sees the exact same store and segment as aging and refuses a mismatched policy", async () => {
  const filters = provision.readPortfolioFilter({ loja: store, segmento: "otica" });
  const client = (data) => ({ rpc: async (name, args) => {
    assert.equal(name, "operator_portfolio_report");
    assert.deepEqual(args, { p_store_id: store, p_segment: "otica" });
    return { data };
  } });
  assert.deepEqual(await provision.loadPortfolioReport(client(payload), filters), payload);
  assert.equal(await provision.loadPortfolioReport(client({ ...payload, policy: { ...policy, rates_bps: [400, ...rates.slice(1)] } }), filters), null);
  assert.equal(await provision.loadPortfolioReport(null, provision.readPortfolioFilter({ loja: [store, store], segmento: "otica" })), null);
  assert.equal(provision.provisionPercent(1010), "10,1%");
});

function action(result) {
  const calls = [];
  const { saveProvisionPolicy } = loadTs("src/app/actions/provision.ts", {
    "@/lib/operator/context": { requireOperatorPermission: async role => {
      assert.equal(role, "admin");
      return { client: { rpc: async (name, args) => { calls.push([name, args]); return { data: result }; } } };
    } },
    "@/lib/auth/step-up": { requireFreshMfa: async (_client, back) => { calls.push(back); } },
    "@/lib/operator/portfolio-report": provision, "@/lib/queries/reports": { REPORT_PERIODS: [{ key: "6m" }] },
    "next/cache": { revalidatePath: () => {} }, "next/navigation": { redirect: href => { throw new Error(href); } },
  });
  return { calls, save: (overrides = {}) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ version: "1", rate_1: "3,50", rate_2: "10", rate_3: "30", rate_4: "50", rate_5: "100",
      loja: store, segmento: "otica", periodo: "6m", ...overrides })) form.set(key, value);
    return saveProvisionPolicy({}, form);
  } };
}

test("configuration enforces step-up, basis points and the precise version", async () => {
  const saved = action("saved");
  await assert.rejects(() => saved.save(), /provisao=1#provisao/);
  assert.deepEqual(saved.calls, [`/operador/relatorios?loja=${store}&segmento=otica&periodo=6m#provisao`,
    ["configure_operator_provision", { p_expected_version: 1, p_rates: [350, 1000, 3000, 5000, 10000] }]]);
  const stale = action("changed");
  assert.match((await stale.save()).error, /mudaram/);
  const malformed = action("saved");
  assert.match((await malformed.save({ rate_1: "101" })).error, /100%/);
  assert.deepEqual(malformed.calls, []);
});
