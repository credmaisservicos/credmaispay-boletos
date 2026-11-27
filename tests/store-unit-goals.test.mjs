import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const today = "2026-11-27";
const native = "synthetic-unit";
const targets = loadTs("src/lib/store/unit-goals.ts", { zod });
const goals = { sales_cents: 10000, approved: 1, decided: 3, target_sales_cents: 25000, target_approval_bps: 6000 };

test("month selector preserves valid historical and future values and refuses malformed data", async () => {
  assert.equal(targets.readGoalMonth(undefined, today).day, "2026-11-01");
  assert.equal(targets.readGoalMonth("2026-01", today).day, "2026-01-01");
  assert.equal(targets.readGoalMonth("2027-02", today).day, "2027-02-01");
  assert.equal(targets.readGoalMonth(["2026-11", "2027-02"], today).valid, false);
  const month = targets.readGoalMonth("2026-11", today);
  const client = data => ({ rpc: async (name, args) => {
    assert.equal(name, "store_unit_goals");
    assert.deepEqual(args, { p_month: "2026-11-01" });
    return { data };
  } });
  assert.deepEqual(await targets.loadUnitGoals(client(goals), month), goals);
  assert.equal(await targets.loadUnitGoals(client({ ...goals, approved: 10 }), month), null);
});

function setup({ role = "store_admin", error } = {}) {
  const calls = [];
  const { saveUnitGoals } = loadTs("src/app/actions/unit-goals.ts", {
    "@/lib/store/context": { requireStoreCan: async permission => {
      assert.equal(permission, "financeiro_ler");
      return { storeId: native, membership: { role }, client: { rpc: async (name, args) => { calls.push([name, args]); return { data: !error, error }; } } };
    } },
    "@/lib/store/unit-goals": targets,
    "@/lib/ui/labels": { todayInBrazil: () => today }, "@/lib/ui/money": loadTs("src/lib/ui/money.ts"),
    "next/cache": { revalidatePath: () => {} }, "next/navigation": { redirect: href => { throw new Error(href); } },
  });
  return { calls, save: (changes = {}) => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ month: "2026-11", store_id: native, sales: "1.050,10", approval: "60,25", expected_sales: "25000", expected_approval: "6000", ...changes })) data.set(key, value);
    return saveUnitGoals({}, data);
  } };
}

test("saving uses exact cents and basis points with the expected state; blank clears one goal", async () => {
  const app = setup();
  await assert.rejects(() => app.save({ sales: "" }), /mes=2026-11&salvo=1/);
  assert.deepEqual(app.calls, [["save_store_unit_goals", { p_store: native, p_month: "2026-11-01", p_sales_cents: null,
    p_approval_bps: 6025, p_expected_sales_cents: 25000, p_expected_approval_bps: 6000 }]]);
});

test("staff or stale form data cannot write targets for a different unit or a completed month", async () => {
  const staff = setup({ role: "store_staff" });
  assert.match((await staff.save()).error, /responsável/);
  assert.equal(staff.calls.length, 0);
  const app = setup();
  assert.match((await app.save({ store_id: "other-store" })).error, /responsável/);
  assert.match((await app.save({ month: "2026-10" })).error, /competência futura/);
  assert.match((await app.save({ approval: "101,50" })).error, /100%/);
  assert.equal(app.calls.length, 0);
  const stale = setup({ error: { code: "P4092" } });
  const returned = await stale.save();
  assert.match(returned.error, /As metas mudaram/);
  assert.deepEqual(returned.values, { sales: "1.050,10", approval: "60,25" });
});
