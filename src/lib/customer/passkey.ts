import "server-only";
import { publicOrigin } from "@/lib/public-origin";

/**
 * Relying party of the customer app: the store host (crediário), where /cliente is served.
 * Without STORE_HOST (single-host staging) it falls back to the public origin, never request.url (container address).
 */
export function passkeyRp(request: Request) {
  const origin = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : publicOrigin(request);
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
