import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/** Readiness probe: liveness remains /entrar; this also confirms the app can reach its database. */
export async function GET() {
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  if (backendURL) {
    try {
      const base = new URL(backendURL);
      if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password && !base.search && !base.hash) {
        const response = await fetch(new URL("/api/ready", base), {
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.timeout(2_000),
        });
        if (response.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
          const body: unknown = await response.json();
          if (body && typeof body === "object" && "ready" in body && body.ready === true && response.status === 200) {
            return NextResponse.json({ ready: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
          }
        }
      }
    } catch {
      // Keep the existing database probe available while Go is unavailable.
    }
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ ready: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const { error } = await admin.from("stores").select("id").limit(1);
  return NextResponse.json({ ready: !error }, { status: error ? 503 : 200, headers: { "Cache-Control": "no-store" } });
}
