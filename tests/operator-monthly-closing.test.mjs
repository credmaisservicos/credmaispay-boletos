import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";

const read = (path) => readSource(new URL(`../${path}`, import.meta.url));

test("monthly closing exposes explicit confirmation and audited reopen controls", () => {
  const page = read("src/app/operador/fechamento/page.tsx");
  const actions = read("src/app/operador/fechamento/actions.ts");
  const migration = read("supabase/migrations/202612240569_monthly_closing_confirmation.sql");
  assert.match(page, /operator_monthly_closings/);
  assert.match(page, /name="confirm" value="sim" required/);
  assert.match(page, /name="reason" required minLength=\{3\} maxLength=\{300\}/);
  assert.match(page, /Não foi possível carregar o estado do fechamento/);
  assert.match(page, /Pendências e totais do período/);
  assert.match(actions, /requireOperatorPermission\("finance"\)/);
  assert.match(actions, /p_confirmed: true/);
  assert.match(actions, /reopen_monthly_closing/);
  assert.match(migration, /operator_monthly_closings.*period date primary key/s);
  assert.match(migration, /on conflict|for update|closing\.closed/);
  assert.match(migration, /closing\.reopened/);
});
