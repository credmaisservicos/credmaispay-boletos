import { NextResponse } from "next/server";
import { issueAutomaticInstallments } from "@/lib/bank/pix-automatic";
import { bearerMatches } from "@/lib/security/secret";
import { todayInBrazil } from "@/lib/ui/labels";

/** Creates the Pix Automático instructions of installments entering the 3 to 10 business days window. Idempotent. */
export async function POST(request: Request) {
  if (!bearerMatches(request.headers.get("authorization"), process.env.CRON_SECRET)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const result = await issueAutomaticInstallments(todayInBrazil());
  return NextResponse.json(result, { status: result.failed ? 503 : 200 });
}
