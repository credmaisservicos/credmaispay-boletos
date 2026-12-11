import "server-only";
import { NextResponse } from "next/server";
import { publicAppHosts } from "@/lib/public-app-hosts";

type Action = "ficha" | "customer_login";
const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export async function verifyTurnstile(token: unknown, action: Action): Promise<"ok" | "challenge_required" | "unavailable"> {
  const site = process.env.TURNSTILE_SITE_KEY;
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!site && !secret && process.env.TURNSTILE_REQUIRED !== "true") return "ok";
  const hosts = publicAppHosts();
  const appUrlHost = URL.parse(process.env.APP_URL ?? "")?.hostname.toLowerCase();
  if (!site || !secret || (!hosts.length && !appUrlHost)) return "unavailable";
  if (typeof token !== "string" || !token.length || token.length > 2048) return "challenge_required";
  try {
    const response = await fetch(SITEVERIFY, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(5_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
    });
    if (!response.ok) return "unavailable";
    const result = await response.json() as { success?: boolean; action?: string; hostname?: string; "error-codes"?: unknown[] };
    if (result["error-codes"]?.some(code => code === "internal-error" || code === "invalid-input-secret" || code === "missing-input-secret")) return "unavailable";
    const allowedHosts = hosts.length ? hosts : [appUrlHost!];
    return result.success === true && result.action === action && allowedHosts.includes(result.hostname?.toLowerCase() ?? "") ? "ok" : "challenge_required";
  } catch {
    return "unavailable";
  }
}

export async function turnstileFailure(token: unknown, action: Action) {
  const result = await verifyTurnstile(token, action);
  if (result === "ok") return null;
  return result === "unavailable"
    ? NextResponse.json({ error: "challenge_unavailable" }, { status: 503 })
    : NextResponse.json({ error: result }, { status: 400 });
}
