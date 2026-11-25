import { NextResponse } from "next/server";
import { issuePayLinkAgreementPix, issuePayLinkInstallmentPix } from "@/lib/bank/installment-charge";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";

/** Pix of one installment (or agreement installment) asked from a reminder's payment link (the database checks the link). */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  let body: { number?: unknown; agreement?: unknown } | null;
  try { body = await readBoundedJson(request, 4_096); }
  catch (error) { return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const number = Number(body?.number);
  if (!Number.isInteger(number) || number < 1 || number > 360) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = body?.agreement === true ? await issuePayLinkAgreementPix(token, number) : await issuePayLinkInstallmentPix(token, number);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  const status = result.reason === "not_found" ? 404 : result.reason === "has_boleto" ? 409 : 503;
  return NextResponse.json({ error: result.reason }, { status });
}
