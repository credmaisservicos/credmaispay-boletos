import "server-only";
import { publicOrigin } from "@/lib/public-origin";

/**
 * Use only a configured app origin so passkeys remain bound to the host where they were registered.
 */
export function passkeyRp(request: Request) {
  const origin = publicOrigin(request);
  return { rpID: new URL(origin).hostname, origin };
}

/** Challenge the browser signed, read from clientDataJSON (the signature check proves it). */
export function signedChallenge(clientDataJSON: unknown) {
  if (typeof clientDataJSON !== "string" || clientDataJSON.length > 4096) return null;
  try {
    const challenge = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8")).challenge;
    return typeof challenge === "string" && /^[A-Za-z0-9_-]{16,256}$/.test(challenge) ? challenge : null;
  } catch { return null; }
}
