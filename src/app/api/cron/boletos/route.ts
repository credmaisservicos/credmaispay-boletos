import { NextResponse } from "next/server";
import { syncCarnetBoletos } from "@/lib/bank/boleto-charge";
import { retryPendingEntryCharges } from "@/lib/bank/entry-charge";
import { cancelAuthorizationsOfCancelledSales } from "@/lib/bank/pix-automatic";
import { recoverUncertainCharges } from "@/lib/bank/asaas-charge-recovery";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { todayInBrazil } from "@/lib/ui/labels";

/** Issues the boletos of concluded sales and agreements, and cancels the charges (and Pix Automático authorizations) no longer owed. Idempotent. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const started = performance.now();
  const [carnet, authorizations, entryCharges, recovery] = await Promise.all([
    syncCarnetBoletos(todayInBrazil()), cancelAuthorizationsOfCancelledSales(), retryPendingEntryCharges(admin), recoverUncertainCharges(admin),
  ]);
  const result = { ...carnet, authorizations_cancelled: authorizations.cancelled, entry_charges: entryCharges,
    uncertain_charges: recovery, failed: carnet.failed + authorizations.failed + entryCharges.failed + recovery.failed };
  const { error } = await admin.rpc("record_heartbeat", {
    p_job: "boletos", p_ok: !result.failed, p_error: result.failed ? "falhas_na_emissao" : null,
    p_details: { ...result, duration_ms: Math.floor(performance.now() - started) },
  });
  return NextResponse.json(result, { status: result.failed || error ? 503 : 200 });
}
