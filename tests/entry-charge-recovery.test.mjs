import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("reissuing an expired entry Pix verifies the previous charge and reuses the replacement on repeat", async () => {
  const calls = [];
  const old = "asaas:sandbox:pay_old_entry";
  const sale = { id: "sale", application_id: "application", entry_cents: 500, entry_status: "pending", entry_charge_method: "customer_pix", entry_charge_id: old };
  const admin = { rpc: async (name, args) => {
    calls.push({ name, args });
    if (name === "reserve_entry_payment") return { data: sale.entry_charge_id === old ? { reservation_id: "claim", entry_charge_id: old } : { active: true } };
    if (name === "attach_reserved_entry_charge") sale.entry_charge_id = args.p_charge_id;
    return {};
  } };
  const client = { from(table) {
    const rows = { sales: sale, applications: { customer_id: "customer", protocol: "QA" }, customers: { full_name: "Synthetic customer", cpf: "00000000000" } };
    return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: rows[table] }) }) }) };
  } };
  let cancellationConfirmed = false;
  const { issueEntryCharge } = loadTs("src/lib/bank/entry-charge.ts", {
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "sandbox" }), cancelOpenCharge: async (_config, id) => {
      calls.push({ name: "cancel", id });
      return cancellationConfirmed;
    }, createPixCharge: async (_config, args) => {
      calls.push({ name: "create", args });
      return { id: "asaas:sandbox:pay_new_entry", copyPaste: "new pix", expiresAt: "2030-11-27T14:00:00Z" };
    } },
    "@/lib/bank/pix-automatic": { cancelOpenAuthorization: async () => true },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  assert.equal(await issueEntryCharge(client, sale.id), "failed");
  assert.deepEqual(calls.splice(0).map(call => call.name), ["reserve_entry_payment", "cancel", "release_sale_payment_creation"]);
  cancellationConfirmed = true;
  assert.equal(await issueEntryCharge(client, sale.id), "created");
  assert.equal(await issueEntryCharge(client, sale.id), "active");
  assert.deepEqual(calls.map(call => call.name), ["reserve_entry_payment", "cancel", "release_entry_charge", "create", "attach_reserved_entry_charge", "reserve_entry_payment"]);
  assert.equal(calls[3].args.previousChargeId, old);
  assert.match(calls[3].args.idempotencyKey, /^entrada-sale-customer_pix-/);
});

test("the boleto cron reports entries still pending after a recovery attempt", async () => {
  const heartbeats = [];
  const { POST } = loadTs("src/app/api/cron/boletos/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/bank/boleto-charge": { syncCarnetBoletos: async () => ({ issued: 2, cancelled: 0, failed: 0 }) },
    "@/lib/bank/entry-charge": { retryPendingEntryCharges: async () => ({ attempted: 2, ready: 1, failed: 1 }) },
    "@/lib/bank/pix-automatic": { cancelAuthorizationsOfCancelledSales: async () => ({ cancelled: 0, failed: 0 }) },
    "@/lib/bank/asaas-charge-recovery": { recoverUncertainCharges: async () => ({ linked: 1, rejected: 2, failed: 0 }) },
    "@/lib/security/secret": { bearerMatches: () => true },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (_name, args) => { heartbeats.push(args); return { error: null }; } }) },
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-25" },
  });
  const response = await POST(new Request("https://app.test/api/cron/boletos", { method: "POST" }));
  assert.equal(response.status, 503);
  const result = await response.json();
  assert.deepEqual(result.entry_charges, { attempted: 2, ready: 1, failed: 1 });
  assert.deepEqual(result.uncertain_charges, { linked: 1, rejected: 2, failed: 0 });
  assert.equal(heartbeats[0].p_ok, false);
});
