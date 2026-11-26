// Realtime delivery: a store user subscribed to its notifications receives a new one within seconds.
import { randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const service = async (method, path, body, extra = {}) => {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json", ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); try { return t ? JSON.parse(t) : null; } catch { return t; }
};

console.log("\n## Tempo real");
try {
  const store = (await service("POST", "/rest/v1/stores", { name: `Loja Teste QA ${tag}`, slug: `loja-teste-qa-${tag}` }, { Prefer: "return=representation" }))[0];
  const email = `qa-loja-rt-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const user = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  await service("POST", "/rest/v1/user_memberships", { user_id: user.id, store_id: store.id, role: "store_admin", active: true }, { Prefer: "return=minimal" });
  const signedIn = await (await fetch(`${URL_}/auth/v1/token?grant_type=password`, { method: "POST", headers: { apikey: ANON, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) })).json();
  const session = await enrollQaMfa(async (method, path, { token, body }) => (await fetch(`${URL_}${path}`, {
    method, headers: { apikey: ANON, Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  })).json(), signedIn);

  const ws = new WebSocket(`${URL_.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${ANON}&vsn=1.0.0`);
  const opened = await new Promise((resolve) => { ws.onopen = () => resolve(true); ws.onerror = () => resolve(false); setTimeout(() => resolve(false), 8000); });
  check("conexão em tempo real abre pelo endereço público", opened);
  if (opened) {
    const messages = [];
    ws.onmessage = (event) => messages.push(JSON.parse(String(event.data)));
    ws.send(JSON.stringify({ topic: `realtime:qa-${tag}`, event: "phx_join", ref: "1", payload: { config: { postgres_changes: [{ event: "INSERT", schema: "public", table: "user_notifications", filter: `user_id=eq.${user.id}` }] }, access_token: session.access_token } }));
    const joined = await new Promise((resolve) => { const started = Date.now(); const timer = setInterval(() => { const reply = messages.find((m) => m.event === "phx_reply" && m.ref === "1"); if (reply || Date.now() - started > 8000) { clearInterval(timer); resolve(reply?.payload?.status === "ok"); } }, 100); });
    check("inscrição nas notificações do usuário aceita", joined);
    // A cold tenant needs a few seconds before postgres_changes is live: wait for its "Subscribed" system message.
    const ready = await new Promise((resolve) => { const started = Date.now(); const timer = setInterval(() => { const hit = messages.find((m) => m.event === "system" && m.payload?.extension === "postgres_changes"); if (hit || Date.now() - started > 20000) { clearInterval(timer); resolve(hit?.payload?.status === "ok"); } }, 100); });
    check("assinatura do banco confirmada", ready);
    const started = Date.now();
    await service("POST", "/rest/v1/user_notifications", { user_id: user.id, store_id: store.id, event_type: "upload.received", details: { slot: "identity" } }, { Prefer: "return=minimal" });
    const delivered = await new Promise((resolve) => { const timer = setInterval(() => { const hit = messages.find((m) => m.event === "postgres_changes"); if (hit || Date.now() - started > 10000) { clearInterval(timer); resolve(hit ? Date.now() - started : null); } }, 100); });
    check("notificação chega em tempo real", delivered !== null, "não chegou em 10 s");
    if (delivered !== null) console.log(`   entregue em ${delivered} ms`);
    ws.close();
  }
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
