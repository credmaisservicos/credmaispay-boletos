import { createHmac } from "node:crypto";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { publicOrigin } from "@/lib/public-origin";
import { bearerMatches } from "@/lib/security/secret";

const allowedEmailTypes = new Set<EmailOtpType>(["invite", "signup", "email", "email_change", "recovery", "magiclink"]);
const receiptName = "cmp_confirmed_email_link";
const receiptSeconds = 5 * 60;

/**
 * GET never spends a one-time e-mail token: mail scanners and link previews open links before the person does,
 * and a second click would land on "link already used". It sends to /auth/confirmar, whose button POSTs here.
 * The PKCE `code` flow still exchanges on GET (it is bound to this browser's verifier cookie).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const origin = publicOrigin(request);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const code = url.searchParams.get("code");
  if (tokenHash && type && allowedEmailTypes.has(type)) {
    const next = new URL("/auth/confirmar", origin);
    next.searchParams.set("token_hash", tokenHash);
    next.searchParams.set("type", type);
    return NextResponse.redirect(next);
  }
  const client = await createSupabaseServerClient();
  if (!client) return NextResponse.redirect(new URL("/entrar?erro=configuracao", origin));
  if (!code) return NextResponse.redirect(new URL("/auth/erro?motivo=convite", origin));
  const { error } = await client.auth.exchangeCodeForSession(code);
  if (error) return NextResponse.redirect(new URL("/auth/erro?motivo=convite", origin));
  if (url.searchParams.get("email_change") === "1") return NextResponse.redirect(new URL("/entrar?email=confirmado", origin));
  return NextResponse.redirect(new URL("/definir-senha", origin));
}

/** A retry may continue only for the same link and the account that confirmed it. */
export async function POST(request: NextRequest) {
  const origin = publicOrigin(request);
  const sender = request.headers.get("origin");
  if (sender && sender !== origin.replace(/\/+$/, "")) return NextResponse.redirect(new URL("/auth/erro?motivo=convite", origin), 303);
  const client = await createSupabaseServerClient();
  if (!client) return NextResponse.redirect(new URL("/entrar?erro=configuracao", origin), 303);
  const form = await request.formData().catch(() => null);
  const tokenHash = String(form?.get("token_hash") ?? "");
  const type = String(form?.get("type") ?? "") as EmailOtpType;
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(tokenHash) || !allowedEmailTypes.has(type)) return NextResponse.redirect(new URL("/auth/erro?motivo=convite", origin), 303);

  const { data: verified, error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
  if (type === "email_change") {
    if (error) return NextResponse.redirect(new URL("/auth/erro?motivo=convite", origin), 303);
    return NextResponse.redirect(new URL("/entrar?email=confirmado", origin), 303);
  }
  const secret = process.env.SUPABASE_SECRET_KEY;
  const signature = (userId: string, expires: string) => secret
    ? createHmac("sha256", secret).update(`email-link-confirmation:${type}:${tokenHash}:${userId}:${expires}`).digest("base64url")
    : undefined;
  const now = Math.floor(Date.now() / 1000);
  const next = NextResponse.redirect(new URL("/definir-senha", origin), 303);
  if (!error) {
    const expires = String(now + receiptSeconds);
    const proof = verified.user && signature(verified.user.id, expires);
    if (proof) next.cookies.set(receiptName, `${expires}.${proof}`, {
      path: "/auth/confirm", maxAge: receiptSeconds, httpOnly: true, sameSite: "lax", secure: origin.startsWith("https://"),
    });
    return next;
  }
  const [expires, proof] = request.cookies.get(receiptName)?.value.split(".", 2) ?? [];
  if (secret && expires && proof && Number(expires) > now) {
    const { data: { user } } = await client.auth.getUser();
    if (user && bearerMatches(proof, signature(user.id, expires))) return next;
  }
  return NextResponse.redirect(new URL("/auth/erro?motivo=convite", origin), 303);
}
