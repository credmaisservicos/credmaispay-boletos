// Response time guard: panel pages answer fast (server calls go over the internal network, one auth check per
// request). Best of 5 loads per page (the shared VPS load swings single loads), generous limit. QA data only (cleanup.sql).
import { randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const LIMIT_MS = 450;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const call = async (m, p, { key = ANON, token, body, headers = {} } = {}) => (await fetch(`${URL_}${p}`, { method: m, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, "Content-Type": "application/json", ...headers }, body: body && JSON.stringify(body) })).json().catch(() => null);
const svc = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
async function user(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await svc("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  await svc("POST", "/rest/v1/user_memberships", { user_id: c.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const session = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return ["operator", "store_admin"].includes(membership.role) ? enrollQaMfa(call, session) : session;
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
async function best(url, s) {
  const times = []; let ok = true;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now(); const r = await fetch(url, { headers: { cookie: cookie(s) } }); const text = await r.text();
    times.push(performance.now() - t0); ok &&= r.ok && !text.includes("Não foi possível carregar esta tela");
  }
  return { ms: Math.round(Math.min(...times)), ok };
}

console.log("\n## Velocidade");
try {
  const store = (await svc("POST", "/rest/v1/stores", { name: `Loja Teste QA ${tag}`, slug: `loja-teste-qa-vel-${tag}` }, { Prefer: "return=representation" }))[0];
  const op = await user("vel-op", { role: "operator", operator_role: "admin" });
  const sa = await user("vel-sa", { role: "store_admin", store_id: store.id });
  for (const [host, path, s] of [[ADMIN_HOST, "/operador/fila", op], [ADMIN_HOST, "/operador/caixa", op], [ADMIN_HOST, "/operador/ajuda", op], [STORE_HOST, "/loja", sa], [STORE_HOST, "/loja/solicitacoes", sa], [STORE_HOST, "/loja/historico", sa]]) {
    const r = await best(`${host}${path}`, s);
    check(`${path} abre sem erro`, r.ok);
    check(`${path} responde em até ${LIMIT_MS} ms`, r.ms <= LIMIT_MS, `${r.ms} ms`);
  }
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
