import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Readiness probe: liveness remains /entrar; this also confirms the app can reach its database. */
export async function GET() {
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ready: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const { error } = await admin.from("stores").select("id").limit(1);
  return NextResponse.json({ ready: !error }, { status: error ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
