import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { publicOrigin } from "@/lib/public-origin";

const allowedEmailTypes = new Set<EmailOtpType>(["invite", "signup", "email", "recovery", "magiclink"]);

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") as EmailOtpType | null;
  const code = url.searchParams.get("code");
  const origin = publicOrigin(request);
  const client = await createSupabaseServerClient();
  if (!client) return NextResponse.redirect(new URL("/entrar?erro=configuracao", origin));

  let error: { message: string } | null = null;
  if (tokenHash && type && allowedEmailTypes.has(type)) {
    ({ error } = await client.auth.verifyOtp({ token_hash: tokenHash, type }));
  } else if (code) {
    ({ error } = await client.auth.exchangeCodeForSession(code));
  } else {
    error = { message: "invalid confirmation link" };
  }

  if (error) return NextResponse.redirect(new URL("/auth/erro?motivo=convite", origin));
  return NextResponse.redirect(new URL("/definir-senha", origin));
}
