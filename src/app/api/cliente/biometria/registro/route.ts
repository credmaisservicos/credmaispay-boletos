import { NextResponse } from "next/server";
import { generateRegistrationOptions, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { RegistrationResponseJSON } from "@simplewebauthn/server";
import { passkeyRp, signedChallenge } from "@/lib/customer/passkey";
import { customerRpc, customerToken, sha256 } from "@/lib/customer/session";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";

/** GET: registration options for the signed-in customer (the challenge is stored by the database, single use). */
export async function GET(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ error: "invalid_session" }, { status: 401 });
  const { rpID } = passkeyRp(request);
  // Bytes, not a string: the library base64url-encodes them, so options.challenge equals what the database stores.
  const challengeBytes = crypto.getRandomValues(new Uint8Array(32));
  const challenge = Buffer.from(challengeBytes).toString("base64url");
  const begin = await customerRpc<{ cpf: string; name: string | null; existing: string[] }>("customer_passkey_begin", { p_token: token, p_challenge: challenge });
  if (!begin) return NextResponse.json({ error: "invalid_session" }, { status: 401 });
  const options = await generateRegistrationOptions({
    rpName: "CredMaisPay", rpID, challenge: challengeBytes,
    userName: `${begin.cpf.slice(0, 3)}.***.***-${begin.cpf.slice(9)}`, userDisplayName: begin.name ?? "Cliente CredMaisPay",
    userID: new Uint8Array(Buffer.from(sha256(`cliente:${begin.cpf}`), "hex")),
    excludeCredentials: begin.existing.map((id) => ({ id })),
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    attestationType: "none",
  });
  return NextResponse.json(options, { headers: { "Cache-Control": "no-store" } });
}

/** POST: verifies the new passkey and saves its public key for this CPF. */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ error: "invalid_session" }, { status: 401 });
  let body: { response?: RegistrationResponseJSON; device?: string } | null;
  try { body = await readBoundedJson(request, 256 * 1024) as typeof body; }
  catch (error) { return NextResponse.json({ error: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  const challenge = signedChallenge(body?.response?.response?.clientDataJSON);
  if (!body?.response || !challenge) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const { rpID, origin } = passkeyRp(request);
  const verification = await verifyRegistrationResponse({ response: body.response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true }).catch(() => null);
  if (!verification?.verified || !verification.registrationInfo) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const { credential } = verification.registrationInfo;
  const result = await customerRpc<string>("customer_passkey_add", {
    p_token: token, p_challenge: challenge, p_credential_id: credential.id, p_public_key: Buffer.from(credential.publicKey).toString("base64url"),
    p_counter: credential.counter, p_transports: credential.transports ?? [], p_device: String(body.device ?? "").slice(0, 120),
  });
  if (result !== "ok") return NextResponse.json({ error: result ?? "invalid" }, { status: 400 });
  return NextResponse.json({ ok: true });
}
