import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { readSource } from "./_source.mjs";

const root = new URL("../", import.meta.url);
const read = path => readSource(new URL(path, root));
const require = createRequire(import.meta.url);
const verifiedClient = { rpc: async () => ({ data: "authorized", error: null }) };

function loadWriteoff(imports) {
  const source = readFileSync(new URL("../src/lib/bank/manual-writeoff.ts", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => name === "server-only" ? {} : Object.hasOwn(imports, name) ? imports[name] : require(name), module, module.exports);
  return module.exports;
}

function writeoffHarness({ config, reservation, cancel }) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push({ kind: "rpc", name, args });
      if (name === "reserve_manual_writeoff_for_confirmation") return { data: reservation, error: null };
      return { data: null, error: null };
    },
    from: table => {
      const query = {
        update: value => { calls.push({ kind: "update", table, value }); return query; },
        eq: () => query,
        in: () => query,
        then: resolve => Promise.resolve({ error: null }).then(resolve),
      };
      return query;
    },
  };
  const api = loadWriteoff({
    "@/lib/bank/asaas": {
      getBankConfig: () => config,
      cancelOpenCharge: async (bankConfig, chargeId) => { calls.push({ kind: "cancel", environment: bankConfig.environment, chargeId }); return cancel(chargeId); },
    },
    "@/lib/bank/asaas-api": {
      asaasRequest: async (bankConfig, path, method) => { calls.push({ kind: "request", environment: bankConfig.environment, path, method }); return {}; },
    },
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  return { api, calls };
}

test("the database must authorize the finance session before touching an active Asaas charge", async () => {
  const { api, calls } = writeoffHarness({
    config: { environment: "sandbox" },
    reservation: { reservation_id: "claim-mfa", charge_ids: ["asaas:sandbox:pay_active"], authorizations: [] },
    cancel: async () => true,
  });
  const client = { rpc: async (name, args) => {
    calls.push({ kind: "authorization", name, args });
    return { error: { code: "28000" } };
  } };
  assert.equal(await api.prepareManualWriteoff("installment", "installment-1", "2026-11-20", 1200, client), null);
  assert.deepEqual(calls.map(call => call.name ?? call.kind), [
    "reserve_manual_writeoff_for_confirmation", "authorize_manual_payment_writeoff", "release_sale_payment_creation",
  ]);
  assert.deepEqual(calls[1].args, { p_reservation_id: "claim-mfa", p_paid_on: "2026-11-20", p_received_cents: 1200, p_note: null, p_request_id: null });
});

test("first approval records the receipt without cancelling anything in Asaas", async () => {
  const { api, calls } = writeoffHarness({
    config: { environment: "sandbox" },
    reservation: { reservation_id: "claim-awaiting", charge_ids: ["asaas:sandbox:pay_active"] },
    cancel: async () => assert.fail("Awaiting second approval"),
  });
  const client = { rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: "awaiting_second", error: null };
  } };
  assert.deepEqual(await api.prepareManualWriteoff("installment", "installment-1", "2026-11-20", 1200, client, "Recibo QA"),
    { status: "awaiting_second" });
  assert.deepEqual(calls.map(call => call.name), [
    "reserve_manual_writeoff_for_confirmation", "authorize_manual_payment_writeoff", "release_sale_payment_creation",
  ]);
  assert.equal(calls[1].args.p_note, "Recibo QA");
});

