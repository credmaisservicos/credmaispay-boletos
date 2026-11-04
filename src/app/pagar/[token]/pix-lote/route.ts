import { NextResponse } from "next/server";
import { issueBundlePix, parseBundleNumbers } from "@/lib/bank/bundle-charge";

/** One Pix for several overdue installments, asked from a reminder's payment link (the database checks the link). */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const body = await request.json().catch(() => null) as { numbers?: unknown } | null;
  const numbers = parseBundleNumbers(body?.numbers);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !numbers) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const result = await issueBundlePix({ linkToken: token }, numbers);
  if (result.ok) return NextResponse.json(result.pix, { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ error: result.reason }, { status: result.reason === "not_found" ? 404 : 503 });
}
