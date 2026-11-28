import { createHmac } from "node:crypto";

function totp(secret, timestamp) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const encoded = secret.toUpperCase().replace(/=+$/, "");
  if (!/^[A-Z2-7]{16,128}$/.test(encoded)) throw new Error("Test Auth returned an invalid TOTP setup");
  const key = [];
  let value = 0, bits = 0;
  for (const character of encoded) {
    value = (value << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      key.push((value >> bits) & 255);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timestamp / 30_000)));
  const digest = createHmac("sha1", Buffer.from(key)).update(counter).digest();
  const offset = digest.at(-1) & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

function requireQaSession(session) {
  if (!/^(qa-|sandbox-asaas-)[a-z0-9-]+@example\.com$/.test(session?.user?.email ?? "") || !session.access_token) {
    throw new Error("TOTP setup requires a synthetic test session");
  }
}

/** Verify a factor previously created by this test, in a fresh synthetic Auth session. */
export async function verifyQaMfa(call, session, factor, now = Date.now) {
  requireQaSession(session);
  if (!/^[0-9a-f-]{36}$/i.test(factor?.id ?? "") || typeof factor?.totp?.secret !== "string") {
    throw new Error("Could not enroll the QA factor");
  }
  const post = async (path, body) => {
    const response = await call("POST", "/auth/v1/factors" + path, { token: session.access_token, body });
    return response?.data ?? response;
  };
  const challenge = await post("/" + factor.id + "/challenge", {});
  if (!challenge?.id) throw new Error("Could not start the QA challenge");
  const verified = await post("/" + factor.id + "/verify", { challenge_id: challenge.id, code: totp(factor.totp.secret, now()) });
  const claims = verified?.access_token?.split(".")[1];
  if (!claims || JSON.parse(Buffer.from(claims, "base64url").toString()).aal !== "aal2" || !verified.refresh_token) {
    throw new Error("QA challenge did not upgrade the session");
  }
  return { ...session, ...verified, expires_at: Math.floor(now() / 1000) + Number(verified.expires_in) };
}

/** Enroll and verify through native Auth, for synthetic E2E users created by the current test. */
export async function enrollQaMfa(call, session, now = Date.now) {
  requireQaSession(session);
  const response = await call("POST", "/auth/v1/factors", {
    token: session.access_token, body: { factor_type: "totp", friendly_name: "QA authenticator" },
  });
  return verifyQaMfa(call, session, response?.data ?? response, now);
}
