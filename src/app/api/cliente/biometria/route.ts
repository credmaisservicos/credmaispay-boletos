import { NextResponse } from "next/server";
import { generateAuthenticationOptions, verifyAuthenticationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, AuthenticatorTransport } from "@simplewebauthn/server";
import { passkeyRp, signedChallenge } from "@/lib/customer/passkey";
import { finishCustomerLogin, newSessionToken, sha256 } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { checkCustomerRequestOrigin } from "@/lib/customer/request-origin";

/** GET: sign-in options (any passkey of this site). The admin key only stores the single-use challenge. */
export async function GET(request: Request) {
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const originLimit = await checkCustomerRequestOrigin(admin, request, "passkey");
  if (originLimit !== "ok") return NextResponse.json({ error: originLimit }, { status: originLimit === "too_many" ? 429 : 503 });
  const { rpID } = passkeyRp(request);
  const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
  const { error } = await admin.rpc("passkey_login_challenge", { p_challenge: options.challenge });
  if (error) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  return NextResponse.json(options, { headers: { "Cache-Control": "no-store" } });
}

/** POST: verifies the signature with the stored public key, then the database consumes the challenge and opens the session. */
export async function POST(request: Request) {
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  let body: { response?: AuthenticationResponseJSON; remember?: boolean } | null;
  try { body = await readBoundedJson(request, 64 * 1024) as typeof body; }
  catch (error) {
    if (error instanceof BodyTooLargeError) return NextResponse.json({ error: "too_large" }, { status: 413 });
    body = null;
  }
  const response = body?.response;
  const challenge = signedChallenge(response?.response?.clientDataJSON);
  if (!response || !challenge || typeof response.id !== "string" || !/^[A-Za-z0-9_-]{16,1024}$/.test(response.id)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const originLimit = await checkCustomerRequestOrigin(admin, request, "verify");
  if (originLimit !== "ok") return NextResponse.json({ error: originLimit }, { status: originLimit === "too_many" ? 429 : 503 });
  const { data: key } = await admin.rpc("passkey_lookup", { p_credential_id: response.id });
  const stored = key as { public_key: string; counter: number; transports: string[] } | null;
  if (!stored) return NextResponse.json({ error: "unknown" }, { status: 401 });
  const { rpID, origin } = passkeyRp(request);
  const verification = await verifyAuthenticationResponse({
    response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    credential: { id: response.id, publicKey: new Uint8Array(Buffer.from(stored.public_key, "base64url")), counter: Number(stored.counter), transports: stored.transports as AuthenticatorTransport[] },
  }).catch(() => null);
  if (!verification?.verified) return NextResponse.json({ error: "invalid" }, { status: 401 });
  const token = newSessionToken();
  const { data } = await admin.rpc("passkey_login", { p_credential_id: response.id, p_challenge: challenge, p_counter: verification.authenticationInfo.newCounter, p_token_hash: sha256(token), p_user_agent: request.headers.get("user-agent") ?? "" });
  if (data !== "ok") return NextResponse.json({ error: data ?? "invalid" }, { status: 401 });
  return finishCustomerLogin(admin, token, body?.remember === true);
}
