// Full regression in production with QA data only (stores loja-teste-qa-*, users qa-*@example.com).
import { randomUUID, randomBytes } from "node:crypto";
import { formatCnpj, freshCnpj, freshCpf, wrongDigit } from "./_ids.mjs";
import { enrollQaOperatorMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
// Fresh documents per run (tests/e2e/_ids.mjs): fixed numbers collide with earlier runs and real stores.
const QA_CPF = freshCpf(), QA_CPF2 = freshCpf(), QA_CNPJ = freshCnpj(), QA_CNPJ_ALNUM = freshCnpj({ alphanumeric: true });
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
  u.session = await enrollQaOperatorMfa(call, u.session);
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
  group("Cadastro completo de loja");
  const admin = await makeOperator("admin", "admin"), analyst = await makeOperator("analista", "analyst");
  const A = admin.session;
  const base = { name: `Loja Teste QA ${tag}`, slug: `loja-teste-qa-${tag}`, person_type: "pj", cnpj: QA_CNPJ, legal_name: "Loja Teste QA Ltda", segment: "otica", responsible_name: "Maria Responsável", responsible_cpf: QA_CPF, responsible_phone: "11988887777", phone: "1133334444", email: "loja@teste.invalid", postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" };
  check("CNPJ inválido recusado", !(await rpc(A, "register_store", { p_data: { ...base, cnpj: wrongDigit(QA_CNPJ) } })).ok);
  check("campo obrigatório faltando recusado", !(await rpc(A, "register_store", { p_data: { ...base, city: "" } })).ok);
  check("analista não cadastra", !(await rpc(analyst.session, "register_store", { p_data: base })).ok);
  const created = await rpc(A, "register_store", { p_data: base });
  check("administrador cadastra loja PJ completa", created.ok && typeof created.data === "string", JSON.stringify(created.data).slice(0, 120));
  check("CNPJ duplicado recusado", !(await rpc(A, "register_store", { p_data: { ...base, slug: `loja-teste-qa-d-${tag}` } })).ok);
  // Alphanumeric CNPJ (Receita example), typed with punctuation and lower case.
  const alnum = await rpc(A, "register_store", { p_data: { ...base, slug: `loja-teste-qa-alfa-${tag}`, cnpj: formatCnpj(QA_CNPJ_ALNUM).toLowerCase() } });
  const alnumRow = alnum.ok ? (await get(A, `stores?id=eq.${alnum.data}&select=cnpj`)).data?.[0] : null;
  check("CNPJ com letras aceito e guardado em maiúsculas", alnumRow?.cnpj === QA_CNPJ_ALNUM, JSON.stringify(alnum.data));
  check("CNPJ com letras e dígito errado recusado", !(await rpc(A, "register_store", { p_data: { ...base, slug: `loja-teste-qa-alfa2-${tag}`, cnpj: wrongDigit(QA_CNPJ_ALNUM) } })).ok);
  const pf = await rpc(A, "register_store", { p_data: { ...base, slug: `loja-teste-qa-pf-${tag}`, person_type: "pf", cnpj: "", owner_cpf: QA_CPF2, legal_name: "Ana Titular QA", responsible_cpf: "" } });
  check("cadastra autônomo com CPF", pf.ok, JSON.stringify(pf.data).slice(0, 120));
  const row = (await get(A, `stores?id=eq.${pf.data}&select=person_type,owner_cpf,responsible_cpf,cnpj`)).data?.[0];
  check("PF guarda CPF e usa como responsável", row?.person_type === "pf" && row.owner_cpf === QA_CPF2 && row.responsible_cpf === QA_CPF2 && row.cnpj === null);
  check("edição do cadastro", (await rpc(A, "update_store_registration", { p_store_id: created.data, p_data: { ...base, whatsapp: "11977776666", segment: "outro", segment_other: "Papelaria" } })).ok);
  for (const [path, must] of [["/operador/lojas", "Cadastrar loja"], ["/operador/lojas/nova", "Dono ou representante legal"], [`/operador/lojas/${created.data}?aba=config`, "Dados cadastrais"], [`/operador/lojas/${created.data}/cadastro`, "Salvar cadastro"]]) {
    const r = await page(ADMIN_HOST, path, A);
    check(`abre ${path}`, r.status === 200 && !r.broken && r.text.includes(must), `HTTP ${r.status}`);
  }
  const old = (await rpc(A, "create_store", { p_name: `Loja Teste QA V ${tag}`, p_slug: `loja-teste-qa-v-${tag}` })).data;
  const oldPage = await page(ADMIN_HOST, `/operador/lojas/${old}`, A);
  check("loja antiga mostra cadastro incompleto", oldPage.text.includes("Cadastro incompleto"));
} catch (error) {
  check(`execução (${section})`, false, error instanceof Error ? error.stack?.slice(0, 300) : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length - failures}/${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length} ok`);
