// Wave 4: store benchmarks, operator cash forecast and goal, OFX, pending contracts, store export,
// customer barcode/payoff pages. QA data only (cleanup.sql); demo customer session logged out at the end.
import { createHash, randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
async function makeUser(label) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  const l = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: l.data };
}
async function makeOperator(label, role) {
  const u = await makeUser(label);
  await service("POST", "/rest/v1/user_memberships", { user_id: u.id, role: "operator", operator_role: role, active: true }, { Prefer: "return=minimal" });
  u.session = await enrollQaMfa(call, u.session);
  return u;
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const okPage = async (host, path, headers) => { const r = await fetch(`${host}${path}`, { headers, redirect: "manual" }); const text = r.status === 200 ? await r.text() : ""; return r.status === 200 && !text.includes("Não foi possível carregar esta tela") && !/http-equiv="refresh"/.test(text); };

console.log("\n## Onda 4 de melhorias");
try {
  const admin = await makeOperator("admin15", "admin"), analyst = await makeOperator("analista15", "analyst");
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const owner = await makeUser("dono15");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  const S = owner.session;

  const bench = (await rpc(S, "store_benchmarks", {})).data;
  check("comparação com o segmento", bench && "segment_ticket_cents" in bench && "approvals_expiring" in bench);
  const operatorBench = await rpc(A, "store_benchmarks", {});
  // Outside a store with the finance and sales reads, the comparison returns nothing (no error, no data).
  check("operador não usa comparação de loja", !operatorBench.ok || operatorBench.data === null, JSON.stringify(operatorBench.data)?.slice(0, 80));
  check("fluxo de caixa projetado (12 meses)", ((await rpc(A, "operator_cash_forecast", {})).data ?? []).length === 12);
  check("loja não vê fluxo de caixa", !(await rpc(S, "operator_cash_forecast", {})).ok);
  const before = (await call("GET", "/rest/v1/platform_settings?select=operation_goal_cents", { key: SECRET, token: SECRET })).data?.[0]?.operation_goal_cents ?? null;
  check("administrador define meta da operação", (await rpc(A, "set_operation_goal", { p_cents: 1234500 })).ok);
  check("analista não define meta", !(await rpc(analyst.session, "set_operation_goal", { p_cents: 1 })).ok);
  await rpc(A, "set_operation_goal", { p_cents: before ?? 0 });

  const ofx = await fetch(`${STORE_HOST}/loja/repasses/ofx`, { headers: { cookie: cookie(S) } });
  check("repasses em OFX", ofx.ok && (await ofx.text()).startsWith("OFXHEADER"));
  const csv = await fetch(`${ADMIN_HOST}/operador/exportar-lojas`, { headers: { cookie: cookie(A) } });
  check("exportação das lojas", csv.ok && (await csv.text()).includes("Razão social"));
  check("loja não exporta lojas", (await fetch(`${ADMIN_HOST}/operador/exportar-lojas`, { headers: { cookie: cookie(S) } })).status === 403);
  for (const path of ["/loja", "/loja/relatorios", "/loja/repasses", "/loja/solicitacoes/nova"]) check(`página ${path}`, await okPage(STORE_HOST, path, { cookie: cookie(S) }));
  for (const path of ["/operador/fechamento", "/operador/indicadores", "/operador/contratos", "/operador/lojas"]) check(`página ${path}`, await okPage(ADMIN_HOST, path, { cookie: cookie(A) }));

  const token = randomBytes(32).toString("base64url");
  await service("POST", "/rest/v1/customer_sessions", { cpf: "39053344705", token_hash: createHash("sha256").update(token).digest("hex"), user_agent: "qa", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { Prefer: "return=minimal" });
  for (const path of ["/cliente/inicio", "/cliente/financas"]) check(`app do cliente ${path}`, await okPage(STORE_HOST, path, { cookie: `__Host-cmp_cliente=${token}` }));
  await call("POST", "/rest/v1/rpc/customer_logout", { body: { p_token: token } });
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
