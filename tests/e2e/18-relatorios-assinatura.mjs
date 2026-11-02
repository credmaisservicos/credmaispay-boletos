// Report builder (CSV per base, operator only) and the store's counter signature upload rules. QA data only.
import { randomBytes, randomUUID } from "node:crypto";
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

console.log("\n## Montar relatório e assinatura no balcão");
try {
  const admin = await makeUser("admin18");
  await service("POST", "/rest/v1/user_memberships", { user_id: admin.id, role: "operator", operator_role: "admin", active: true }, { Prefer: "return=minimal" });
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const owner = await makeUser("dono18");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  const S = owner.session;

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

  const own = await fetch(`${URL_}/storage/v1/object/counter-signatures/${storeId}/${randomUUID()}.png`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${S.access_token}`, "Content-Type": "image/png" }, body: PNG });
  check("loja grava assinatura na própria pasta", own.ok);
  const notPng = await fetch(`${URL_}/storage/v1/object/counter-signatures/${storeId}/${randomUUID()}.png`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${S.access_token}`, "Content-Type": "image/jpeg" }, body: PNG });
  check("só PNG é aceito", !notPng.ok);
  const anon = await fetch(`${URL_}/storage/v1/object/counter-signatures/${storeId}/${randomUUID()}.png`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "image/png" }, body: PNG });
  check("anônimo não grava assinatura", !anon.ok);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