test("manual installment boleto data blocks write-off unless an Asaas charge is tracked", () => {
  const migrationPath = "supabase/migrations/202611220236_manual_installment_boleto_writeoff_guard.sql";
  assert.ok(existsSync(new URL(migrationPath, root)), "the write-off guard migration must exist");
  const migration = read(migrationPath);
  const guard = migration.match(/create function private\.reserve_manual_payment_writeoff_unchecked\([\s\S]*?\$\$;/i)?.[0];
  assert.ok(guard, "the migration must wrap the implementation moved by migration 230");
  assert.match(guard, /v_installment\.boleto_url is not null\s+or\s+v_installment\.digitable_line is not null/i);
  assert.match(guard, /coalesce\(v_installment\.provider_charge_id,''\)\s+not like\s+'asaas:%'/i);
  assert.match(guard, /manual boleto without a tracked Asaas charge/i);
  assert.match(guard, /reserve_manual_payment_writeoff_before_manual_boleto_guard/i);
});

test("confirmed manual write-off cancellation clears stale boleto instructions too", () => {
  const migrationPath = "supabase/migrations/202611220252_manual_writeoff_clear_cancelled_boleto.sql";
  assert.ok(existsSync(new URL(migrationPath, root)), "the manual write-off cleanup migration must exist");
  const migration = read(migrationPath);
  const invalidation = migration.match(/create or replace function public\.invalidate_manual_payment_pix\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.match(invalidation, /update public\.installments set[^;]*boleto_url\s*=\s*null[^;]*digitable_line\s*=\s*null/i);
});

test("write-off and manual boleto registration keep the sale-first lock and reservation guard", () => {
  const migrationPath = "supabase/migrations/202611220236_manual_installment_boleto_writeoff_guard.sql";
  assert.ok(existsSync(new URL(migrationPath, root)), "the write-off guard migration must exist");
  const migration = read(migrationPath);
  const guard = migration.match(/create function private\.reserve_manual_payment_writeoff_unchecked\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.ok(guard.indexOf("from public.sales where id=v_sale_id for update") < guard.indexOf("from public.installments where id=p_id for update"),
    "write-off must lock the sale before the installment");

  const serialization = read("supabase/migrations/202611220230_entry_writeoff_inflight_guard.sql");
  assert.match(serialization, /v_result:=private\.reserve_manual_payment_writeoff_unchecked\(p_kind,p_id,p_paid_on,p_received_cents\)/i);
  assert.match(serialization, /o\.remote_id is null[\s\S]*o\.target_reference='entry:'\|\|p_id::text[\s\S]*return jsonb_build_object\('busy',true\)/i);

  const boletoWriter = read("supabase/migrations/202611160205_payment_creation_claims.sql")
    .match(/create or replace function public\.register_installment_boleto\([\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.ok(boletoWriter.indexOf("from public.sales where id=v_sale_id for update") < boletoWriter.indexOf("from public.installments where id=p_installment_id for update"),
    "manual boleto registration must use the same sale-first lock order");
  assert.match(boletoWriter, /sale_payment_creations c where c\.sale_id=v_sale\.id and c\.expires_at>now\(\)/i);
});

test("isolated SQL fixture covers URL-only and line-only manual boletos, blocked registration, and cancellable Asaas charge", () => {
  const fixturePath = "tests/db/manual-installment-boleto-writeoff.sql";
  assert.ok(existsSync(new URL(fixturePath, root)), "the isolated database regression fixture must exist");
  const fixture = read(fixturePath);
  assert.match(fixture, /boleto_url\s*=\s*'https:\/\/example\.invalid\/manual-url-only'[\s\S]*reserve_manual_writeoff_for_confirmation/i);
  assert.match(fixture, /digitable_line\s*=\s*'\d+'[\s\S]*reserve_manual_writeoff_for_confirmation/i);
  assert.match(fixture, /register_installment_boleto[\s\S]*exception when invalid_parameter_value then denied:=true/i);
  assert.match(fixture, /provider_charge_id\s*=\s*'asaas:production:[^']+'[\s\S]*charge_ids/i);
  assert.match(fixture, /invalidate_manual_payment_pix[\s\S]*stale payment instruction/i);
});

test("manual write-off rejects mixed Asaas environments before sending any remote identifier", async () => {
  const { api, calls } = writeoffHarness({
    config: { environment: "production" },
    reservation: {
      reservation_id: "claim-1",
      charge_ids: ["asaas:sandbox:pay_wrong_environment"],
      authorizations: [{ id: "00000000-0000-4000-8000-000000000001", remote_id: "aut_wrong_environment", environment: "sandbox" }],
    },
    cancel: async () => true,
  });

  assert.equal(await api.prepareManualWriteoff("entry", "sale-1", "2026-11-20", null, verifiedClient), null);
  assert.equal(calls.some(call => call.kind === "cancel" || call.kind === "request"), false,
    "sandbox IDs must never be sent with production credentials");
  assert.equal(calls.some(call => call.kind === "rpc" && call.name === "release_sale_payment_creation"), true,
    "the untouched reservation can be released");
});

test("manual write-off rejects a Pix authorization from the other Asaas environment", async () => {
  const { api, calls } = writeoffHarness({
    config: { environment: "production" },
    reservation: {
      reservation_id: "claim-auth-1",
      charge_ids: ["asaas:production:pay_must_not_cancel"],
      authorizations: [{ id: "00000000-0000-4000-8000-000000000002", remote_id: "aut_sandbox_only", environment: "sandbox" }],
    },
    cancel: async () => assert.fail("no charge is expected"),
  });

  assert.equal(await api.prepareManualWriteoff("entry", "sale-1", "2026-11-20", null, verifiedClient), null);
  assert.equal(calls.some(call => call.kind === "cancel" || call.kind === "request" || call.kind === "update"), false,
    "the whole reservation must pass environment validation before production or sandbox calls begin");
  assert.equal(calls.some(call => call.kind === "rpc" && call.name === "release_sale_payment_creation"), true);
});

test("a known non-cancellable charge persists earlier cancellations before releasing the claim", async () => {
  const confirmed = "asaas:sandbox:pay_confirmed_known";
  const paid = "asaas:sandbox:pay_already_paid";
  const { api, calls } = writeoffHarness({
    config: { environment: "sandbox" },
    reservation: { reservation_id: "claim-3", charge_ids: [confirmed, paid], authorizations: [] },
    cancel: async chargeId => chargeId === confirmed,
  });

  assert.equal(await api.prepareManualWriteoff("installment", "installment-1", "2026-11-20", null, verifiedClient), null);
  const reconciliation = calls.find(call => call.kind === "rpc" && call.name === "reconcile_manual_payment_writeoff_cancellations");
  assert.deepEqual(reconciliation?.args?.p_charge_ids, [confirmed]);
  assert.equal(calls.some(call => call.kind === "rpc" && call.name === "release_sale_payment_creation"), true,
    "a definitive provider result allows releasing after confirmed local state is reconciled");
});

test("partial confirmed write-off cancellations are persisted and uncertain outcomes keep the reservation", async () => {
  const confirmed = "asaas:sandbox:pay_confirmed";
  const uncertain = "asaas:sandbox:pay_uncertain";
  const { api, calls } = writeoffHarness({
    config: { environment: "sandbox" },
    reservation: { reservation_id: "claim-2", charge_ids: [confirmed, uncertain], authorizations: [] },
    cancel: async chargeId => {
      if (chargeId === confirmed) return true;
      throw new Error("provider timeout after cancellation request");
    },
  });

  assert.equal(await api.prepareManualWriteoff("installment", "installment-1", "2026-11-20", null, verifiedClient), null);
  const reconciliation = calls.find(call => call.kind === "rpc" && call.name === "reconcile_manual_payment_writeoff_cancellations");
  assert.deepEqual(reconciliation?.args, {
    p_reservation_id: "claim-2",
    p_charge_ids: [confirmed],
    p_authorization_ids: [],
  }, "only provider-confirmed cancellations may be written to local state");
  assert.equal(calls.some(call => call.kind === "rpc" && call.name === "release_sale_payment_creation"), false,
    "an uncertain provider result must keep the payment lock");
});

test("the new reconciliation RPC is service-only and updates only supplied confirmed identifiers", () => {
  const migrationPath = "supabase/migrations/202611230259_manual_writeoff_environment_reconciliation.sql";
  assert.ok(existsSync(new URL(migrationPath, root)), "the post-258 migration must exist");
  const migration = read(migrationPath);
  const reserve = migration.match(/create (?:or replace )?function public\.reserve_manual_payment_writeoff\([\s\S]*?\$\$;/i)?.[0] ?? "";
  const reconcile = migration.match(/create function public\.reconcile_manual_payment_writeoff_cancellations\([\s\S]*?\$\$;/i)?.[0] ?? "";

  assert.match(reserve, /jsonb_build_object\('environment',a\.environment\)[\s\S]*pix_automatic_authorizations/i,
    "the reservation response must include each authorization's Asaas environment");
  assert.match(reserve, /o\.remote_id is null[\s\S]*o\.target_reference='entry:'\|\|p_id::text[\s\S]*return jsonb_build_object\('busy',true\)/i,
    "the wrapper must retain the in-flight entry-charge guard");
  assert.match(reconcile, /auth\.role\(\)[\s\S]*service_role/i);
  assert.match(reconcile, /provider_charge_id\s*=\s*any\(p_charge_ids\)/i);
  assert.match(reconcile, /charge_id\s*=\s*any\(p_charge_ids\)/i);
  assert.match(reconcile, /remote_id[\s\S]*environment[\s\S]*p_charge_ids/i);
  assert.doesNotMatch(reconcile, /delete\s+from\s+public\.sale_payment_creations/i,
    "selective reconciliation must preserve the reservation until the caller resolves uncertainty");
  const fixture = read("tests/db/manual-installment-boleto-writeoff.sql");
  assert.match(fixture, /reconcile_manual_payment_writeoff_cancellations[\s\S]*pay_confirmed[\s\S]*pay_unresolved/i);
  assert.match(fixture, /authorizations[\s\S]*environment[\s\S]*production/i,
    "the SQL fixture must prove the reservation returns an authorization environment");
});
