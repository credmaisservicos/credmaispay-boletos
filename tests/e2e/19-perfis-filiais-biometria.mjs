// Staff profiles (vendedor, caixa), branches (switch between linked stores) and customer passkey endpoints.
// QA data only (cleanup.sql). The demo customer's session is created directly and logged out at the end.
import { createHash, randomBytes, randomUUID } from "node:crypto";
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
const post = (s, table, body) => call("POST", `/rest/v1/${table}`, { token: s.access_token, body, headers: { Prefer: "return=representation" } });
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function makeUser(label) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  const login = async () => (await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } })).data;
  return { id: c.data.id, email, session: await login(), login };
}
const makeCpf = () => {
  const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const digit = (numbers) => { const sum = numbers.reduce((total, value, index) => total + value * (numbers.length + 1 - index), 0); const rest = (sum * 10) % 11; return rest === 10 ? 0 : rest; };
  const first = digit(base); const second = digit([...base, first]);
  return [...base, first, second].join("");
};
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const status = async (host, path, s) => (await fetch(`${host}${path}`, { headers: { cookie: cookie(s) }, redirect: "manual" })).status;
// A redirect thrown while the page streams arrives as 200 with a meta refresh to the target.
const redirected = async (host, path, s, target) => { const r = await fetch(`${host}${path}`, { headers: { cookie: cookie(s) }, redirect: "manual" }); if (r.status === 307) return (r.headers.get("location") ?? "").includes(target); const text = r.status === 200 ? await r.text() : ""; return /http-equiv="refresh"/.test(text) && text.includes(target); };
const newApp = (s, storeId, userId, customerId) => post(s, "applications", { store_id: storeId, created_by: userId, customer_id: customerId, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() });

