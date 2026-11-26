// Wave 5: customer reference contacts, customer announcements, contact preferences, invalid contacts,
// store goals for the operator, pages. QA data only (cleanup.sql); the demo customer's preferences are restored.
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
const post = (s, table, body) => call("POST", `/rest/v1/${table}`, { token: s.access_token, body, headers: { Prefer: "return=representation" } });
const get = (s, path) => call("GET", `/rest/v1/${path}`, { token: s.access_token });
const anonRpc = (n, a) => call("POST", `/rest/v1/rpc/${n}`, { body: a });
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
const makeCpf = () => {
  const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const digit = (numbers) => { const sum = numbers.reduce((total, value, index) => total + value * (numbers.length + 1 - index), 0); const rest = (sum * 10) % 11; return rest === 10 ? 0 : rest; };
  const first = digit(base); const second = digit([...base, first]);
  return [...base, first, second].join("");
};
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const okPage = async (host, path, headers) => { let r = await fetch(`${host}${path}`, { headers, redirect: "manual" }); const loc = r.headers.get("location") ?? ""; if (r.status === 307 && loc.includes("/operador/cpf/r/")) r = await fetch(new URL(loc, host), { headers, redirect: "manual" }); const text = r.status === 200 ? await r.text() : ""; return r.status === 200 && !text.includes("Não foi possível carregar esta tela") && !/http-equiv="refresh"/.test(text); };

