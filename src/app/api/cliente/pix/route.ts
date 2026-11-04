import { NextResponse } from "next/server";
import { issueAgreementInstallmentPix, issueInstallmentPix } from "@/lib/bank/installment-charge";
import { customerToken } from "@/lib/customer/session";

/** Customer asks for the Pix of one installment or agreement installment (session and ownership checked by the database). */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ error: "session" }, { status: 401 });
  const body = await request.json().catch(() => null) as { sale_id?: unknown; number?: unknown; agreement?: unknown } | null;
  const saleId = String(body?.sale_id ?? "");
  const number = Number(body?.number);
  if (!/^[0-9a-f-]{36}$/i.test(saleId) || !Number.isInteger(number) || number < 1 || number > 360) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = body?.agreement === true ? await issueAgreementInstallmentPix(token, saleId, number) : await issueInstallmentPix(token, saleId, number);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  const status = result.reason === "not_found" ? 404 : result.reason === "has_boleto" ? 409 : 503;
  return NextResponse.json({ error: result.reason }, { status });
}