console.log("\n## Perfis, filiais e biometria");
let token = null;
try {
  const admin = await makeUser("admin19");
  await service("POST", "/rest/v1/user_memberships", { user_id: admin.id, role: "operator", operator_role: "admin", active: true }, { Prefer: "return=minimal" });
  admin.session = await enrollQaMfa(call, admin.session);
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const branchId = (await rpc(A, "create_store", { p_name: `Loja Teste QA Filial ${tag}`, p_slug: `loja-teste-qa-f-${tag}` })).data;
  const owner = await makeUser("dono19"), seller = await makeUser("vendedor19"), cashier = await makeUser("caixa19");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: seller.id, p_store_id: storeId, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: cashier.id, p_store_id: storeId, p_role: "store_staff" });
  const S = owner.session;

  // Profiles
  check("responsável define perfil vendedor", (await rpc(S, "set_store_staff_profile", { p_user_id: seller.id, p_profile: "vendedor" })).ok);
  check("responsável define perfil caixa", (await rpc(S, "set_store_staff_profile", { p_user_id: cashier.id, p_profile: "caixa" })).ok);
  check("funcionário não muda perfil", !(await rpc(seller.session, "set_store_staff_profile", { p_user_id: cashier.id, p_profile: "gerente" })).ok);
  check("perfil inválido recusado", !(await rpc(S, "set_store_staff_profile", { p_user_id: seller.id, p_profile: "dono" })).ok);
  const customer = (await post(S, "customers", { store_id: storeId, created_by: owner.id, full_name: "Cliente Perfis QA", cpf: makeCpf(), birth_date: "1990-05-10", phone: "11999990000", email: `c-${tag}@teste.invalid` })).data?.[0];
  check("vendedor abre solicitação", (await newApp(seller.session, storeId, seller.id, customer?.id)).ok);
  check("caixa não abre solicitação", !(await newApp(cashier.session, storeId, cashier.id, customer?.id)).ok);
  const payout = await service("POST", "/rest/v1/store_payouts", { store_id: storeId, amount_cents: 1000, source: "manual", status: "pending" }, { Prefer: "return=representation" });
  if (payout.ok) {
    check("caixa vê repasses", ((await call("GET", `/rest/v1/store_payouts?store_id=eq.${storeId}&select=id`, { token: cashier.session.access_token })).data ?? []).length === 1);
    check("vendedor não vê repasses", ((await call("GET", `/rest/v1/store_payouts?store_id=eq.${storeId}&select=id`, { token: seller.session.access_token })).data ?? []).length === 0);
  }
  check("vendedor barrado em /loja/repasses", await redirected(STORE_HOST, "/loja/repasses", seller.session, "permissao=1"));
  check("vendedor barrado no OFX", (await status(STORE_HOST, "/loja/repasses/ofx", seller.session)) === 403);
  check("caixa barrado em nova solicitação", await redirected(STORE_HOST, "/loja/solicitacoes/nova", cashier.session, "permissao=1"));
  check("caixa abre /loja/repasses", !(await redirected(STORE_HOST, "/loja/repasses", cashier.session, "permissao=1")) && (await status(STORE_HOST, "/loja/repasses", cashier.session)) === 200);
  check("responsável abre a equipe", (await status(STORE_HOST, "/loja/equipe", S)) === 200);

  // Branches
  check("loja não libera filial", !(await rpc(S, "grant_branch_access", { p_email: owner.email, p_store_id: branchId, p_role: "store_admin" })).ok);
  check("operador libera filial", (await rpc(A, "grant_branch_access", { p_email: owner.email, p_store_id: branchId, p_role: "store_admin" })).data === "ok");
  check("operador vê acessos da filial", ((await rpc(A, "branch_links_for_store", { p_store_id: branchId })).data ?? []).some((row) => row.user_id === owner.id));
  check("dono vê as duas unidades", ((await rpc(S, "my_units", {})).data ?? []).length === 2);
  // The unit is explicit per request (header x-active-store); the membership never changes.
  const asUnit = (unit, method, path, body) => call(method, path, { token: S.access_token, body, headers: { "x-active-store": unit } });
  check("unidade sem acesso não é aceita", (await asUnit(randomUUID(), "POST", "/rest/v1/rpc/current_unit", {})).data?.[0]?.store_id === null);
  check("dono usa a filial pela requisição", (await asUnit(branchId, "POST", "/rest/v1/rpc/current_unit", {})).data?.[0]?.store_id === branchId);
  const after = (await call("GET", `/rest/v1/user_memberships?user_id=eq.${owner.id}&select=store_id`, { token: S.access_token })).data?.[0];
  check("a primeira unidade do dono não muda", after?.store_id === storeId);
  check("na filial não vê clientes da matriz", ((await asUnit(branchId, "GET", `/rest/v1/customers?id=eq.${customer?.id}&select=id`)).data ?? []).length === 0);
  check("na matriz vê os clientes", ((await asUnit(storeId, "GET", `/rest/v1/customers?id=eq.${customer?.id}&select=id`)).data ?? []).length === 1);
  check("não remove a primeira unidade", (await rpc(A, "revoke_branch_access", { p_user_id: owner.id, p_store_id: storeId })).data === "active_store");
  check("operador remove a filial", (await rpc(A, "revoke_branch_access", { p_user_id: owner.id, p_store_id: branchId })).data === "ok");
  check("página /loja/conta", (await status(STORE_HOST, "/loja/conta", S)) === 200);
  check("página /operador/lojas/[id]", (await status(ADMIN_HOST, `/operador/lojas/${branchId}`, A)) === 200);

  // Passkeys (endpoints; the browser ceremony itself needs a real authenticator)
  const loginOptions = await (await fetch(`${STORE_HOST}/api/cliente/biometria`, { cache: "no-store" })).json();
  check("opções de entrada com biometria", typeof loginOptions.challenge === "string" && loginOptions.rpId === process.env.STORE_HOST && loginOptions.userVerification === "required");
  const fake = await fetch(`${STORE_HOST}/api/cliente/biometria`, { method: "POST", headers: { Origin: STORE_HOST, "Content-Type": "application/json" }, body: JSON.stringify({ response: { id: "AAAAAAAAAAAAAAAAAAAAAA", rawId: "AAAAAAAAAAAAAAAAAAAAAA", type: "public-key", response: { clientDataJSON: Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: loginOptions.challenge, origin: STORE_HOST })).toString("base64url"), authenticatorData: "AA", signature: "AA" }, clientExtensionResults: {} } }) });
  check("credencial desconhecida não entra", fake.status === 401 && !fake.headers.get("set-cookie"));
  check("cadastro de biometria exige sessão", (await fetch(`${STORE_HOST}/api/cliente/biometria/registro`, { cache: "no-store" })).status === 401);
  check("anônimo não lê chaves", !(await call("POST", "/rest/v1/rpc/passkey_lookup", { body: { p_credential_id: "AAAAAAAAAAAAAAAAAAAAAA" } })).ok);
  check("anônimo não abre sessão por chave", !(await call("POST", "/rest/v1/rpc/passkey_login", { body: { p_credential_id: "x", p_challenge: "x", p_counter: 1, p_token_hash: "x", p_user_agent: "x" } })).ok);
  token = randomBytes(32).toString("base64url");
  await service("POST", "/rest/v1/customer_sessions", { cpf: "39053344705", token_hash: createHash("sha256").update(token).digest("hex"), user_agent: "qa", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { Prefer: "return=minimal" });
  const regOptions = await (await fetch(`${STORE_HOST}/api/cliente/biometria/registro`, { headers: { cookie: `__Host-cmp_cliente=${token}` }, cache: "no-store" })).json();
  check("opções de cadastro de biometria", typeof regOptions.challenge === "string" && regOptions.authenticatorSelection?.residentKey === "required" && !String(regOptions.user?.name).includes("39053344705"));
  check("lista de aparelhos com biometria", Array.isArray((await call("POST", "/rest/v1/rpc/customer_passkeys_list", { body: { p_token: token } })).data));
  check("tela de segurança do cliente", (await fetch(`${STORE_HOST}/cliente/seguranca`, { headers: { cookie: `__Host-cmp_cliente=${token}` }, redirect: "manual" })).status === 200);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
} finally {
  if (token) await call("POST", "/rest/v1/rpc/customer_logout", { body: { p_token: token } });
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
