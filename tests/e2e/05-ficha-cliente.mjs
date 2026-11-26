// Full regression in production with QA data only (stores loja-teste-qa-*, users qa-*@example.com).
import { randomUUID, randomBytes } from "node:crypto";
import { manualWriteoff } from "./_manual-writeoff.mjs";
import { freshCpf } from "./_ids.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
// Fresh documents per run (tests/e2e/_ids.mjs): fixed numbers collide with earlier runs and real stores.
const QA_CPF = freshCpf();
const results = []; let failures = 0; let section = "";
const group = (name) => { section = name; results.push(`\n## ${name}`); };
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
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
  const text = (await r.text()).replace(/<!-- -->/g, "").replace(/ /g, " ").replace(/ /g, " ");
  return { status: r.status, text, headers: r.headers, broken: text.includes("Não foi possível carregar esta tela"), redirected: r.redirected || /http-equiv="refresh"/.test(text) };
}
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const months = [1, 2, 3].map((b) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - b); return d.toISOString().slice(0, 8) + "01"; });
const empty = (r) => r.ok && Array.isArray(r.data) && r.data.length === 0;

try {
  group("Ficha do cliente");
  const admin = await makeOperator("admin", "admin"); const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  const st = await makeUser("loja-admin"), stB = await makeUser("lojab");
  await rpc(A, "assign_store_membership", { p_user_id: st.id, p_store_id: storeId, p_role: "store_admin" });
  st.session = await enrollQaMfa(call, st.session);
  await rpc(A, "assign_store_membership", { p_user_id: stB.id, p_store_id: storeB, p_role: "store_admin" });
  stB.session = await enrollQaMfa(call, stB.session);
  const S = st.session, SB = stB.session;
  const up = async (appId, type, month) => { const path = `${storeId}/${appId}/${randomUUID()}.png`; const r = await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } }); if (!r.ok) throw new Error(`upload ${r.status} ${JSON.stringify(r.data)}`); return { document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month }; };
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001); the app uploads in sequence too.
  const upStatements = async (appId) => { const list = []; for (const month of months) list.push(await up(appId, "bank_statement", month)); return list; };
  const customer = (await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: st.id, full_name: "Joana da Silva QA", cpf: QA_CPF, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${QA_CPF}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } })).data[0];
  const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data[0];
  await rpc(S, "submit_application", { p_application_id: app.id, p_documents: [await up(app.id, "identity", null), await up(app.id, "address", null), ...(await upStatements(app.id)), await up(app.id, "payslip", null)] });
  await rpc(A, "start_application_review", { p_application_id: app.id });
  await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 90000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 300, p_valid_until: day(7) });
  const saleId = (await rpc(S, "complete_sale", { p_application_id: app.id, p_first_due_on: day(20) })).data;
  const inst = (await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=id&order=installment_number`)).data;
  await manualWriteoff(service, rpc, A, "installment", inst[0].id, { p_installment_id: inst[0].id, p_paid_on: day(0), p_note: "QA", p_received_cents: null });
  await service("PATCH", `/rest/v1/installments?id=eq.${inst[1].id}`, { due_on: day(-40) }, { Prefer: "return=minimal" });
  const storeFile = await page(STORE_HOST, `/loja/clientes/${customer.id}`, S);
  // The store file has tabs (?aba=): summary, purchases and history.
  const storePurchases = await page(STORE_HOST, `/loja/clientes/${customer.id}?aba=compras`, S);
  const storeHistory = await page(STORE_HOST, `/loja/clientes/${customer.id}?aba=historico`, S);
  check("ficha da loja mostra financeiro e histórico", storeFile.status === 200 && storeFile.text.includes("Comportamento de pagamento") && storeFile.text.includes("Inadimplente") && storePurchases.text.includes("Compras e parcelas") && storeHistory.text.includes("Parcela 1 paga"));
  check("outra loja não abre a ficha", (await page(STORE_HOST, `/loja/clientes/${customer.id}`, SB)).text.includes("Comportamento de pagamento") === false);
  const list = await page(ADMIN_HOST, "/operador/clientes?filtro=atraso", A);
  check("lista de clientes do operador mostra o cliente em atraso", list.status === 200 && list.text.includes("Joana da Silva QA"));
  const opFile = await page(ADMIN_HOST, `/operador/cpf/${QA_CPF}`, A);
  check("ficha do operador mostra financeiro, compras e limite", opFile.text.includes("Ficha do cliente") && opFile.text.includes("Compras e parcelas") && opFile.text.includes(`Loja Teste QA ${tag}`) && opFile.text.includes("Limite de crédito manual"));
  const form = await page(ADMIN_HOST, "/operador/lojas/nova", A);
  check("cadastro de loja consulta CNPJ na Receita", form.text.includes("consulta a Receita"));
} catch (error) {
  check(`execução (${section})`, false, error instanceof Error ? error.stack?.slice(0, 300) : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length - failures}/${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length} ok`);
