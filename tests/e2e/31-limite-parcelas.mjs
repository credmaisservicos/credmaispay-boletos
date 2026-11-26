// Installment limit by store segment: ótica up to 6, other segments up to 12, enforced by the database on
// applications, approvals, sales and products. QA data only (cleanup.sql).
import { randomUUID, randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h = { Prefer: "return=representation" }) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a ?? {} });
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const cpf = () => { const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const n of [9, 10]) { const s = d.reduce((a, x, i) => a + x * (n + 1 - i), 0); d.push((s * 10) % 11 % 10); } return d.join(""); };

console.log("\n## Limite de parcelas por ramo");
try {
  const admin = await makeUser("lim-admin", { role: "operator", operator_role: "admin" });
  const A = admin.session;
  const otica = (await rpc(A, "create_store", { p_name: `Loja Teste QA Otica ${tag}`, p_slug: `loja-teste-qa-otica-${tag}` })).data;
  const moda = (await rpc(A, "create_store", { p_name: `Loja Teste QA Moda ${tag}`, p_slug: `loja-teste-qa-moda-${tag}` })).data;
  await service("PATCH", `/rest/v1/stores?id=eq.${otica}`, { segment: "otica" }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/stores?id=eq.${moda}`, { segment: "roupas" }, { Prefer: "return=minimal" });
  const owner = await makeUser("lim-otica");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: otica, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  const ownerModa = await makeUser("lim-moda");
  await rpc(A, "assign_store_membership", { p_user_id: ownerModa.id, p_store_id: moda, p_role: "store_admin" });
  ownerModa.session = await enrollQaMfa(call, ownerModa.session);

  check("ótica: limite 6", (await rpc(owner.session, "my_max_installments")).data === 6);
  check("outros ramos: limite 12", (await rpc(ownerModa.session, "my_max_installments")).data === 12);

  const customer = (store, by) => service("POST", "/rest/v1/customers", { store_id: store, created_by: by, full_name: `Cliente QA Limite ${tag}`, cpf: cpf(), birth_date: "1990-01-10", phone: "11988887777", email: `c-lim-${randomUUID().slice(0, 6)}@teste.invalid` }).then((r) => r.data[0]);
  const app = (store, by, cust, count) => service("POST", "/rest/v1/applications", { store_id: store, created_by: by, customer_id: cust, request_key: randomUUID(), status: "draft", proposed_sale_amount_cents: 120000, proposed_entry_cents: 0, proposed_installment_count: count, proposed_installment_cents: Math.ceil(120000 / count) + 100, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() });
  const cO = await customer(otica, owner.id), cM = await customer(moda, ownerModa.id);
  check("ótica: proposta em 6x aceita", (await app(otica, owner.id, cO.id, 6)).ok);
  const seven = await app(otica, owner.id, cO.id, 7);
  check("ótica: proposta em 7x recusada", !seven.ok && String(seven.data?.message).includes("parcelas_acima_do_limite"), JSON.stringify(seven.data));
  check("outros ramos: proposta em 12x aceita", (await app(moda, ownerModa.id, cM.id, 12)).ok);
  check("outros ramos: proposta em 13x recusada", !(await app(moda, ownerModa.id, cM.id, 13)).ok);
  const product = (session, store, by, count) => call("POST", "/rest/v1/store_products", { token: session.access_token, body: { store_id: store, created_by: by, name: `Produto QA ${count}x ${tag}`, price_cents: 50000, installment_count: count, track_stock: false }, headers: { Prefer: "return=minimal" } });
  check("ótica: produto em 7x recusado", !(await product(owner.session, otica, owner.id, 7)).ok);
  check("ótica: produto em 6x aceito", (await product(owner.session, otica, owner.id, 6)).ok);
  const page = await (await fetch(`${STORE_HOST}/loja/simulador`, { headers: { cookie: cookie(owner.session) } })).text();
  check("simulador da ótica não oferece mais de 6x", page.includes("6x") && !page.includes(">8x<") && !page.includes(">12x<"));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
