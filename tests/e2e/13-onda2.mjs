// Wave 2: notes/tags isolation, team board, transfer, opt-outs, queue pause, holidays, scheduled
// announcements, simulation rates, analyst stats, customer sessions/export/proposals/ratings and pages.
// QA data only (cleanup.sql); the customer part uses a QA customer session that is logged out at the end.
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { freshCpf } from "./_ids.mjs";
import { createQaCustomer } from "./_qa-customer.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
// Fresh documents per run (tests/e2e/_ids.mjs): fixed numbers collide with earlier runs and real stores.
const QA_CPF = freshCpf();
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
const okPage = async (host, path, headers) => { let r = await fetch(`${host}${path}`, { headers, redirect: "manual" }); const loc = r.headers.get("location") ?? ""; if (r.status === 307 && loc.includes("/operador/cpf/r/")) r = await fetch(new URL(loc, host), { headers, redirect: "manual" }); const text = r.status === 200 ? await r.text() : ""; return r.status === 200 && !text.includes("Não foi possível carregar esta tela") && !/http-equiv="refresh"/.test(text); };

console.log("\n## Onda 2 de melhorias");
try {
  const admin = await makeOperator("admin13", "admin");
  const A = admin.session;
  const slug = `loja-teste-qa-${tag}`;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: slug })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  const owner = await makeUser("dono13"), staff = await makeUser("func13"), ownerB = await makeUser("donob13");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: staff.id, p_store_id: storeId, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: ownerB.id, p_store_id: storeB, p_role: "store_admin" });
  ownerB.session = await enrollQaMfa(call, ownerB.session);
  const S = owner.session, F = staff.session, SB = ownerB.session;
  const customer = (await post(F, "customers", { store_id: storeId, created_by: staff.id, full_name: "Cliente Onda Dois QA", cpf: QA_CPF, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${QA_CPF}@teste.invalid` })).data?.[0];
  const app = (await post(F, "applications", { store_id: storeId, created_by: staff.id, customer_id: customer?.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() })).data?.[0];
  check("dados de teste", Boolean(app?.id));

  check("loja anota sobre o cliente", (await post(F, "store_customer_notes", { store_id: storeId, customer_id: customer.id, kind: "ligacao", body: "Ligar à tarde", created_by: staff.id })).ok);
  // Tags go through store_customer_tag (migration 202611120177); the table only accepts reads.
  const tagged = await rpc(S, "store_customer_tag", { p_customer_id: customer.id, p_action: "add", p_tag: " VIP " });
  const favorite = await rpc(S, "store_customer_tag", { p_customer_id: customer.id, p_action: "favorite", p_tag: null });
  const tagRow = (await get(S, `store_customer_tags?customer_id=eq.${customer.id}&select=tags,favorite`)).data?.[0];
  check("loja salva etiquetas e favorito", tagged.ok && favorite.ok && tagRow?.favorite === true && JSON.stringify(tagRow?.tags) === JSON.stringify(["vip"]), JSON.stringify(tagged.data ?? tagRow));
  check("loja não grava etiqueta direto na tabela", !(await call("POST", "/rest/v1/store_customer_tags", { token: S.access_token, body: { store_id: storeId, customer_id: customer.id, tags: ["x"], favorite: false }, headers: { Prefer: "resolution=merge-duplicates" } })).ok);
  check("outra loja não marca cliente alheio", !(await rpc(SB, "store_customer_tag", { p_customer_id: customer.id, p_action: "add", p_tag: "x" })).ok);
  check("outra loja não lê as notas", ((await get(SB, "store_customer_notes?select=id")).data ?? []).length === 0);
  check("mural: funcionário publica", (await post(F, "store_board_posts", { store_id: storeId, body: "Meta do dia: 5 fichas", created_by: staff.id })).ok);
  check("mural: outra loja não vê", ((await get(SB, "store_board_posts?select=id")).data ?? []).length === 0);
  check("funcionário não transfere", !(await rpc(F, "transfer_application", { p_application_id: app.id, p_user_id: owner.id })).ok);
  check("responsável transfere a solicitação", (await rpc(S, "transfer_application", { p_application_id: app.id, p_user_id: owner.id })).ok);
  check("vendedor de destino é avisado", ((await get(S, "user_notifications?select=id&event_type=eq.application.transferred")).data ?? []).length === 1);
  check("entrega de venda de outra loja recusada", !(await post(S, "sale_deliveries", { sale_id: randomUUID(), store_id: storeId, updated_by: owner.id })).ok);

  check("operador anota sobre o CPF", (await post(A, "operator_customer_notes", { cpf: QA_CPF, body: "Nota QA", created_by: admin.id })).ok);
  check("loja não lê notas do operador", ((await get(S, "operator_customer_notes?select=id")).data ?? []).length === 0);
  check("operador registra não perturbe", (await post(A, "contact_optouts", { cpf: QA_CPF, channel: "whatsapp", created_by: admin.id })).ok);
  check("loja não lê não perturbe", ((await get(S, "contact_optouts?select=cpf")).data ?? []).length === 0);
  await service("DELETE", `/rest/v1/contact_optouts?cpf=eq.${QA_CPF}`);

  check("operador pausa a fila", (await rpc(A, "set_queue_pause", { p_minutes: 15, p_message: "Teste QA" })).ok);
  check("loja vê a pausa", (await get(S, "platform_settings?select=queue_pause_message")).data?.[0]?.queue_pause_message === "Teste QA");
  check("loja não pausa a fila", !(await rpc(S, "set_queue_pause", { p_minutes: 0, p_message: null })).ok);
  await rpc(A, "set_queue_pause", { p_minutes: 0, p_message: null });
  check("loja lê feriados", ((await get(S, "holidays?select=day&limit=1")).data ?? []).length === 1);
  check("loja não cria feriado", !(await post(S, "holidays", { day: "2099-01-01", name: "Teste" })).ok);

  const future = (await rpc(A, "create_scheduled_announcement", { p_title: "Agendado QA", p_body: "Corpo agendado", p_audience: "store", p_segment: null, p_store_id: storeId, p_visible_from: new Date(Date.now() + 86400000).toISOString() })).data;
  check("comunicado agendado não aparece antes", !((await get(S, "store_announcements?select=id")).data ?? []).some((row) => row.id === future));
  await service("PATCH", `/rest/v1/store_announcements?id=eq.${future}`, { visible_from: new Date(Date.now() - 60000).toISOString() });
  await service("POST", "/rest/v1/rpc/notify_scheduled_announcements", {});
  check("comunicado aparece e notifica na hora marcada", ((await get(S, "store_announcements?select=id")).data ?? []).some((row) => row.id === future) && ((await get(S, "user_notifications?select=id&event_type=eq.announcement.new")).data ?? []).length >= 1);

  check("taxas públicas de simulação", typeof (await call("POST", "/rest/v1/rpc/public_simulation_rates", { body: {} })).data?.monthly_bps === "number");
  check("estatísticas do analista", typeof (await rpc(A, "analyst_stats", {})).data?.today === "number");
  check("loja não cria proposta de acordo", !(await rpc(S, "create_agreement_proposal", { p_sale_id: randomUUID(), p_installment_ids: [randomUUID()], p_discount_bps: 0, p_entry_cents: 0, p_installment_count: 2, p_first_due_on: day(10), p_total_cents: 100, p_part_cents: 50, p_note: null })).ok);

  for (const [path, session] of [["/loja/mural", F], ["/loja/etiquetas", F], ["/loja/avaliacoes", F], ["/loja/novidades", F], [`/loja/clientes/${customer.id}`, F], [`/loja/solicitacoes/${app.id}`, S], ["/loja", F]]) check(`página ${path}`, await okPage(STORE_HOST, path, { cookie: cookie(session) }));
  check("simulador público da loja", await okPage(STORE_HOST, `/simular/${slug}`, {}));
  for (const path of ["/operador/configuracoes/feriados", "/operador/avaliacoes", `/operador/cpf/${QA_CPF}`, "/operador/fila", "/operador/comunicados", "/operador/indicadores"]) check(`página ${path}`, await okPage(ADMIN_HOST, path, { cookie: cookie(A) }));

  const CPF = (await createQaCustomer("13")).cpf;
  const contacts = await service("POST", "/rest/v1/rpc/customer_login_contacts", { p_cpf: CPF });
  if (Array.isArray(contacts.data) && contacts.data.length) {
    // Session created directly by the service (the code login has an hourly limit; test 08 covers it).
    const token = randomBytes(32).toString("base64url");
    await service("POST", "/rest/v1/customer_sessions", { cpf: CPF, token_hash: createHash("sha256").update(token).digest("hex"), user_agent: "qa", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { Prefer: "return=minimal" });
    const anon = (name, body) => call("POST", `/rest/v1/rpc/${name}`, { body });
    check("aparelhos conectados", ((await anon("customer_sessions_list", { p_token: token })).data ?? []).some((row) => row.current));
    check("exportação dos próprios dados", Array.isArray((await anon("customer_self_export", { p_token: token })).data?.cadastro));
    check("propostas de acordo (lista)", Array.isArray((await anon("customer_agreement_proposals", { p_token: token })).data));
    check("avaliação de compra de outra pessoa recusada", (await anon("customer_rate_purchase", { p_token: token, p_sale_id: randomUUID(), p_store_stars: 5, p_service_stars: 5, p_comment: null })).data === "invalid");
    check("token inválido não lista aparelhos", (await anon("customer_sessions_list", { p_token: "x".repeat(43) })).data === null);
    const headers = { cookie: `__Host-cmp_cliente=${token}` };
    for (const path of ["/cliente/seguranca", "/cliente/simular", "/cliente/inicio", "/cliente/pagamentos", "/cliente/atendimento"]) check(`app do cliente ${path}`, await okPage(STORE_HOST, path, headers));
    const mine = await fetch(`${STORE_HOST}/api/cliente/meus-dados`, { headers });
    check("baixar meus dados", mine.ok && (await mine.text()).includes("\"cadastro\""));
    await anon("customer_logout", { p_token: token });
  } else check("cliente QA disponível", false);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
