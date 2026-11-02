import "server-only";

/** Relying party of the customer app: the store host (crediário), where /cliente is served. */
export function passkeyRp(request: Request) {
  const host = process.env.STORE_HOST || new URL(request.url).host;
  return { rpID: host.split(":")[0], origin: `https://${host}` };
}

/** Challenge the browser signed, read from clientDataJSON (the signature check proves it). */
export function signedChallenge(clientDataJSON: unknown) {
  if (typeof clientDataJSON !== "string" || clientDataJSON.length > 4096) return null;
  try {
    const challenge = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8")).challenge;
    return typeof challenge === "string" && /^[A-Za-z0-9_-]{16,256}$/.test(challenge) ? challenge : null;
  } catch { return null; }
}
