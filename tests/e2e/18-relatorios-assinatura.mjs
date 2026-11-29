// Report builder (CSV per base, operator only) and the store's counter signature upload rules. QA data only.
import { randomBytes, randomUUID } from "node:crypto";
import { freshCpf } from "./_ids.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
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
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
const day = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + offset * 86400000));

console.log("\n## Montar relatório e assinatura no balcão");
try {
  const admin = await makeUser("admin18");
  const membership = await service("POST", "/rest/v1/user_memberships", { user_id: admin.id, role: "operator", operator_role: "admin", active: true }, { Prefer: "return=minimal" });
  if (!membership.ok) throw new Error(`operator fixture: HTTP ${membership.status} ${JSON.stringify(membership.data).slice(0, 240)}`);
  const A = await enrollQaMfa(call, admin.session);
  const storeResult = await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` });
  const storeId = storeResult.data;
  if (!storeResult.ok || typeof storeId !== "string") throw new Error(`store fixture: HTTP ${storeResult.status} ${JSON.stringify(storeResult.data).slice(0, 240)}`);
  const owner = await makeUser("dono18");
  const assignment = await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  if (!assignment.ok) throw new Error(`store owner fixture: HTTP ${assignment.status} ${JSON.stringify(assignment.data).slice(0, 240)}`);
  const S = owner.session;
  const customerResult = await service("POST", "/rest/v1/customers", { store_id: storeId, created_by: owner.id, full_name: `Cliente QA Assinatura ${tag}`, cpf: freshCpf(), birth_date: "1990-05-05", phone: "11999990000", email: `assinatura-${tag}@teste.invalid` }, { Prefer: "return=representation" });
  const customer = customerResult.data?.[0];
  if (!customerResult.ok || !customer?.id) throw new Error(`customer fixture: HTTP ${customerResult.status} ${JSON.stringify(customerResult.data).slice(0, 240)}`);
  const applicationResult = await service("POST", "/rest/v1/applications", { store_id: storeId, created_by: owner.id, customer_id: customer.id, request_key: randomUUID(), status: "submitted", proposed_sale_amount_cents: 60000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 20000, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString(), submitted_at: new Date().toISOString() }, { Prefer: "return=representation" });
  const application = applicationResult.data?.[0];
  if (!applicationResult.ok || !application?.id) throw new Error(`application fixture: HTTP ${applicationResult.status} ${JSON.stringify(applicationResult.data).slice(0, 240)}`);
  const started = await rpc(A, "start_application_review", { p_application_id: application.id });
  if (!started.ok) throw new Error(`review start fixture: HTTP ${started.status} ${JSON.stringify(started.data).slice(0, 240)}`);
  const reviewed = await rpc(A, "review_application", { p_application_id: application.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 60000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 0, p_valid_until: day(7) });
  if (!reviewed.ok) throw new Error(`approval fixture: HTTP ${reviewed.status} ${JSON.stringify(reviewed.data).slice(0, 240)}`);
  const template = await rpc(A, "save_contract_template", { p_body: "QA MODELO {{cliente}} CPF {{cpf}} valor {{valor_venda}} em {{parcelas}}x. Vencimentos: {{vencimentos}}. Total a prazo {{total_a_prazo}}. Multa {{multa}}, juros {{juros}}, CET {{cet_anual}}. Credora {{credora}} ({{documento_credora}})." });
  if (!template.ok) throw new Error(`contract template fixture: HTTP ${template.status} ${JSON.stringify(template.data).slice(0, 240)}`);
  const saleResult = await rpc(S, "complete_sale", { p_application_id: application?.id, p_first_due_on: day(30) });
  const saleId = saleResult.data;
  check("venda ativa criada para validar assinatura", typeof saleId === "string", JSON.stringify(saleResult).slice(0, 240));

  for (const [base, header] of [["vendas", "Valor da venda"], ["parcelas", "Vencimento"], ["solicitacoes", "Protocolo"]]) {
    const r = await fetch(`${ADMIN_HOST}/operador/relatorios/montar/csv?base=${base}&de=2026-01-01&ate=2026-12-31`, { headers: { cookie: cookie(A) } });
    check(`planilha de ${base}`, r.ok && (await r.text()).includes(header));
  }
  const picked = await fetch(`${ADMIN_HOST}/operador/relatorios/montar/csv?base=vendas&c=loja&c=valor`, { headers: { cookie: cookie(A) } });
  const firstLine = (await picked.text()).replace(/^﻿/, "").split("\r\n")[0];
  check("só as colunas escolhidas", firstLine === "Loja;Valor da venda (R$)", firstLine);
  check("base inválida recusada", (await fetch(`${ADMIN_HOST}/operador/relatorios/montar/csv?base=x`, { headers: { cookie: cookie(A) } })).status === 400);
  check("loja não baixa relatório do operador", (await fetch(`${ADMIN_HOST}/operador/relatorios/montar/csv?base=vendas`, { headers: { cookie: cookie(S) } })).status === 403);
  const page = await fetch(`${ADMIN_HOST}/operador/relatorios/montar`, { headers: { cookie: cookie(A) }, redirect: "manual" });
  check("página montar relatório", page.status === 200 && !(await page.text()).includes("Não foi possível carregar esta tela"));

  const signaturePath = `${storeId}/${saleId}.png`;
  const notPng = await fetch(`${URL_}/storage/v1/object/counter-signatures/${signaturePath}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${S.access_token}`, "Content-Type": "image/jpeg" }, body: PNG });
  check("só PNG é aceito para uma venda visível", !notPng.ok);
  const own = await fetch(`${URL_}/storage/v1/object/counter-signatures/${signaturePath}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${S.access_token}`, "Content-Type": "image/png" }, body: PNG });
  const ownBody = await own.text();
  check("loja grava assinatura na própria pasta", own.ok, `HTTP ${own.status} ${ownBody.slice(0, 180)}`);
  const anon = await fetch(`${URL_}/storage/v1/object/counter-signatures/${storeId}/${randomUUID()}.png`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "image/png" }, body: PNG });
  check("anônimo não grava assinatura", !anon.ok);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
