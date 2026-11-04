import { NextResponse } from "next/server";
import { issueBundlePix, parseBundleNumbers } from "@/lib/bank/bundle-charge";
import { customerToken } from "@/lib/customer/session";

/** Customer asks for one Pix for several overdue installments of a purchase (session and ownership checked by the database). */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ error: "session" }, { status: 401 });
  const body = await request.json().catch(() => null) as { sale_id?: unknown; numbers?: unknown } | null;
  const saleId = String(body?.sale_id ?? "");
  const numbers = parseBundleNumbers(body?.numbers);
  if (!/^[0-9a-f-]{36}$/i.test(saleId) || !numbers) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = await issueBundlePix({ token, saleId }, numbers);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ error: result.reason }, { status: result.reason === "not_found" ? 404 : 503 });
}
