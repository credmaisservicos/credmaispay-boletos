import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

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
