import { NextResponse } from "next/server";
import { issuePortalInstallmentPix } from "@/lib/bank/installment-charge";

/** Pix of one installment asked from the portal link (the database checks the link and that the installment is payable). */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = await request.json().catch(() => null) as { number?: unknown } | null;
  const number = Number(body?.number);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !Number.isInteger(number) || number < 1 || number > 360) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = await issuePortalInstallmentPix(token, number);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  const status = result.reason === "not_found" ? 404 : result.reason === "has_boleto" ? 409 : 503;
  return NextResponse.json({ error: result.reason }, { status });
}
