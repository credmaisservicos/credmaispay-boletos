import { NextResponse } from "next/server";
import { issuePortalAgreementPix, issuePortalInstallmentPix } from "@/lib/bank/installment-charge";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";

/** Pix of one installment or agreement item from the portal link; the database authorizes the target. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let body: { number?: unknown; agreement?: unknown } | null;
  try { body = await readBoundedJson(request, 4_096); }
  catch (error) {
    return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid" },
      { status: error instanceof BodyTooLargeError ? 413 : 400, headers: { "Cache-Control": "no-store" } });
  }
  const number = Number(body?.number);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !Number.isInteger(number) || number < 1 || number > 360) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = body?.agreement === true ? await issuePortalAgreementPix(token, number) : await issuePortalInstallmentPix(token, number);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  const status = result.reason === "not_found" ? 404 : result.reason === "has_boleto" ? 409 : 503;
  return NextResponse.json({ error: result.reason }, { status });
}
