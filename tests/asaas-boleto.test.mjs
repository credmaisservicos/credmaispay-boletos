import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
function load(path, overrides) { const source = readFileSync(new URL(path, import.meta.url), "utf8"); const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText; const module = { exports: {} }; new Function("require", "module", "exports", js)(name => name === "server-only" ? {} : overrides[name] ?? require(name), module, module.exports); return module.exports; }
const collectionPolicy = load("../src/lib/billing/late-charges.ts", {});
function setup(manual = false, dueOn = "2026-12-09", holidays = [], rates = { late_fee_bps: 150, late_interest_monthly_bps: 60 }) {
  const calls = [];
  const rows = { installments: { id: "i", store_id: "s", sale_id: "sale", status: "issued", provider_charge_id: manual ? null : "asaas:pay_old", boleto_url: "https://www.asaas.com/old", due_on: dueOn, amount_cents: 40791 }, sales: { application_id: "app", status: "active", ...rates }, applications: { customer_id: "customer" }, customers: { full_name: "CUSTOMER QA", cpf: "00000000191" }, platform_settings: { late_fee_bps: 200, late_interest_monthly_bps: 100 } };
  const client = { rpc: async () => ({ data: { ...rows.platform_settings, holidays }, error: null }), from(table) { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: rows[table], error: null }) }; return q; } };
  const api = load("../src/lib/bank/boleto-charge.ts", { "./asaas": { getBankConfig: () => ({}), createBoletoCharge: async (config, input) => { calls.push({ issue: input }); return { id: "asaas:pay_new", boletoUrl: "https://www.asaas.com/new", digitableLine: "1".repeat(47), copyPaste: "pix", expiresAt: new Date().toISOString() }; } }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push({ rpc: name, args }); return name === "reserve_installment_boleto" ? { data: { reservation_id: "claim" }, error: null } : { error: null }; } }) }, "@/lib/billing/late-charges": collectionPolicy, "@/lib/ui/labels": { todayInBrazil: () => "2026-11-10" }, "@/lib/logger": { logger: { warn() {}, error() {} } } });
  return { calls, submit: (today) => api.issueBoleto(client, "installment", "i", today) };
}
test("carnet sync cancels boletos no longer owed and issues the waiting ones, renegotiations included", async () => {
  const calls = [];
  const rows = { installments: { id: "i", store_id: "s", sale_id: "sale", installment_number: 2, status: "scheduled", provider_charge_id: null, boleto_url: null, due_on: "2026-12-09", amount_cents: 40791 }, sales: { application_id: "app", status: "active" }, applications: { customer_id: "customer" }, customers: { full_name: "CUSTOMER QA", cpf: "00000000191" }, platform_settings: { late_fee_bps: 200, late_interest_monthly_bps: 100 },
    agreement_installments: { id: "a", store_id: "s", agreement_id: "ag", number: 1, status: "open", pix_charge_id: null, boleto_url: null, due_on: "2026-12-20", amount_cents: 25000 }, agreements: { sale_id: "sale" } };
  const admin = {
    rpc: async (name, args) => { calls.push({ rpc: name, args }); return name === "collection_policy_calendar" ? { data: rows.platform_settings, error: null } : name === "stale_installment_boletos" ? { data: [{ operation_id: "op-open", remote_id: "pay_open", result: null }, { operation_id: "op-paid", remote_id: "pay_paid", result: { a: 1 } }] } : name === "carnet_installments_to_issue" ? { data: [{ installment_id: "i" }] } : name === "agreement_installments_to_issue" ? { data: [{ agreement_installment_id: "a" }] } : name === "reserve_installment_boleto" ? { data: { reservation_id: "claim" }, error: null } : { error: null }; },
    from(table) { const q = { select: () => q, eq: (column, value) => { if (q.values) calls.push({ update: q.values, id: value }); return q.values ? Promise.resolve({ error: null }) : q; }, update: (values) => { q.values = values; return q; }, maybeSingle: async () => ({ data: rows[table], error: null }) }; return q; },
  };
  const api = load("../src/lib/bank/boleto-charge.ts", { "./asaas": { getBankConfig: () => ({ environment: "sandbox" }), internalChargeId: (id, env) => `asaas:${env}:${id}`, cancelOpenCharge: async (config, id) => id.endsWith("pay_open"),
    createBoletoCharge: async (config, input) => { calls.push({ issue: input }); return { id: "asaas:sandbox:pay_new", boletoUrl: "https://www.asaas.com/new", digitableLine: "1".repeat(47), copyPaste: "pix", expiresAt: new Date().toISOString() }; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin }, "@/lib/billing/late-charges": collectionPolicy, "@/lib/ui/labels": { todayInBrazil: () => "2026-11-10" }, "@/lib/logger": { logger: { warn() {} } } });
  assert.deepEqual(await api.syncCarnetBoletos("2026-11-10"), { issued: 2, cancelled: 1, failed: 0 });
  assert.deepEqual(calls.filter((call) => call.update).map((call) => [call.id, call.update.result]), [["op-open", { carnet_check: "cancelled" }], ["op-paid", { a: 1, carnet_check: "settled" }]]);
  const [issue, agreementIssue] = calls.filter((call) => call.issue).map((call) => call.issue);
  assert.equal(agreementIssue.description, "Acordo 1 - CredMaisPay"); assert.equal(agreementIssue.dueDate, "2026-12-21"); assert.equal(agreementIssue.externalReference, "agreement_installment:a");
  assert.equal(issue.dueDate, "2026-12-09"); assert.equal(issue.description, "Parcela 2 - CredMaisPay"); assert.equal(issue.idempotencyKey, "boleto-installment-i");
});
test("carnet sync reports selection RPC failures", async () => {
  const admin = {
    rpc: async name => ({ data: null, error: name === "stale_installment_boletos" ? { code: "XX000" } : null }),
    from: () => { const q = { update: () => q, eq: () => q, then: resolve => Promise.resolve({ error: null }).then(resolve) }; return q; },
  };
  const api = load("../src/lib/bank/boleto-charge.ts", { "./asaas": { getBankConfig: () => ({ environment: "sandbox" }) }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin }, "@/lib/billing/late-charges": collectionPolicy, "@/lib/ui/labels": { todayInBrazil: () => "2026-11-10" }, "@/lib/logger": { logger: { warn() {}, error() {} } } });
  assert.equal((await api.syncCarnetBoletos("2026-11-10")).failed, 1);
});
for (const [reason, config, admin] of [["Asaas configuration", null, {}], ["database connection", { environment: "sandbox" }, null]]) test(`carnet sync reports missing ${reason} as a failure`, async () => {
  const api = load("../src/lib/bank/boleto-charge.ts", { "./asaas": { getBankConfig: () => config }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin }, "@/lib/billing/late-charges": collectionPolicy, "@/lib/ui/labels": { todayInBrazil: () => "2026-11-10" }, "@/lib/logger": { logger: { warn() {}, error() {} } } });
  assert.deepEqual(await api.syncCarnetBoletos("2026-11-10"), { issued: 0, cancelled: 0, failed: 1 });
});
test("existing Asaas PDF does not bypass provider cancellation/reissue checks", async () => { const s = setup(); assert.ok((await s.submit()).success); assert.equal(s.calls[0].rpc, "reserve_installment_boleto"); assert.equal(s.calls[1].issue.previousChargeId, "asaas:pay_old"); assert.equal(s.calls[2].rpc, "attach_reserved_asaas_boleto"); assert.equal(s.calls[2].args.p_reservation_id, "claim"); assert.equal(s.calls[2].args.p_charge, "asaas:pay_new"); });
test("manually registered PDF cannot silently create a second payment", async () => { const s = setup(true); assert.ok((await s.submit()).error); assert.deepEqual(s.calls, []); });
test("boleto charges use signed rates and do not substitute defaults when historical terms are unknown", async () => {
  for (const rates of [{ late_fee_bps: 150, late_interest_monthly_bps: 60 }, { late_fee_bps: null, late_interest_monthly_bps: null }]) {
    const s = setup(false, "2026-12-09", [], rates);
    assert.ok((await s.submit()).success);
    const charge = s.calls.find(call => call.issue).issue;
    assert.deepEqual([charge.fineBps, charge.interestBps], [rates.late_fee_bps ?? 0, rates.late_interest_monthly_bps ?? 0]);
  }
});
test("overdue carnet boleto is issued with today's due date", async () => { const s = setup(false, "2026-11-01"); assert.ok((await s.submit("2026-11-10")).success); assert.equal(s.calls[1].issue.dueDate, "2026-11-10"); });
test("a new Asaas boleto uses the next business day when its contractual due date is a holiday", async () => {
  const s = setup(false, "2026-12-25", ["2026-12-25"]);
  assert.ok((await s.submit()).success);
  assert.equal(s.calls[1].issue.dueDate, "2026-12-28");
});
for (const membership of [null, { active: true, role: "store_admin" }, { active: true, role: "operator", operator_role: "analyst" }]) test(`boleto action refuses unprivileged profile ${membership?.role ?? "none"}`, async () => {
  let issued = false;
  const api = load("../src/app/actions/asaas.ts", { "zod": require("zod"), "next/cache": { revalidatePath() {} }, "@/lib/auth/access": { getAccessContext: async () => ({ membership }) }, "@/lib/operator/permissions": { operatorCan: role => ["admin", "finance"].includes(role) }, "@/lib/bank/boleto-charge": { issueBoleto: async () => { issued = true; return { success: "unexpected" }; } } });
  assert.ok((await api.emitAsaasBoleto({}, new FormData())).error); assert.equal(issued, false);
});
