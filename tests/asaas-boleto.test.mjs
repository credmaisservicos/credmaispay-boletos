import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const require = createRequire(import.meta.url);
function load(path, overrides) { const source = readFileSync(new URL(path, import.meta.url), "utf8"); const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText; const module = { exports: {} }; new Function("require", "module", "exports", js)(name => name === "server-only" ? {} : overrides[name] ?? require(name), module, module.exports); return module.exports; }
function setup(manual = false) {
  const calls = [];
  const rows = { installments: { id: "i", store_id: "s", sale_id: "sale", status: "issued", provider_charge_id: manual ? null : "asaas:pay_old", boleto_url: "https://www.asaas.com/old", due_on: "2026-12-09", amount_cents: 40791 }, sales: { application_id: "app", status: "active" }, applications: { customer_id: "customer" }, customers: { full_name: "CUSTOMER QA", cpf: "00000000191" }, platform_settings: { late_fee_bps: 200, late_interest_monthly_bps: 100 } };
  const client = { from(table) { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: rows[table], error: null }) }; return q; } };
  const api = load("../src/lib/bank/boleto-charge.ts", { "./asaas": { getBankConfig: () => ({}), createBoletoCharge: async (config, input) => { calls.push({ issue: input }); return { id: "asaas:pay_new", boletoUrl: "https://www.asaas.com/new", digitableLine: "1".repeat(47), copyPaste: "pix", expiresAt: new Date().toISOString() }; } }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push({ rpc: name, args }); return { error: null }; } }) }, "@/lib/billing/late-charges": { readCollectionPolicy: () => ({ lateFeeBps: 200, lateInterestMonthlyBps: 100 }) } });
  return { calls, submit: () => api.issueBoleto(client, "installment", "i") };
}
test("existing Asaas PDF does not bypass provider cancellation/reissue checks", async () => { const s = setup(); assert.ok((await s.submit()).success); assert.equal(s.calls[0].issue.previousChargeId, "asaas:pay_old"); assert.equal(s.calls[1].rpc, "attach_asaas_boleto"); assert.equal(s.calls[1].args.p_charge, "asaas:pay_new"); });
test("manually registered PDF cannot silently create a second payment", async () => { const s = setup(true); assert.ok((await s.submit()).error); assert.deepEqual(s.calls, []); });
for (const membership of [null, { active: true, role: "store_admin" }, { active: true, role: "operator", operator_role: "analyst" }]) test(`boleto action refuses unprivileged profile ${membership?.role ?? "none"}`, async () => {
  let issued = false;
  const api = load("../src/app/actions/asaas.ts", { "zod": require("zod"), "next/cache": { revalidatePath() {} }, "@/lib/auth/access": { getAccessContext: async () => ({ membership }) }, "@/lib/operator/permissions": { operatorCan: role => ["admin", "finance"].includes(role) }, "@/lib/bank/boleto-charge": { issueBoleto: async () => { issued = true; return { success: "unexpected" }; } } });
  assert.ok((await api.emitAsaasBoleto({}, new FormData())).error); assert.equal(issued, false);
});