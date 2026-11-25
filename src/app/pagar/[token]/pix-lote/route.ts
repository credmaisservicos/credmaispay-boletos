import { NextResponse } from "next/server";
import { issueBundlePix, parseBundleNumbers } from "@/lib/bank/bundle-charge";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";

/** One Pix for several overdue installments, asked from a reminder's payment link (the database checks the link). */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  let body: { numbers?: unknown } | null;
  try { body = await readBoundedJson(request, 8_192); }
  catch (error) { return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const numbers = parseBundleNumbers(body?.numbers);
  if (!numbers) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = await issueBundlePix({ linkToken: token }, numbers);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ error: result.reason }, { status: result.reason === "not_found" ? 404 : 503 });
}
