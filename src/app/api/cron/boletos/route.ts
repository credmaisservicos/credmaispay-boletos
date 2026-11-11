import { NextResponse } from "next/server";
import { syncCarnetBoletos } from "@/lib/bank/boleto-charge";
import { cancelAuthorizationsOfCancelledSales } from "@/lib/bank/pix-automatic";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { todayInBrazil } from "@/lib/ui/labels";

/** Issues the boletos of concluded sales and agreements, and cancels the charges (and Pix Automático authorizations) no longer owed. Idempotent. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const [carnet, authorizations] = await Promise.all([syncCarnetBoletos(todayInBrazil()), cancelAuthorizationsOfCancelledSales()]);
  const result = { ...carnet, authorizations_cancelled: authorizations.cancelled, failed: carnet.failed + authorizations.failed };
  await createSupabaseAdminClient()?.rpc("record_heartbeat", { p_job: "boletos", p_ok: !result.failed, p_error: result.failed ? "falhas_na_emissao" : null, p_details: result });
  return NextResponse.json(result, { status: result.failed ? 503 : 200 });
}