console.log("\n## Onda 5 de melhorias");
const DEMO = "39053344705";
let token = null, prefsBefore = null;
try {
  const admin = await makeOperator("admin16", "admin"), analyst = await makeOperator("analista16", "analyst");
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const otherId = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  const owner = await makeUser("dono16"), other = await makeUser("outra16");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: other.id, p_store_id: otherId, p_role: "store_admin" });
  other.session = await enrollQaMfa(call, other.session);
  const S = owner.session, O = other.session;
  const customer = (await post(S, "customers", { store_id: storeId, created_by: owner.id, full_name: "Cliente Onda Cinco QA", cpf: makeCpf(), birth_date: "1990-05-10", phone: "1199999000", email: `sem-email+${tag}@cliente.invalid` })).data?.[0];
  check("cliente de teste criado", Boolean(customer?.id));

  // Reference contacts
  const ref = await post(S, "customer_references", { store_id: storeId, customer_id: customer.id, name: "Maria Referência", phone: "11988887777", relation: "familiar", created_by: owner.id });
  check("loja anota contato de referência", ref.ok && Boolean(ref.data?.[0]?.id), JSON.stringify(ref.data));
  check("telefone inválido recusado", !(await post(S, "customer_references", { store_id: storeId, customer_id: customer.id, name: "X Y", phone: "123", relation: "amigo", created_by: owner.id })).ok);
  check("outra loja não anota no cliente alheio", !(await post(O, "customer_references", { store_id: otherId, customer_id: customer.id, name: "Intrusa", phone: "11988887777", relation: "amigo", created_by: other.id })).ok);
  check("outra loja não vê referências", ((await get(O, `customer_references?customer_id=eq.${customer.id}`)).data ?? []).length === 0);
  check("operador vê referências", ((await get(A, `customer_references?customer_id=eq.${customer.id}`)).data ?? []).length === 1);

  // Invalid contacts and store goals (operator only)
  const invalid = await rpc(A, "operator_invalid_contacts", {});
  check("operador lista contatos inválidos", invalid.ok && Array.isArray(invalid.data));
  check("loja não lista contatos inválidos", !(await rpc(S, "operator_invalid_contacts", {})).ok);
  const month = new Date().toISOString().slice(0, 7) + "-01";
  await post(S, "store_goals", { store_id: storeId, month, target_cents: 500000, created_by: owner.id });
  const goals = await rpc(A, "operator_store_goals", { p_month: null });
  check("operador vê meta da loja", goals.ok && (goals.data ?? []).some((row) => row.store_id === storeId && Number(row.target_cents) === 500000));
  check("loja não vê metas das outras", !(await rpc(S, "operator_store_goals", { p_month: null })).ok);

  // Customer announcements
  check("analista não publica aviso", !(await post(analyst.session, "customer_announcements", { title: "Aviso QA", body: "Texto de teste", created_by: analyst.id })).ok);
  check("loja não publica aviso", !(await post(S, "customer_announcements", { title: "Aviso QA", body: "Texto de teste", created_by: owner.id })).ok);
  const until = new Date(Date.now() + 120_000).toISOString();
  const ann = await post(A, "customer_announcements", { title: `Aviso QA ${tag}`, body: "Texto de teste automático", tone: "info", visible_until: until, created_by: admin.id });
  check("administrador publica aviso", ann.ok && Boolean(ann.data?.[0]?.id));
  check("loja não lê avisos pela tabela", ((await get(S, "customer_announcements?select=id")).data ?? []).length === 0);

  token = randomBytes(32).toString("base64url");
  await service("POST", "/rest/v1/customer_sessions", { cpf: DEMO, token_hash: createHash("sha256").update(token).digest("hex"), user_agent: "qa", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { Prefer: "return=minimal" });
  const list = (await anonRpc("customer_announcements_list", { p_token: token })).data ?? [];
  check("cliente vê o aviso no app", list.some((row) => row.title === `Aviso QA ${tag}`));
  check("aviso sem sessão não aparece", (await anonRpc("customer_announcements_list", { p_token: "invalido" })).data === null);

  // Contact preferences (demo customer, restored at the end)
  prefsBefore = (await anonRpc("customer_contact_prefs", { p_token: token })).data;
  check("cliente vê preferências de contato", Boolean(prefsBefore) && "whatsapp" in prefsBefore && "email" in prefsBefore);
  check("cliente desliga e-mail", (await anonRpc("customer_set_contact_pref", { p_token: token, p_channel: "email", p_allowed: false })).data === "ok");
  check("e-mail desligado", (await anonRpc("customer_contact_prefs", { p_token: token })).data?.email === false);
  check("canal geral não é do cliente", (await anonRpc("customer_set_contact_pref", { p_token: token, p_channel: "all", p_allowed: false })).data === "invalid");
  await anonRpc("customer_set_contact_pref", { p_token: token, p_channel: "email", p_allowed: prefsBefore.email });
  check("preferência restaurada", (await anonRpc("customer_contact_prefs", { p_token: token })).data?.email === prefsBefore.email);

  for (const path of ["/cliente/inicio", "/cliente/avisos", "/cliente/seguranca", "/cliente/mais"]) check(`app do cliente ${path}`, await okPage(STORE_HOST, path, { cookie: `__Host-cmp_cliente=${token}` }));
  check("página /loja/clientes/[id]", await okPage(STORE_HOST, `/loja/clientes/${customer.id}`, { cookie: cookie(S) }));
  for (const path of ["/operador/avisos-clientes", "/operador/contatos-invalidos", "/operador/saude-lojas", "/operador/respostas", "/operador/atendimentos", `/operador/cpf/${customer.cpf}`]) check(`página ${path.replace(customer.cpf, "[cpf]")}`, await okPage(ADMIN_HOST, path, { cookie: cookie(A) }));
  await call("DELETE", `/rest/v1/customer_announcements?id=eq.${ann.data?.[0]?.id}`, { token: A.access_token });
  check("aviso removido", ((await anonRpc("customer_announcements_list", { p_token: token })).data ?? []).every((row) => row.title !== `Aviso QA ${tag}`));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
} finally {
  if (prefsBefore && token) await anonRpc("customer_set_contact_pref", { p_token: token, p_channel: "email", p_allowed: prefsBefore.email });
  if (token) await anonRpc("customer_logout", { p_token: token });
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
