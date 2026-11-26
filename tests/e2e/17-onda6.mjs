// Wave 6: marketing material for one store, similar customer records, counter signature table rules, pages.
// QA data only (cleanup.sql and cleanup-storage.mjs).
import { randomBytes, randomUUID } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`, STORE_HOST = `https://${process.env.STORE_HOST}`;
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
const get = (s, path) => call("GET", `/rest/v1/${path}`, { token: s.access_token });
const post = (s, table, body) => call("POST", `/rest/v1/${table}`, { token: s.access_token, body, headers: { Prefer: "return=representation" } });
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
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

console.log("\n## Onda 6 de melhorias");
try {
  const admin = await makeOperator("admin17", "admin");
  const A = admin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const otherId = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  const owner = await makeUser("dono17"), other = await makeUser("outra17");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: other.id, p_store_id: otherId, p_role: "store_admin" });
  other.session = await enrollQaMfa(call, other.session);
  const S = owner.session, O = other.session;

  // Material for one store
  const path = `materiais/${randomUUID()}.png`;
  const up = await fetch(`${URL_}/storage/v1/object/marketing-materials/${path}`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${A.access_token}`, "Content-Type": "image/png" }, body: PNG });
  check("operador envia arquivo", up.ok);
  const pub = await rpc(A, "publish_marketing_material", { p_title: `Material QA ${tag}`, p_description: null, p_kind: "banner", p_object_path: path, p_mime: "image/png", p_size: PNG.length, p_audience: "store", p_segment: null, p_starts_on: null, p_ends_on: null, p_caption: null, p_store_id: storeId });
  check("material publicado para uma loja", pub.ok, JSON.stringify(pub.data));
  check("loja escolhida vê o material", ((await get(S, `marketing_materials?id=eq.${pub.data}&select=id`)).data ?? []).length === 1);
  check("outra loja não vê o material", ((await get(O, `marketing_materials?id=eq.${pub.data}&select=id`)).data ?? []).length === 0);
  check("loja inexistente recusada", !(await rpc(A, "publish_marketing_material", { p_title: "Material QA X", p_description: null, p_kind: "banner", p_object_path: path, p_mime: "image/png", p_size: PNG.length, p_audience: "store", p_segment: null, p_starts_on: null, p_ends_on: null, p_caption: null, p_store_id: randomUUID() })).ok);

  // Similar customers
  check("operador lista cadastros parecidos", (await rpc(A, "operator_similar_customers", {})).ok);
  check("loja não lista cadastros parecidos", !(await rpc(S, "operator_similar_customers", {})).ok);

  // Counter signatures: no signature without a sale of the store; other store can't read the bucket folder
  check("assinatura sem venda recusada", !(await post(S, "sale_signatures", { sale_id: randomUUID(), store_id: storeId, object_path: `${storeId}/${randomUUID()}.png`, signer_name: "Cliente QA", created_by: owner.id })).ok);
  const sig = await fetch(`${URL_}/storage/v1/object/counter-signatures/${otherId}/${randomUUID()}.png`, { method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${S.access_token}`, "Content-Type": "image/png" }, body: PNG });
  check("loja não grava assinatura na pasta de outra", !sig.ok);

  for (const page of ["/operador/materiais", "/operador/cadastros-parecidos"]) check(`página ${page}`, await okPage(ADMIN_HOST, page, { cookie: cookie(A) }));
  check("página /loja/materiais", await okPage(STORE_HOST, "/loja/materiais", { cookie: cookie(S) }));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
