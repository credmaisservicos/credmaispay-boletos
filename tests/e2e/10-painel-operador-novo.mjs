// Operator panel features: analysis aids, queue target, collection of the day, closing, vintage, store
// health, announcements (targeting + reads), saved replies, tasks (private), LGPD requests/export,
// inbox and every new page/CSV. QA data only, removed by cleanup.sql.
import { randomUUID, randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
// Valid CPF unique to this run (other tests use fixed CPFs that may have active sales).
const makeCpf = () => {
  const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const digit = (numbers) => { const sum = numbers.reduce((total, value, index) => total + value * (numbers.length + 1 - index), 0); const rest = (sum * 10) % 11; return rest === 10 ? 0 : rest; };
  const first = digit(base); const second = digit([...base, first]);
  return [...base, first, second].join("");
};
const CPF = makeCpf();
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
async function page(host, path, s) {
  const r = await fetch(`${host}${path}`, { headers: s ? { cookie: cookie(s) } : {} });
  const text = await r.text();
  return { status: r.status, text, broken: text.includes("Não foi possível carregar esta tela"), redirected: r.redirected || /http-equiv="refresh"/.test(text) };
}

console.log("\n## Painel do operador: novas funções");
try {
  const admin = await makeOperator("admin10", "admin"), other = await makeOperator("analista10", "analyst");
  const A = admin.session, O = other.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  await service("PATCH", `/rest/v1/stores?id=eq.${storeId}`, { segment: "otica" }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/stores?id=eq.${storeB}`, { segment: "moveis" }, { Prefer: "return=minimal" });
  const owner = await makeUser("dono10"), ownerB = await makeUser("donob10");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: ownerB.id, p_store_id: storeB, p_role: "store_admin" });
  ownerB.session = await enrollQaMfa(call, ownerB.session);
  const S = owner.session, SB = ownerB.session;
  const customer = (await post(S, "customers", { store_id: storeId, created_by: owner.id, full_name: "Cliente Operador QA", cpf: CPF, birth_date: "1990-05-10", phone: "11999990000", email: `c-${tag}@teste.invalid`, monthly_income_cents: 300000 })).data?.[0];
  const app = (await post(S, "applications", { store_id: storeId, created_by: owner.id, customer_id: customer?.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() })).data?.[0];
  check("dados de teste criados", Boolean(app?.id));

  // 2 / 3. Analysis aids (operator only)
  const commitment = (await rpc(A, "application_income_commitment", { p_application_id: app.id })).data;
  check("comprometimento de renda calculado", Number(commitment?.proposed_monthly_cents) === 32700 && Math.abs(Number(commitment?.ratio) - 0.109) < 0.001, JSON.stringify(commitment));
  check("sinais de atenção retornam lista", Array.isArray((await rpc(A, "application_attention_signals", { p_application_id: app.id })).data));
  check("loja não vê os sinais", !(await rpc(S, "application_attention_signals", { p_application_id: app.id })).ok);

  // 4. Queue target (admin only)
  check("administrador define a meta da fila", (await rpc(A, "set_response_target", { p_minutes: 30 })).ok);
  check("analista não define a meta", !(await rpc(O, "set_response_target", { p_minutes: 10 })).ok);

  // 7, 8, 9, 11. Reports
  check("cobrança do dia", (await rpc(A, "collection_queue_today", {})).ok);
  const closing = (await rpc(A, "monthly_closing", { p_month: `${day().slice(0, 7)}-01` })).data;
  check("fechamento do mês", typeof closing?.installments_cents === "number");
  check("analista sem acesso ao fechamento", !(await rpc(O, "monthly_closing", { p_month: `${day().slice(0, 7)}-01` })).ok);
  check("safra", (await rpc(A, "vintage_report", { p_store_id: null })).ok);
  check("saúde das lojas sem lojas de teste", !((await rpc(A, "stores_health", { p_days: 30 })).data ?? []).some((row) => row.store_id === storeId));
  check("loja não vê relatórios do operador", !(await rpc(S, "stores_health", { p_days: 30 })).ok);

  // 10. Announcements
  const segmentId = (await rpc(A, "create_announcement", { p_title: "Aviso para óticas", p_body: "Somente óticas.", p_audience: "segment", p_segment: "otica", p_store_id: null })).data;
  check("comunicado por segmento", typeof segmentId === "string");
  check("loja do segmento vê o comunicado", ((await get(S, "store_announcements?select=id")).data ?? []).some((row) => row.id === segmentId));
  check("loja de outro segmento não vê", !((await get(SB, "store_announcements?select=id")).data ?? []).some((row) => row.id === segmentId));
  check("loja é notificada", ((await get(S, "user_notifications?select=id&event_type=eq.announcement.new")).data ?? []).length >= 1);
  check("loja marca como lido", (await rpc(S, "mark_announcement_read", { p_id: segmentId })).ok);
  check("loja de fora não marca leitura", !(await rpc(SB, "mark_announcement_read", { p_id: segmentId })).ok);
  check("loja não publica comunicado", !(await rpc(S, "create_announcement", { p_title: "x x x", p_body: "x x x", p_audience: "all", p_segment: null, p_store_id: null })).ok);

  // 13 / 14. Saved replies and private tasks
  check("resposta pronta salva", (await post(A, "reply_templates", { title: "Doc ilegível", body: "Reenvie a foto com boa luz.", created_by: admin.id })).ok);
  check("loja não lê respostas prontas", ((await get(S, "reply_templates?select=id")).data ?? []).length === 0);
  const task = (await post(A, "operator_tasks", { title: "Ligar QA", due_at: new Date(Date.now() - 60000).toISOString(), created_by: admin.id, application_id: app.id })).data?.[0];
  check("lembrete criado", Boolean(task?.id));
  check("outro operador não vê o lembrete", ((await get(O, "operator_tasks?select=id")).data ?? []).length === 0);
  const notified = await service("POST", "/rest/v1/rpc/notify_due_tasks", {});
  check("lembrete vencido gera aviso", notified.ok && Number(notified.data) >= 1, JSON.stringify(notified.data));

  // 15. LGPD
  check("pedido LGPD registrado", (await post(A, "lgpd_requests", { cpf: CPF, kind: "acesso", created_by: admin.id })).ok);
  const exported = (await rpc(A, "customer_data_export", { p_cpf: CPF })).data;
  check("exportação traz cadastro e solicitações", Array.isArray(exported?.customers) && exported.customers.length >= 1 && Array.isArray(exported?.applications));
  check("loja não exporta dados", !(await rpc(S, "customer_data_export", { p_cpf: CPF })).ok);

  // 12. Inbox source
  await rpc(S, "post_application_message", { p_application_id: app.id, p_body: "Pergunta da loja QA" });
  check("caixa traz mensagem esperando resposta", ((await rpc(A, "operator_inbox_messages", {})).data ?? []).some((row) => row.application_id === app.id));

  // Pages and files
  for (const path of ["/operador/caixa", "/operador/tarefas", "/operador/analise", `/operador/analise?id=${app.id}`, "/operador/fila", "/operador/cobranca-hoje", "/operador/fechamento", "/operador/safra", "/operador/saude-lojas", "/operador/comunicados", "/operador/respostas", "/operador/lgpd", "/operador/cobrancas/lote", `/operador/solicitacoes/${app.id}`, "/operador/atendimentos"]) {
    const r = await page(ADMIN_HOST, path, A);
    check(`página ${path}`, r.status === 200 && !r.broken && !r.redirected, `HTTP ${r.status}${r.broken ? " quebrada" : ""}${r.redirected ? " redirecionou" : ""}`);
  }
  for (const [path, expected, body] of [["/operador/cobrancas/lote/modelo?tipo=boletos", "id_parcela;protocolo"], ["/operador/cobrancas/lote/modelo?tipo=baixas", "data_pagamento"], [`/operador/fechamento/exportar?mes=${day().slice(0, 7)}`, "Item;Valor"], ["/operador/lgpd/exportar", "\"customers\"", new URLSearchParams({ cpf: CPF })]]) {
    // The LGPD export takes the CPF in a POST body, never in the URL.
    const r = await fetch(`${ADMIN_HOST}${path}`, body ? { method: "POST", body, headers: { cookie: cookie(A) } } : { headers: { cookie: cookie(A) } });
    check(`arquivo ${path.split("?")[0]}`, r.ok && (await r.text()).includes(expected), `HTTP ${r.status}`);
  }
  const storePage = await page(STORE_HOST, "/loja/comunicados", S);
  check("loja vê a página de comunicados", storePage.status === 200 && storePage.text.includes("Aviso para óticas"));
  check("loja não abre o modelo de lote", !(await fetch(`${ADMIN_HOST}/operador/cobrancas/lote/modelo`, { headers: { cookie: cookie(S) } })).ok);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
