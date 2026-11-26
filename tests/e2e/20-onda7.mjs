// Wave 7: store today widgets, contract filter, customer segments and masking; operator customer CSV (admins only),
// support report, provision estimate, segment comparison; customer calendar, paid-off section, help, nada consta.
// QA data only (cleanup.sql). The demo customer's session is created directly and logged out at the end.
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
  const session = (await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } })).data;
  return { id: c.data.id, email, session };
}
const makeCpf = () => {
  const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const digit = (numbers) => { const sum = numbers.reduce((total, value, index) => total + value * (numbers.length + 1 - index), 0); const rest = (sum * 10) % 11; return rest === 10 ? 0 : rest; };
  const first = digit(base); const second = digit([...base, first]);
  return [...base, first, second].join("");
};
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (host, path, s) => { const r = await fetch(`${host}${path}`, { headers: { cookie: cookie(s) }, redirect: "manual" }); return { status: r.status, type: r.headers.get("content-type") ?? "", text: await r.text() }; };

console.log("\n## Onda 7");
let token = null;
try {
  const admin = await makeUser("admin20"), analyst = await makeUser("analista20");
  await service("POST", "/rest/v1/user_memberships", { user_id: admin.id, role: "operator", operator_role: "admin", active: true }, { Prefer: "return=minimal" });
  admin.session = await enrollQaMfa(call, admin.session);
  await service("POST", "/rest/v1/user_memberships", { user_id: analyst.id, role: "operator", operator_role: "analyst", active: true }, { Prefer: "return=minimal" });
  analyst.session = await enrollQaMfa(call, analyst.session);
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const owner = await makeUser("dono20");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  const S = owner.session;
  const cpf = makeCpf();
  await call("POST", "/rest/v1/customers", { token: S.access_token, body: { store_id: storeId, created_by: owner.id, full_name: "Cliente Onda7 QA", cpf, birth_date: "1990-05-10", phone: "11987654321", email: `c-${tag}@teste.invalid`, neighborhood: "Centro" }, headers: { Prefer: "return=minimal" } });

  // Store panel
  const home = await page(STORE_HOST, "/loja", S);
  check("loja: cartões de hoje", home.status === 200 && home.text.includes("Solicitações enviadas hoje"));
  check("loja: filtro aguardando aceite", (await page(STORE_HOST, "/loja/solicitacoes?filtro=contrato", S)).status === 200);
  const list = await page(STORE_HOST, "/loja/clientes", S);
  const formatted = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
  check("loja: CPF mascarado na lista", list.status === 200 && list.text.includes(`***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`) && !list.text.includes(formatted));
  check("loja: telefone mascarado na lista", list.text.includes("(11) *****-4321"));
  check("loja: filtros por valor e bairro", (await page(STORE_HOST, "/loja/clientes?valor=100&bairro=centro", S)).status === 200);
  check("loja: tempo médio de preenchimento", (await page(STORE_HOST, "/loja/relatorios", S)).status === 200);

  // Operator panel
  const customers = await page(ADMIN_HOST, "/operador/clientes", A);
  check("operador: botão exportar para admin", customers.status === 200 && customers.text.includes("Exportar CSV"));
  const csv = await page(ADMIN_HOST, "/operador/clientes/csv", A);
  check("operador: CSV de clientes", csv.status === 200 && csv.type.includes("text/csv") && csv.text.includes("Bom pagador"));
  check("operador: analista sem botão exportar", !(await page(ADMIN_HOST, "/operador/clientes", analyst.session)).text.includes("Exportar CSV"));
  check("operador: analista barrado no CSV", (await page(ADMIN_HOST, "/operador/clientes/csv", analyst.session)).status === 403);
  check("loja barrada no CSV do operador", (await page(ADMIN_HOST, "/operador/clientes/csv", S)).status === 403);
  check("operador: filtros aniversariantes e bons pagadores", (await page(ADMIN_HOST, "/operador/clientes?filtro=aniversariantes", A)).status === 200 && (await page(ADMIN_HOST, "/operador/clientes?filtro=bons", A)).status === 200);
  check("operador: provisão estimada", (await page(ADMIN_HOST, "/operador/relatorios", A)).text.includes("Provisão para devedores duvidosos"));
  check("operador: relatório de atendimentos", (await page(ADMIN_HOST, "/operador/relatorios/atendimentos", A)).status === 200);
  check("operador: comparativo por segmento", (await page(ADMIN_HOST, "/operador/saude-lojas", A)).text.includes("Comparativo por segmento"));

  // Customer app (demo customer)
  token = randomBytes(32).toString("base64url");
  await service("POST", "/rest/v1/customer_sessions", { cpf: "39053344705", token_hash: createHash("sha256").update(token).digest("hex"), user_agent: "qa", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { Prefer: "return=minimal" });
  const app = async (path) => { const r = await fetch(`${STORE_HOST}${path}`, { headers: { cookie: `__Host-cmp_cliente=${token}` }, redirect: "manual" }); return { status: r.status, type: r.headers.get("content-type") ?? "", text: await r.text() }; };
  check("cliente: calendário de vencimentos", (await app("/cliente/pagamentos")).text.includes("Calendário completo de vencimentos"));
  check("cliente: compras abre", (await app("/cliente/compras")).status === 200);
  check("cliente: link oficial na ajuda", (await app("/cliente/ajuda")).text.includes("Como reconhecer o link oficial"));
  check("cliente: documentos abre", (await app("/cliente/documentos")).status === 200);
  const nada = await app("/api/cliente/documento?tipo=nada-consta");
  check("cliente: nada consta só sem pendências", nada.status === 409 || (nada.status === 200 && nada.type.includes("pdf")), `status ${nada.status}`);
  check("nada consta exige sessão", (await fetch(`${STORE_HOST}/api/cliente/documento?tipo=nada-consta`, { redirect: "manual" })).status !== 200);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
} finally {
  if (token) await call("POST", "/rest/v1/rpc/customer_logout", { body: { p_token: token } });
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
