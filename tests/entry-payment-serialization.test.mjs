import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
function load(path, imports) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => name === "server-only" ? {} : Object.hasOwn(imports, name) ? imports[name] : require(name), module, module.exports);
  return module.exports;
}

const sale = { id: "sale-1", store_id: "store-1", application_id: "app-1", entry_cents: 5000, entry_status: "pending", entry_charge_id: null,
  entry_charge_expires_at: null, entry_charge_method: null, payment_frequency: "monthly", installment_cents: 10000 };
const rows = { sales: sale, applications: { customer_id: "customer-1", protocol: "CM-1" },
  installments: [{ due_on: "2026-11-26", amount_cents: 10000 }], customers: { full_name: "Cliente teste", cpf: "12345678901", email: "cliente@example.test" } };
function clientFor(data = rows) {
  return { from(table) {
    const q = { select() { return q; }, eq() { return q; }, order() { return q; }, maybeSingle() { return Promise.resolve({ data: data[table] ?? null, error: null }); },
      then(resolve, reject) { return Promise.resolve({ data: data[table] ?? [], error: null }).then(resolve, reject); } };
    return q;
  } };
}
const config = { environment: "sandbox" };

test("a method switch cancels an expired local entry charge at Asaas before release", async () => {
  const calls = [];
  const admin = { rpc: async (name, args) => {
    calls.push({ name, args });
    if (name === "reserve_entry_payment") return { data: { reservation_id: "claim-1", entry_charge_id: "asaas:sandbox:pay-old", entry_charge_expires_at: "2020-01-01T00:00:00.000Z" }, error: null };
    return { data: null, error: null };
  } };
  const api = load("../src/lib/bank/entry-charge.ts", {
    "@/lib/bank/asaas": {
      getBankConfig: () => config,
      cancelOpenCharge: async (_config, id) => { calls.push({ name: "cancelOpenCharge", id }); return true; },
      createPixCharge: async () => ({ id: "asaas:sandbox:pay-new", copyPaste: "pix-new", expiresAt: "2030-01-01T00:00:00.000Z" }),
    },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/bank/pix-automatic": { cancelOpenAuthorization: async () => true },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  const data = { ...rows, sales: { ...sale, entry_charge_id: "asaas:sandbox:pay-old", entry_charge_expires_at: "2020-01-01T00:00:00.000Z" } };
  assert.equal(await api.issueEntryCharge(clientFor(data), "sale-1"), "created");
  const cancel = calls.findIndex(call => call.name === "cancelOpenCharge");
  const release = calls.findIndex(call => call.name === "release_entry_charge");
  const attach = calls.findIndex(call => call.name === "attach_reserved_entry_charge");
  assert.ok(cancel >= 0, "expired local charge must still be checked and cancelled remotely");
  assert.ok(release > cancel, "local release follows confirmed provider cancellation");
  assert.ok(attach > release, "new charge is attached only after old charge release");
});

test("a busy per-sale reservation stops common entry Pix before any Asaas request", async () => {
  const calls = [];
  const admin = { rpc: async (name, args) => { calls.push({ name, args }); return { data: { busy: true }, error: null }; } };
  const api = load("../src/lib/bank/entry-charge.ts", {
    "@/lib/bank/asaas": { getBankConfig: () => config, createPixCharge: async () => assert.fail("must not create a losing charge") },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/bank/pix-automatic": { cancelOpenAuthorization: async () => assert.fail("must not cancel after losing reservation") },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  assert.equal(await api.issueEntryCharge(clientFor(), "sale-1"), "failed");
  assert.deepEqual(calls.map(call => call.name), ["reserve_entry_payment"]);
});

test("a busy per-sale reservation stops Pix Automático before authorization creation", async () => {
  const calls = [];
  const admin = { rpc: async (name, args) => { calls.push({ name, args }); return { data: { busy: true }, error: null }; } };
  const api = load("../src/lib/bank/pix-automatic.ts", {
    "@/lib/bank/asaas": { getBankConfig: () => config, asaasCustomerFor: async () => "customer", cancelOpenCharge: async () => true, centsToAmount: n => String(n / 100) },
    "@/lib/bank/asaas-api": { asaasRequest: async () => assert.fail("must not create a losing authorization") },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  assert.equal(await api.startEntryAuthorization(clientFor(), "sale-1"), "failed");
  assert.deepEqual(calls.map(call => call.name), ["reserve_entry_payment"]);
});

test("an unattached entry charge blocks switching to Pix Automático or card before contacting Asaas", async () => {
  const admin = { rpc: async () => ({ data: { charge_pending: true }, error: null }) };
  const imports = {
    "@/lib/bank/asaas": { getBankConfig: () => config, createCardCharge: async () => assert.fail("must not create another charge"), asaasCustomerFor: async () => assert.fail("must not create authorization") },
    "@/lib/bank/asaas-api": { asaasRequest: async () => assert.fail("must not contact Asaas") },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/bank/pix-automatic": { cancelOpenAuthorization: async () => assert.fail("must not cancel after losing reservation") },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  };
  const pix = load("../src/lib/bank/pix-automatic.ts", imports);
  const entry = load("../src/lib/bank/entry-charge.ts", imports);
  assert.equal(await pix.startEntryAuthorization(clientFor(), "sale-1"), "uncertain");
  assert.equal(await entry.issueEntryCharge(clientFor(), "sale-1", "card"), "uncertain");
});

test("manual Pix write-off cancels the reserved Asaas charges before invalidating local QR state", async () => {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "reserve_manual_writeoff_for_confirmation") return { data: { reservation_id: "claim-1", charge_ids: ["asaas:sandbox:pay-one", "asaas:sandbox:pay-bundle"], authorizations: [] }, error: null };
      if (name === "authorize_manual_payment_writeoff") return { data: "authorized", error: null };
      return { data: null, error: null };
    },
  };
  const api = load("../src/lib/bank/manual-writeoff.ts", {
    "@/lib/bank/asaas": { getBankConfig: () => config, cancelOpenCharge: async (_config, id) => { calls.push({ cancel: id }); return true; } },
    "@/lib/bank/asaas-api": { asaasRequest: async () => assert.fail("no authorization should be canceled") },
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  assert.equal(await api.prepareManualWriteoff("installment", "installment-1", "2026-11-20", null, admin), "claim-1");
  assert.deepEqual(calls[0].args, { p_kind: "installment", p_id: "installment-1", p_paid_on: "2026-11-20", p_received_cents: null });
  assert.deepEqual(calls.filter(call => call.cancel).map(call => call.cancel), ["asaas:sandbox:pay-one", "asaas:sandbox:pay-bundle"]);
  assert.deepEqual(calls.filter(call => call.name).map(call => call.name), ["reserve_manual_writeoff_for_confirmation", "authorize_manual_payment_writeoff", "invalidate_manual_payment_pix"]);
});

test("a provider-paid Pix blocks manual write-off instead of booking a duplicate receipt", async () => {
  const calls = [];
  const admin = { rpc: async name => name === "reserve_manual_writeoff_for_confirmation"
    ? { data: { reservation_id: "claim-1", charge_ids: ["asaas:sandbox:pay-one"], authorizations: [] }, error: null }
    : { data: name === "authorize_manual_payment_writeoff" ? "authorized" : null, error: null } };
  const api = load("../src/lib/bank/manual-writeoff.ts", {
    "@/lib/bank/asaas": { getBankConfig: () => config, cancelOpenCharge: async (_config, id) => { calls.push(id); return false; } },
    "@/lib/bank/asaas-api": { asaasRequest: async () => ({}) },
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  assert.equal(await api.prepareManualWriteoff("installment", "installment-1", "2026-11-20", null, admin), null);
  assert.deepEqual(calls, ["asaas:sandbox:pay-one"]);
});

test("the new RPC contract uses the existing per-sale claim and ties manual settlement to its claim", () => {
  const migration = readFileSync(new URL("../supabase/migrations/202611210215_entry_pix_writeoff_serialization.sql", import.meta.url), "utf8");
  for (const name of ["reserve_entry_payment", "attach_reserved_entry_charge", "attach_pix_automatic_entry_authorization", "reserve_manual_payment_writeoff", "invalidate_manual_payment_pix"]) {
    assert.match(migration, new RegExp(`function public\\.${name}\\(`));
  }
  assert.match(migration, /function public\.reserve_manual_payment_writeoff\(p_kind text,p_id uuid,p_paid_on date,p_received_cents bigint\)/i);
  assert.match(migration, /if p_paid_on is null or p_paid_on>v_today or p_paid_on<v_today-365 then raise exception 'invalid payment date'/i);
  assert.match(migration, /v_received:=coalesce\(p_received_cents[\s\S]*if v_received<v_installment\.amount_cents or v_received>v_installment\.amount_cents\*3/i);
  assert.ok(migration.indexOf("if v_received<v_installment.amount_cents") < migration.indexOf("select coalesce(jsonb_agg(distinct charge_id)"));
  assert.match(migration, /kind='entry'/);
  assert.match(migration, /kind = 'manual_writeoff'/);
  assert.match(migration, /b\.installment_ids @> array\[p_id\]::uuid\[\]/i);
  assert.match(migration, /p_reservation_id/);
  assert.match(migration, /where i\.id=p_id and i\.provider_charge_id like 'asaas:%'/i);
  assert.match(migration, /select v_sale\.entry_charge_id as charge_id where v_sale\.entry_charge_id like 'asaas:%'/i,
    "manual entry settlement must cancel open Asaas card and Pix charges");
  assert.match(migration, /where b\.sale_id=v_sale_id and b\.status='open'[\s\S]*and b\.installment_ids @> array\[p_id\]/i);
  assert.match(migration, /select p\.charge_id from public\.sale_payoffs p\s+where p\.sale_id=v_sale_id and p\.status='open'[\s\S]*p\.charge_id like 'asaas:%'/i,
    "manual installment settlement must cancel an active early-payoff charge");
  assert.match(migration, /update public\.sale_payoffs set status='replaced',charge_expires_at=now\(\)\s+where sale_id=v_sale_id and status='open'/i,
    "invalidating manual payment links must also invalidate the active early payoff");
  assert.doesNotMatch(migration, /where i\.id=p_id and i\.pix_copy_paste is not null/i);
  assert.doesNotMatch(migration, /b\.status='open' and b\.pix_copy_paste is not null/i);
  const payments = readSource(new URL("../src/app/actions/payments.ts", import.meta.url));
  assert.match(payments, /prepareManualWriteoff\("installment"/);
  assert.match(payments, /prepareManualWriteoff\("entry"/);
  assert.match(payments, /p_reservation_id: reservationId/);
});

test("the latest write-off migration caps manual receipts at the scheduled late charges", () => {
  const migration = readFileSync(new URL("../supabase/migrations/202611210227_manual_writeoff_hardening.sql", import.meta.url), "utf8");
  const reserve = migration.match(/create or replace function public\.reserve_manual_payment_writeoff\([\s\S]*?\$\$;/i)?.[0] ?? "";
  const settle = migration.match(/create function public\.mark_installment_paid\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.match(reserve, /late_charges_cents\(v_installment\.amount_cents,\s*v_installment\.due_on,\s*p_paid_on\)/i);
  assert.match(reserve, /v_received\s*>\s*v_max/i);
  assert.doesNotMatch(reserve, /amount_cents\s*\*\s*3/i);
  assert.match(settle, /late_charges_cents\(v_installment\.amount_cents,\s*v_installment\.due_on,\s*p_paid_on\)/i);
  assert.match(settle, /v_received\s*>\s*v_max/i);
  assert.doesNotMatch(settle, /amount_cents\s*\*\s*3/i);
});

test("agreement write-off cancels known Asaas charges before settlement and blocks untracked external boleto", () => {
  const helper = readSource(new URL("../src/lib/bank/manual-writeoff.ts", import.meta.url));
  const action = readSource(new URL("../src/app/actions/agreements.ts", import.meta.url));
  const migration = readFileSync(new URL("../supabase/migrations/202611210227_manual_writeoff_hardening.sql", import.meta.url), "utf8");
  assert.match(helper, /"installment" \| "entry" \| "agreement_installment"/);
  assert.match(action, /prepareManualWriteoff\("agreement_installment"/);
  assert.match(action, /p_reservation_id: reservationId/);
  assert.match(migration, /agreement_installment_id/);
  assert.match(migration, /manual boleto without a tracked Asaas charge/i);
  assert.match(migration, /agreement_installment:/);
});

test("entry write-off waits for uncertain Asaas creation and returns known charges for cancellation", () => {
  const migration = readFileSync(new URL("../supabase/migrations/202611220230_entry_writeoff_inflight_guard.sql", import.meta.url), "utf8");
  assert.match(migration, /reserve_manual_payment_writeoff_unchecked/i);
  assert.match(migration, /p_kind\s*=\s*'entry'[\s\S]*from public\.sales where id\s*=\s*p_id for update[\s\S]*from public\.asaas_operations[\s\S]*state in \('creating','uncertain'\)[\s\S]*remote_id is null[\s\S]*return jsonb_build_object\('busy',true\)/i);
  assert.match(migration, /target_reference\s*=\s*'entry:'\s*\|\|\s*p_id::text[\s\S]*remote_id is not null/i);
  assert.match(migration, /invalidate_manual_payment_pix_unchecked[\s\S]*target_reference\s*=\s*'entry:'\s*\|\|\s*v_sale_id::text/i);
  assert.match(migration, /update public\.asaas_operations set state='closed'/i);
});

test("an Asaas charge that could not be attached is reported as uncertain", async () => {
  const calls = [];
  const admin = { rpc: async (name, args) => {
    calls.push({ name, args });
    if (name === "reserve_automatic_entry_payment") return { data: { reservation_id: "claim-1" }, error: null };
    if (name === "attach_reserved_entry_charge") return { error: { code: "08006" } };
    return { error: null };
  } };
  const api = load("../src/lib/bank/entry-charge.ts", {
    "@/lib/bank/asaas": { getBankConfig: () => config, createPixCharge: async () => ({
      id: "asaas:sandbox:pay-created", copyPaste: "pix-created", expiresAt: "2030-01-01T00:00:00.000Z",
    }) },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/bank/pix-automatic": {},
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });

  assert.equal(await api.issueEntryCharge(clientFor(), "sale-1", "customer_pix", true), "uncertain");
  assert.deepEqual(calls.at(-1), {
    name: "record_automatic_entry_charge", args: { p_sale_id: "sale-1", p_outcome: "uncertain" },
  });
});
