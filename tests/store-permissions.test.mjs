import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { STORE_CAPABILITIES, permissionOverrides, profileDefault, storeCan } from "../src/lib/store/permissions.ts";

const CAPS = ["vender", "financeiro", "vendas_sensiveis", "consultas", "clientes", "produtos"];
// Expected profile defaults: vender/financeiro as before; the four newer capabilities are on for every
// profile because each action also checks its base capability (so empty adjustments change nothing).
const DEFAULTS = {
  gerente: [true, true, true, true, true, true],
  vendedor: [true, false, true, true, true, true],
  caixa: [false, true, true, true, true, true],
};

test("profile defaults per capability", () => {
  assert.deepEqual(STORE_CAPABILITIES.map(({ key }) => key), CAPS);
  for (const [profile, expected] of Object.entries(DEFAULTS)) {
    assert.deepEqual(CAPS.map(cap => storeCan({ role: "store_staff", staff_profile: profile }, cap)), expected, profile);
    assert.deepEqual(CAPS.map(cap => storeCan({ role: "store_staff", staff_profile: profile, staff_permissions: {} }, cap)), expected, `${profile} with {}`);
  }
  // Null profile keeps the old behavior (full staff access, same as gerente).
  assert.deepEqual(CAPS.map(cap => storeCan({ role: "store_staff", staff_profile: null }, cap)), DEFAULTS.gerente);
});

test("adjustments override the profile default, both ways", () => {
  const seller = { role: "store_staff", staff_profile: "vendedor", staff_permissions: { vendas_sensiveis: false, financeiro: true } };
  assert.equal(storeCan(seller, "vendas_sensiveis"), false);
  assert.equal(storeCan(seller, "financeiro"), true);
  assert.equal(storeCan(seller, "vender"), true);
  const cashier = { role: "store_staff", staff_profile: "caixa", staff_permissions: { vender: true, consultas: false } };
  assert.equal(storeCan(cashier, "vender"), true);
  assert.equal(storeCan(cashier, "consultas"), false);
  // Values that are not booleans are ignored (the database only stores booleans).
  assert.equal(storeCan({ role: "store_staff", staff_profile: "caixa", staff_permissions: { vender: "true" } }, "vender"), false);
});

test("store admin always can, other roles never", () => {
  for (const cap of CAPS) {
    assert.equal(storeCan({ role: "store_admin", staff_permissions: { [cap]: false } }, cap), true);
    assert.equal(storeCan({ role: "operator", staff_permissions: { [cap]: true } }, cap), false);
    assert.equal(storeCan({ role: "field_agent" }, cap), false);
  }
});

test("only values that differ from the profile are saved", () => {
  const all = Object.fromEntries(CAPS.map(cap => [cap, profileDefault("vendedor", cap)]));
  assert.deepEqual(permissionOverrides("vendedor", all), {});
  assert.deepEqual(permissionOverrides("vendedor", { ...all, clientes: false, financeiro: true }), { financeiro: true, clientes: false });
  // Unchecked boxes are not sent by the form: missing means off.
  assert.deepEqual(permissionOverrides("caixa", { financeiro: true }), { vendas_sensiveis: false, consultas: false, clientes: false, produtos: false });
});

test("database rule mirrors the TypeScript defaults", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611120176_staff_permissions.sql", import.meta.url), "utf8");
  assert.match(sql, /when 'vendedor' then p_capability <> 'financeiro'/);
  assert.match(sql, /when 'caixa' then p_capability <> 'vender'/);
  for (const [fn, cap] of [["complete_sale", "vendas_sensiveis"], ["cancel_application", "vendas_sensiveis"], ["request_sale_cancellation", "vendas_sensiveis"],
    ["start_store_consultation", "consultas"], ["create_store_credit_topup", "consultas"], ["save_customer_registration", "clientes"],
    ["manage_customer_registration", "clientes"], ["update_customer_reference", "clientes"], ["adjust_stock", "produtos"], ["reverse_stock_movement", "produtos"]]) {
    const start = sql.indexOf(`create function public.${fn}(`);
    assert.ok(start >= 0, `${fn} wrapper`);
    const body = sql.slice(start);
    assert.match(body.slice(0, body.indexOf("end; $$;")), new RegExp(`store_can\\('${cap}'\\)`), fn);
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to authenticated;`), `${fn} grant`);
  }
});
