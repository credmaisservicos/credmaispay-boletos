// Wave 3: online form visits/source/products, staff terms, training, NPS, onboarding, customer
// attachments, purchase extras, support info, recovery/closing/risk reports, new pages and files.
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { formatCpf, freshCpf } from "./_ids.mjs";
import { createQaCustomer } from "./_qa-customer.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
// Fresh documents per run (tests/e2e/_ids.mjs): fixed numbers collide with earlier runs and real stores.
const FICHA_CPF = freshCpf();
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
const get = (s, p) => call("GET", `/rest/v1/${p}`, { token: s.access_token });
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
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

console.log("\n## Onda 3 de melhorias");
try {
  const admin = await makeOperator("admin14", "admin");
  const A = admin.session;
  const slug = `loja-teste-qa-${tag}`;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: slug })).data;
  const owner = await makeUser("dono14"), staff = await makeUser("func14");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: staff.id, p_store_id: storeId, p_role: "store_staff" });
  const S = owner.session, F = staff.session;
  await post(S, "store_products", { store_id: storeId, created_by: owner.id, name: "Óculos QA", price_cents: 100000, entry_cents: 0, installment_count: 5 });

  const fichaPage = await fetch(`${STORE_HOST}/ficha/${slug}?ref=vitrine`);
  const fichaText = await fichaPage.text();
  check("ficha pública mostra a vitrine", fichaPage.ok && fichaText.includes("Óculos QA"));
  // The visit is recorded by the visitor's browser (so the database sees its IP); this fetch does not run that script.
  await call("POST", "/rest/v1/rpc/public_store_visit", { body: { p_slug: slug, p_source: "vitrine" } });
  check("visita registrada com origem", ((await get(S, "store_page_visits?select=source,visits")).data ?? []).some((row) => row.source === "vitrine" && Number(row.visits) >= 1));
  const form = await fetch(`${STORE_HOST}/api/ficha/${slug}`, { method: "POST", headers: { Origin: STORE_HOST, "Content-Type": "application/json" }, body: JSON.stringify({ full_name: "Ana Origem QA", cpf: formatCpf(FICHA_CPF), phone: "11988887777", consent: true, source: "vitrine", preferred_visit: "Amanhã" }) });
  check("ficha enviada", form.ok, `HTTP ${form.status}`);
  const pre = (await get(S, "pre_applications?select=source,preferred_visit")).data?.[0];
  check("ficha guarda origem e dia da visita", pre?.source === "vitrine" && pre?.preferred_visit === "Amanhã", JSON.stringify(pre));

  check("funcionário aceita o termo", (await post(F, "staff_terms", { user_id: staff.id, store_id: storeId, version: 1 })).ok);
  check("funcionário conclui módulo", (await post(F, "store_training", { user_id: staff.id, store_id: storeId, module: "ficha", score: 100 })).ok);
  check("responsável vê o treinamento da equipe", ((await get(S, "store_training?select=user_id")).data ?? []).length === 1);
  check("pesquisa de satisfação", (await post(F, "store_nps", { store_id: storeId, user_id: staff.id, score: 9 })).ok);
  check("nota fora da escala recusada", !(await post(F, "store_nps", { store_id: storeId, user_id: staff.id, score: 11 })).ok);
  check("operador salva credenciamento", (await call("POST", "/rest/v1/store_onboarding", { token: A.access_token, body: { store_id: storeId, items: { contrato: true } }, headers: { Prefer: "resolution=merge-duplicates" } })).ok);
  check("loja não lê credenciamento", ((await get(S, "store_onboarding?select=store_id")).data ?? []).length === 0);
  check("contato público de suporte", typeof (await call("POST", "/rest/v1/rpc/public_support_info", { body: {} })).data?.hours_start === "number");
  check("recuperação pela cobrança", typeof (await rpc(A, "collection_recovery", { p_days: 30 })).data?.contacted_sales === "number");
  check("fechamento por loja", (await rpc(A, "monthly_closing_by_store", { p_month: new Date().toISOString().slice(0, 8) + "01" })).ok);
  check("concentração de risco", (await rpc(A, "risk_concentration", {})).ok);
  check("loja não vê concentração", !(await rpc(S, "risk_concentration", {})).ok);

  for (const [path, session] of [["/loja/treinamento", F], ["/loja/clientes/importar", F], ["/loja/tv", F], ["/loja/divulgacao", F], ["/loja/fichas", F], ["/loja", F]]) check(`página ${path}`, await okPage(STORE_HOST, path, { cookie: cookie(session) }));
  const certificate = await fetch(`${STORE_HOST}/loja/certificado`, { headers: { cookie: cookie(F) } });
  check("certificado em PDF", certificate.ok && (certificate.headers.get("content-type") ?? "").includes("pdf"));
  check("lojas parceiras públicas", await okPage(STORE_HOST, "/lojas", {}));
  for (const path of ["/operador/fechamento", "/operador/indicadores", `/operador/lojas/${storeId}`, "/operador/atendimentos"]) check(`página ${path}`, await okPage(ADMIN_HOST, path, { cookie: cookie(A) }));

  // Customer: extras and an attachment on a request of a QA customer created here (request removed at the end).
  const CPF = (await createQaCustomer("14")).cpf;
  const token = randomBytes(32).toString("base64url");
  await service("POST", "/rest/v1/customer_sessions", { cpf: CPF, token_hash: createHash("sha256").update(token).digest("hex"), user_agent: "qa", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { Prefer: "return=minimal" });
  const overview = (await call("POST", "/rest/v1/rpc/customer_overview", { body: { p_token: token } })).data;
  if (overview?.purchases?.length) {
    const extras = (await call("POST", "/rest/v1/rpc/customer_purchase_extras", { body: { p_token: token, p_sale_id: overview.purchases[0].sale_id } })).data;
    check("dados extras da compra", extras && "store_address" in extras);
    check("extras de compra de outra pessoa vazios", (await call("POST", "/rest/v1/rpc/customer_purchase_extras", { body: { p_token: token, p_sale_id: randomUUID() } })).data === null);
    const requestCreated = await call("POST", "/rest/v1/rpc/customer_create_request", { body: { p_token: token, p_kind: "outro", p_sale_id: overview.purchases[0].sale_id, p_message: "Comprovante do pagamento para teste QA" } });
    const requestId = typeof requestCreated.data === "string" && /^[0-9a-f-]{36}$/i.test(requestCreated.data) ? requestCreated.data : null;
    const request = requestId ? (await get(A, `customer_requests?id=eq.${requestId}&select=id,kind`)).data?.[0] : null;
    check("cliente abre pedido de atendimento pela RPC autenticada", requestCreated.ok && requestCreated.data === request?.id && request?.kind === "outro", `${requestCreated.status} ${JSON.stringify(requestCreated.data)}`);
    if (!request?.id) throw new Error("A RPC de atendimento não criou o pedido necessário para testar o anexo.");
    const body = new FormData(); body.set("request_id", request.id); body.set("file", new Blob([png], { type: "image/png" }), "comprovante.png");
    const upload = await fetch(`${STORE_HOST}/api/cliente/anexo`, { method: "POST", body, headers: { Origin: STORE_HOST, cookie: `__Host-cmp_cliente=${token}` }, redirect: "manual" });
    check("cliente anexa comprovante", upload.status === 303 && (upload.headers.get("location") ?? "").includes("anexo=1"), `${upload.status} ${upload.headers.get("location")}`);
    const attachment = (await get(A, `customer_request_attachments?select=id&request_id=eq.${request.id}`)).data?.[0];
    check("operador vê o anexo", Boolean(attachment?.id));
    if (attachment?.id) { const open = await fetch(`${ADMIN_HOST}/api/operador/anexo/${attachment.id}`, { headers: { cookie: cookie(A) }, redirect: "manual" }); check("operador abre o anexo (link assinado)", open.status === 302); }
    check("loja não vê anexos de clientes", ((await get(S, "customer_request_attachments?select=id")).data ?? []).length === 0);
    const stored = attachment?.id ? (await call("GET", `/rest/v1/customer_request_attachments?select=object_path&id=eq.${attachment.id}&request_id=eq.${request.id}`,
      { key: SECRET, token: SECRET })).data?.[0] : null;
    if (stored?.object_path) await call("DELETE", "/storage/v1/object/customer-attachments", { key: SECRET, token: SECRET, body: { prefixes: [stored.object_path] } });
    await service("DELETE", `/rest/v1/customer_requests?id=eq.${request.id}`);
    const headers = { cookie: `__Host-cmp_cliente=${token}` };
    for (const path of [`/cliente/compras/${overview.purchases[0].sale_id}`, "/cliente/ajuda", "/cliente/atendimento", "/cliente/pagamentos"]) check(`app do cliente ${path}`, await okPage(STORE_HOST, path, headers));
  } else check("cliente QA com compra", false);
  await call("POST", "/rest/v1/rpc/customer_logout", { body: { p_token: token } });
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
