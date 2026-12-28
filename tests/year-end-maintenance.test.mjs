import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const {
  YEAR_END_MAINTENANCE_ENDS_AT,
  isYearEndMaintenanceActive,
  isYearEndMaintenanceAdminMembership,
} = loadTs("src/lib/maintenance/year-end.ts");

test("year-end maintenance is production-only and expires at midnight Brasília on January 2", () => {
  assert.equal(isYearEndMaintenanceActive(Date.parse("2026-12-28T03:00:00Z"), "production"), true);
  assert.equal(isYearEndMaintenanceActive(Date.parse("2027-01-02T02:59:59.999Z"), "production"), true);
  assert.equal(isYearEndMaintenanceActive(YEAR_END_MAINTENANCE_ENDS_AT, "production"), false);
  assert.equal(isYearEndMaintenanceActive(Date.parse("2026-12-28T03:00:00Z"), "development"), false);
});

test("only active operator administrators pass the maintenance access check", () => {
  assert.equal(isYearEndMaintenanceAdminMembership({ active: true, role: "operator", operator_role: "admin" }), true);
  for (const membership of [
    null,
    { active: false, role: "operator", operator_role: "admin" },
    { active: true, role: "operator", operator_role: "analyst" },
    { active: true, role: "operator", operator_role: "finance" },
    { active: true, role: "operator_function", operator_role: null },
    { active: true, role: "store_admin", operator_role: null },
  ]) assert.equal(isYearEndMaintenanceAdminMembership(membership), false);
});
