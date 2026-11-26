// Store panel features: staff visibility (RLS), saved products, CPF lookup, self-service form, messages,
// team performance, receivables, portfolio health, repurchase list, counter acceptance and cancellation
// guards, and every new page. QA data only (loja-teste-qa-*, qa-*@example.com), removed by cleanup.sql.
import { randomUUID, randomBytes } from "node:crypto";
import { formatCpf, freshCpf } from "./_ids.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
// Fresh documents per run (tests/e2e/_ids.mjs): fixed numbers collide with earlier runs and real stores.
const QA_CPF = freshCpf(), QA_CPF2 = freshCpf(), FICHA_CPF = freshCpf();
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
const get = (s, p) => call("GET", `/rest/v1/${p}`, { token: s.access_token });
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
async function page(host, path, s) {
  const r = await fetch(`${host}${path}`, { headers: s ? { cookie: cookie(s) } : {} });
  const text = await r.text();
  return { status: r.status, text, broken: text.includes("Não foi possível carregar esta tela"), redirected: r.redirected || /http-equiv="refresh"/.test(text) };
}

console.log("\n## Painel da loja: novas funções");
try {
  const admin = await makeOperator("admin9", "admin"), finance = await makeOperator("fin9", "finance");
  const A = admin.session;
  const slug = `loja-teste-qa-${tag}`;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: slug })).data;
  const owner = await makeUser("dono9"), staff = await makeUser("func9");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: staff.id, p_store_id: storeId, p_role: "store_staff" });
  const SA = owner.session, S = staff.session;

  const newApp = async (session, userId, name, cpf) => {
    const customer = (await call("POST", "/rest/v1/customers", { token: session.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: userId, full_name: name, cpf, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${cpf}@teste.invalid` } })).data?.[0];
    const app = (await call("POST", "/rest/v1/applications", { token: session.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: userId, customer_id: customer?.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data?.[0];
    return { customer, app };
  };
  const mine = await newApp(SA, owner.id, "Cliente do Dono QA", QA_CPF);
  const theirs = await newApp(S, staff.id, "Cliente do Funcionario QA", QA_CPF2);
  check("loja cria clientes e solicitações", Boolean(mine.app?.id && theirs.app?.id));

  // 6. Staff visibility
  const count = async (session, table) => ((await get(session, `${table}?select=id`)).data ?? []).length;
  check("funcionário vê tudo por padrão", await count(S, "applications") === 2);
  check("funcionário não muda a permissão", !(await rpc(S, "set_staff_visibility", { p_own_only: true })).ok);
  check("responsável restringe a visão", (await rpc(SA, "set_staff_visibility", { p_own_only: true })).ok);
  check("funcionário passa a ver só a própria solicitação", await count(S, "applications") === 1);
  check("funcionário vê só o próprio cliente", await count(S, "customers") === 1);
  check("responsável continua vendo tudo", await count(SA, "applications") === 2);
  check("funcionário não conversa na solicitação de outro", !(await rpc(S, "post_application_message", { p_application_id: mine.app.id, p_body: "oi" })).ok);
  await rpc(SA, "set_staff_visibility", { p_own_only: false });
  check("visão liberada de novo", await count(S, "applications") === 2);

  // 3. Products
  const product = await call("POST", "/rest/v1/store_products", { token: SA.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, name: "Óculos QA", price_cents: 120000, entry_cents: 20000, installment_count: 4 } });
  check("responsável cadastra produto", product.ok && product.data?.[0]?.id);
  check("funcionário não cadastra produto", !(await call("POST", "/rest/v1/store_products", { token: S.access_token, body: { store_id: storeId, created_by: staff.id, name: "X", price_cents: 100 } })).ok);
  check("funcionário vê os produtos", await count(S, "store_products") === 1);
  check("entrada maior que o preço recusada", !(await call("POST", "/rest/v1/store_products", { token: SA.access_token, body: { store_id: storeId, created_by: owner.id, name: "Y", price_cents: 100, entry_cents: 200 } })).ok);

  // 1. CPF lookup
  const lookup = (await rpc(S, "store_cpf_lookup", { p_cpf: QA_CPF })).data;
  check("consulta de CPF reconhece o cliente", lookup?.known === true && lookup?.customer_id === mine.customer.id);
  check("consulta recusa CPF inválido", (await rpc(S, "store_cpf_lookup", { p_cpf: "12345678900" })).data?.error === "invalid_cpf");
  check("consulta exige login de loja", !(await call("POST", "/rest/v1/rpc/store_cpf_lookup", { body: { p_cpf: QA_CPF } })).ok);

  // 2 / 10. Public page and self-service form
  check("página pública da loja", (await call("POST", "/rest/v1/rpc/public_store_page", { body: { p_slug: slug } })).data?.name === `Loja Teste QA ${tag}`);
  const form = await fetch(`${STORE_HOST}/api/ficha/${slug}`, { method: "POST", headers: { Origin: STORE_HOST, "Content-Type": "application/json" }, body: JSON.stringify({ full_name: "Pedro Ficha QA", cpf: formatCpf(FICHA_CPF), phone: "(11) 98888-7777", product: "Lente", amount: "500,00", consent: true }) });
  const formBody = await form.json().catch(() => ({}));
  check("cliente envia a ficha online", form.ok && /\/enviar\/[A-Za-z0-9_-]{43}$/.test(formBody.upload_url ?? ""), `HTTP ${form.status}`);
  check("ficha sem autorização recusada", !(await fetch(`${STORE_HOST}/api/ficha/${slug}`, { method: "POST", headers: { Origin: STORE_HOST, "Content-Type": "application/json" }, body: JSON.stringify({ full_name: "Pedro Ficha QA", cpf: formatCpf(FICHA_CPF), phone: "11988887777", consent: false }) })).ok);
  const anonForms = await call("GET", "/rest/v1/pre_applications?select=id");
  check("anônimo não lê as fichas", !anonForms.ok || empty(anonForms), `HTTP ${anonForms.status}`);
  const forms = (await get(S, "pre_applications?select=id,amount_cents,status")).data ?? [];
  check("loja recebe a ficha com o valor em centavos", forms.length === 1 && Number(forms[0].amount_cents) === 50000);
  check("loja recebe aviso da ficha", ((await get(S, "user_notifications?select=event_type&event_type=eq.pre_application.received")).data ?? []).length === 1);
  if (forms[0]) check("loja descarta a ficha", (await rpc(S, "set_pre_application_status", { p_id: forms[0].id, p_status: "discarded" })).ok);
  if (formBody.upload_url) {
    const uploadPage = await fetch(formBody.upload_url);
    check("link de fotos da ficha abre", uploadPage.ok && (await uploadPage.text()).includes("Enviar documentos"));
  }

  // 12. Messages
  check("loja escreve ao analista", (await rpc(S, "post_application_message", { p_application_id: theirs.app.id, p_body: "Cliente pode levar hoje?" })).ok);
  check("analista responde", (await rpc(A, "post_application_message", { p_application_id: theirs.app.id, p_body: "Sim, assim que aprovar." })).ok);
  check("mensagens visíveis para a loja", ((await get(S, `application_messages?select=author_side&application_id=eq.${theirs.app.id}`)).data ?? []).length === 2);
  check("loja é avisada da resposta", ((await get(S, "user_notifications?select=id&event_type=eq.application.message")).data ?? []).length >= 1);
  check("mensagem vazia recusada", !(await rpc(S, "post_application_message", { p_application_id: theirs.app.id, p_body: "  " })).ok);

  // 5, 7, 8, 9. Reports
  check("desempenho por vendedor (responsável)", ((await rpc(SA, "store_team_performance", { p_from: day(-30), p_to: day() })).data ?? []).length === 2);
  check("desempenho negado ao funcionário", !(await rpc(S, "store_team_performance", { p_from: day(-30), p_to: day() })).ok);
  check("calendário de recebíveis", (await rpc(S, "store_receivables_calendar", {})).ok);
  const health = (await rpc(S, "store_portfolio_health", { p_days: 30 })).data;
  check("saúde da carteira com dois períodos", Array.isArray(health?.periods) && health.periods.length === 2);
  check("clientes para nova compra", (await rpc(S, "store_repurchase_candidates", {})).ok);

  // 4 / 11. Guards without a sale
  check("aceite no balcão exige PDF íntegro", (await rpc(S, "store_counter_accept_contract_with_evidence", { p_sale_id: randomUUID(), p_full_name: "x", p_sha256: "a".repeat(64), p_accepted: true, p_accepted_at: new Date().toISOString(), p_pdf_sha256: "a".repeat(64), p_pdf_path: `${randomUUID()}/${randomUUID()}.pdf`, p_ip: "", p_user_agent: "QA" })).data === "invalid_evidence");
  check("pedido de cancelamento de venda inexistente recusado", !(await rpc(S, "request_sale_cancellation", { p_sale_id: randomUUID(), p_kind: "cancelamento", p_reason: "teste de motivo" })).ok);
  check("loja não decide cancelamento", !(await rpc(S, "decide_sale_cancellation", { p_id: randomUUID(), p_approve: true, p_note: "" })).ok);

  // Pages
  for (const path of ["/loja", "/loja/fichas", "/loja/consulta", "/loja/produtos", "/loja/repasses", "/loja/relatorios", "/loja/recompra", "/loja/divulgacao", "/loja/equipe", "/loja/desempenho", `/loja/solicitacoes/${theirs.app.id}`, "/loja/solicitacoes/nova"]) {
    const r = await page(STORE_HOST, path, path === "/loja/desempenho" || path === "/loja/equipe" ? SA : S);
    check(`página ${path}`, r.status === 200 && !r.broken && !r.redirected, `HTTP ${r.status}${r.broken ? " quebrada" : ""}${r.redirected ? " redirecionou" : ""}`);
  }
  const csv = await fetch(`${STORE_HOST}/loja/recebiveis/exportar`, { headers: { cookie: cookie(S) } });
  check("CSV de recebíveis", csv.ok && (await csv.text()).includes("Mês;Situação"));
  const publicPage = await page(STORE_HOST, `/ficha/${slug}`);
  check("ficha pública abre sem login", publicPage.status === 200 && publicPage.text.includes("Enviar ficha"));
  check("ficha de loja inexistente dá 404", (await page(STORE_HOST, "/ficha/loja-que-nao-existe-qa")).status === 404);
  const cancelPage = await page(ADMIN_HOST, "/operador/cancelamentos", finance.session);
  check("página de cancelamentos do operador", cancelPage.status === 200 && !cancelPage.broken && !cancelPage.redirected);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
function empty(r) { return r.ok && Array.isArray(r.data) && r.data.length === 0; }
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
