import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function load() {
  const js = ts.transpileModule(readFileSync(new URL("../src/lib/store/health.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("module", "exports", js)(module, module.exports);
  return module.exports;
}
const base = { active: true, blocked: false, hasPayout: true, missingFields: 0, openCents: 100_000, overdueCents: 0, sold30Cents: 50_000, createdOn: "2026-01-10", today: "2026-11-12" };

test("healthy store has no alerts", () => {
  const { storeAlerts, storeHealthLevel } = load();
  assert.deepEqual(storeAlerts(base), []);
  assert.equal(storeHealthLevel([]), "ok");
});
test("suspended store shows only the suspension", () => {
  const { storeAlerts } = load();
  assert.deepEqual(storeAlerts({ ...base, active: false, hasPayout: false }).map((alert) => alert.key), ["inactive"]);
});
test("missing payout, incomplete registration and unknown billing are flagged, never treated as clear", () => {
  const { storeAlerts, storeHealthLevel } = load();
  const alerts = storeAlerts({ ...base, blocked: null, hasPayout: false, missingFields: 2 });
  assert.deepEqual(alerts.map((alert) => alert.key), ["billing_unknown", "no_payout", "incomplete"]);
  assert.equal(storeHealthLevel(alerts), "critical");
  assert.equal(storeHealthLevel(alerts.filter((alert) => alert.tone === "warn")), "attention");
});
test("overdue is a warning below 20% of the portfolio and critical from 20%", () => {
  const { storeAlerts } = load();
  assert.deepEqual(storeAlerts({ ...base, overdueCents: 19_999 }).map((alert) => [alert.key, alert.tone]), [["overdue", "warn"]]);
  assert.deepEqual(storeAlerts({ ...base, overdueCents: 20_000 }).map((alert) => [alert.key, alert.tone]), [["overdue_high", "bad"]]);
  assert.equal(storeAlerts({ ...base, openCents: 0, overdueCents: 1 })[0].key, "overdue_high");
});
test("no sales alert waits for 30 days after registration", () => {
  const { storeAlerts } = load();
  assert.equal(storeAlerts({ ...base, sold30Cents: 0, createdOn: "2026-10-20" }).length, 0);
  assert.equal(storeAlerts({ ...base, sold30Cents: 0, createdOn: "2026-10-13" })[0].key, "no_sales");
});
test("phoneDigits adds the country code and rejects short numbers", () => {
  const { phoneDigits } = load();
  assert.equal(phoneDigits("(11) 98765-4321"), "5511987654321");
  assert.equal(phoneDigits("+55 11 3456-7890"), "551134567890");
  assert.equal(phoneDigits("12345"), null);
  assert.equal(phoneDigits(null), null);
});
