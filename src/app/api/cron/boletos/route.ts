import { NextResponse } from "next/server";
import { syncCarnetBoletos } from "@/lib/bank/boleto-charge";
import { bearerMatches } from "@/lib/security/secret";
import { todayInBrazil } from "@/lib/ui/labels";

/** Issues the boletos of every installment of concluded sales and cancels the ones no longer owed. Idempotent. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await syncCarnetBoletos(todayInBrazil());
  return NextResponse.json(result, { status: result.failed ? 503 : 200 });
}
