import { NextResponse } from "next/server";
import { issueAgreementInstallmentPix, issueInstallmentPix } from "@/lib/bank/installment-charge";
import { getBankConfig } from "@/lib/bank/asaas";
import { customerBoletoPix } from "@/lib/bank/boleto-pix";
import { customerToken } from "@/lib/customer/session";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";

/** Customer asks for the Pix of one installment or agreement installment (session and ownership checked by the database). */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ error: "session" }, { status: 401 });
  let body: { sale_id?: unknown; number?: unknown; agreement?: unknown; existing_boleto?: unknown } | null;
  try { body = await readBoundedJson(request, 4_096) as typeof body; }
  catch (error) { return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  const saleId = String(body?.sale_id ?? "");
  const number = Number(body?.number);
  if (!/^[0-9a-f-]{36}$/i.test(saleId) || !Number.isInteger(number) || number < 1 || number > 360) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (body?.existing_boleto === true) {
    const config = getBankConfig();
    const pix = config ? await customerBoletoPix(token, saleId, number, body.agreement === true, config.environment) : null;
    return pix ? NextResponse.json(pix, { headers: { "Cache-Control": "no-store" } })
      : NextResponse.json({ error: "has_boleto" }, { status: 409, headers: { "Cache-Control": "no-store" } });
  }
  const result = body?.agreement === true ? await issueAgreementInstallmentPix(token, saleId, number) : await issueInstallmentPix(token, saleId, number);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  const status = result.reason === "not_found" ? 404 : result.reason === "has_boleto" ? 409 : 503;
  return NextResponse.json({ error: result.reason }, { status });
}
