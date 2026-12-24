import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readSource } from "./_source.mjs";

test("sale cancellation requires finance permission in the server action and RPC", () => {
  const actionFile = readSource(new URL("../src/app/actions/cancellations.ts", import.meta.url));
  const start = actionFile.indexOf("export async function cancelSale(");
  const end = actionFile.indexOf("export async function cancelInstallment(", start);
  const action = actionFile.slice(start, end);
  assert.match(action, /operatorCan\(context\.membership\.operator_role, "finance"\)/);

  const migration = readFileSync(new URL("../supabase/migrations/202611220242_sale_cancellation_finance_permission.sql", import.meta.url), "utf8");
  const functionStart = migration.indexOf("create or replace function public.cancel_sale(");
  assert.notEqual(functionStart, -1);
  const bodyEnd = migration.indexOf("$$;", functionStart);
  assert.notEqual(bodyEnd, -1);
  assert.match(migration.slice(functionStart, bodyEnd), /private\.operator_can\('finance'\)/);
});
