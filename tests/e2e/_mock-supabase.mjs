// Tiny stand-in for the Supabase endpoints used by the upload page and the two-step login page, for browser QA only.
// It answers fixed fictitious data and records the calls; nothing is stored and no real service is reached.
import { createServer } from "node:http";

const b64url = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const USER = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: "qa@example.invalid", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z",
  factors: [{ id: "totp-factor", factor_type: "totp", status: "verified", friendly_name: "app" }, { id: "phone-factor", factor_type: "phone", status: "verified", friendly_name: "tel" }] };

/** Session cookie (name and value) that the Supabase browser/server clients read for http://127.0.0.1:<port>. */
export function sessionCookie() {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USER.id, role: "authenticated", aal: "aal1", exp, session_id: "s1" })}.signature`;
  const session = { access_token: jwt, refresh_token: "refresh", expires_in: 3600, expires_at: exp, token_type: "bearer", user: USER };
  return ["sb-127-auth-token", `base64-${b64url(session)}`];
}

export function startMockSupabase(port, behavior = {}) {
  const calls = [];
  const server = createServer(async (request, response) => {
    const cors = { "Access-Control-Allow-Origin": request.headers.origin ?? "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS", "Access-Control-Allow-Credentials": "true" };
    if (request.method === "OPTIONS") { response.writeHead(204, cors).end(); return; }
    let raw = ""; for await (const chunk of request) raw += chunk;
    const url = request.url ?? "";
    calls.push({ method: request.method, url });
    const json = (status, body) => { response.writeHead(status, { ...cors, "Content-Type": "application/json" }); response.end(JSON.stringify(body)); };
    const mocked = behavior.handle?.(request.method, new URL(url, "http://127.0.0.1"), raw ? JSON.parse(raw) : null);
    if (mocked) return json(mocked.status ?? 200, mocked.body);
    if (url.startsWith("/rest/v1/rpc/upload_session_info")) {
      const token = JSON.parse(raw || "{}").p_token ?? "";
      return json(200, token.startsWith("B") ? null : { session_id: "sess-1", store_name: "Loja Demonstração", expires_at: new Date(Date.now() + 3600_000).toISOString(), files: token.startsWith("C") ? [{ slot: "identity", created_at: new Date().toISOString() }] : [] });
    }
    if (url.startsWith("/auth/v1/user")) return json(200, USER);
    if (url.startsWith("/rest/v1/mfa_channel_choices")) return json(201, []);
    if (/\/auth\/v1\/factors\/[^/]+\/challenge/.test(url)) { if (behavior.challengeDelay) await new Promise((resolve) => setTimeout(resolve, behavior.challengeDelay)); return json(200, { id: "challenge-1", type: "phone", expires_at: Math.floor(Date.now() / 1000) + 300 }); }
    if (/\/auth\/v1\/factors\/[^/]+\/verify/.test(url)) return json(400, { code: "mfa_verification_failed", message: "invalid code" });
    return json(404, { message: "not mocked" });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ calls, close: () => server.close() })));
}
