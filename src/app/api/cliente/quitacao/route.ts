import { NextResponse } from "next/server";
import { issuePayoffPix } from "@/lib/bank/payoff-charge";
import { customerToken } from "@/lib/customer/session";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";

/** Customer asks for the early payoff Pix of one purchase (session and ownership checked by the database). */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ error: "session" }, { status: 401 });
  let body: { sale_id?: unknown } | null;
  try { body = await readBoundedJson(request, 4_096) as typeof body; }
  catch (error) { return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  const saleId = String(body?.sale_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(saleId)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = await issuePayoffPix(token, saleId);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ error: result.reason }, { status: result.reason === "not_found" ? 404 : 503 });
}
