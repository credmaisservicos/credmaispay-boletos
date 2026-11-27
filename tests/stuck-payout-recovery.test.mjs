import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const id = "00000000-0000-4000-8000-000000000004";
const { confirmedTransferEndToEnd } = loadTs("src/lib/bank/asaas.ts");
const payout = { started_at: "2026-11-26T10:00:00Z", store_id: "store", reference: `repasse-${id}`, amount_cents: 4500 };
function setup({ transfer = null, role = "finance" } = {}) {
  const writes = [];
  const lookup = { select: () => lookup, eq: () => lookup, in: () => lookup, maybeSingle: async () => ({ data: { id: "op", creator: "attempt" } }) };
  const admin = { from: () => lookup, rpc: async (name, args) => { writes.push({ name, args }); return { data: args.p_outcome }; } };
  const { recoverStuckPayout } = loadTs("src/app/actions/reconciliation-resolution.ts", {
    zod: { z },
    "next/cache": { revalidatePath() {} },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { role: "operator", active: true, operator_role: role },
      user: { id: "actor" },
      client: { rpc: async () => ({ data: payout }) },
    }) },
    "@/lib/operator/permissions": { operatorCan: (role, permission) => role === "finance" && permission === "finance" },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {} },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "sandbox" }), findTransfer: async () => transfer, confirmedTransferEndToEnd },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  return { writes, run: mode => {
    const data = new FormData();
    for (const [key, value] of Object.entries({ payout_id: id, mode, confirm: "yes", reason: "Conferência QA" })) data.set(key, value);
    return recoverStuckPayout({}, data);
  } };
}

test("finance records absence only when a complete lookup found no transfer", async () => {
  const empty = setup();
  assert.match((await empty.run("confirm_absent")).success, /Ausência registrada/);
  assert.deepEqual(empty.writes[0], { name: "reconcile_stuck_asaas_payout", args: {
    p_payout_id: id, p_operation: "op", p_creator: "attempt", p_started_at: payout.started_at,
    p_environment: "sandbox", p_remote_id: null, p_outcome: "absent", p_actor: "actor", p_note: "Conferência QA",
  } });

  const found = setup({ transfer: { id: "transfer_found", status: "DONE" } });
  assert.match((await found.run("confirm_absent")).error, /localizou a transferência/);
  assert.deepEqual(found.writes, []);
});

test("a provider-confirmed Pix identifier is recorded atomically with the recovered transfer", async () => {
  const code = `E${"3".repeat(31)}`;
  const done = setup({ transfer: { id: "transfer_found", status: "DONE", endToEndIdentifier: code } });
  assert.match((await done.run("link")).success, /concluída/);
  assert.equal(done.writes[0].name, "reconcile_stuck_asaas_payout_with_receipt");
  assert.equal(done.writes[0].args.p_pix_end_to_end_id, code);
  const pending = setup({ transfer: { id: "transfer_found", status: "PENDING", endToEndIdentifier: code } });
  assert.match((await pending.run("link")).success, /acompanhamento/);
  assert.equal(pending.writes[0].name, "reconcile_stuck_asaas_payout");
  assert.equal(pending.writes[0].args.p_pix_end_to_end_id, undefined);
});

test("operator links the provider's confirmed transfer, and an analyst cannot change it", async () => {
  const transfer = { id: "transfer_found", status: "DONE" };
  const finance = setup({ transfer });
  assert.match((await finance.run("link")).success, /concluída/);
  assert.equal(finance.writes[0].args.p_outcome, "completed");
  assert.equal(finance.writes[0].args.p_remote_id, transfer.id);
  const analyst = setup({ transfer, role: "analyst" });
  assert.match((await analyst.run("link")).error, /não permite/);
  assert.deepEqual(analyst.writes, []);
});
