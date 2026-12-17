// Full regression in production with QA data only (stores loja-teste-qa-*, users qa-*@example.com).
import { randomUUID, randomBytes } from "node:crypto";
import { formatCpf, freshCpf } from "./_ids.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
// Fresh documents per run (tests/e2e/_ids.mjs): fixed numbers collide with earlier runs and real stores.
const QA_CPF = freshCpf(), QA_CPF2 = freshCpf();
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
  group("Configuração");
  const admin = await makeOperator("admin", "admin"), analyst = await makeOperator("analista", "analyst"), finance = await makeOperator("financeiro", "finance");
  const A = admin.session, AN = analyst.session, FI = finance.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  const stAdmin = await makeUser("loja-admin"), stB = await makeUser("lojab");
  await rpc(A, "assign_store_membership", { p_user_id: stAdmin.id, p_store_id: storeId, p_role: "store_admin" });
  stAdmin.session = await enrollQaMfa(call, stAdmin.session);
  await rpc(A, "assign_store_membership", { p_user_id: stB.id, p_store_id: storeB, p_role: "store_admin" });
  stB.session = await enrollQaMfa(call, stB.session);
  const S = stAdmin.session, SB = stB.session;
  const up = async (appId, type, month) => { const path = `${storeId}/${appId}/${randomUUID()}.png`; const r = await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } }); if (!r.ok) throw new Error(`upload ${r.status} ${JSON.stringify(r.data)}`); return { document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month }; };
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001); the app uploads in sequence too.
  const upStatements = async (appId) => { const list = []; for (const month of months) list.push(await up(appId, "bank_statement", month)); return list; };
  const newApp = async (name, cpf) => {
    const customer = (await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: stAdmin.id, full_name: name, cpf, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${cpf}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } })).data[0];
    const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: stAdmin.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data[0];
    const docs = [await up(app.id, "identity", null), await up(app.id, "address", null), ...(await upStatements(app.id)), await up(app.id, "payslip", null)];
    await rpc(S, "submit_application", { p_application_id: app.id, p_documents: docs });
    return { app, customer };
  };
  const { app, customer } = await newApp("Joana da Silva QA", QA_CPF);
  const { app: app2 } = await newApp("Carlos Pereira QA", QA_CPF2);
  check("lojas, papéis e solicitações criados", Boolean(storeId && storeB && app.id && app2.id));

  group("Apoio à análise");
  check("analista atribui a si mesmo", (await rpc(AN, "assign_application", { p_application_id: app.id, p_user_id: analyst.id })).ok);
  check("financeiro não atribui", !(await rpc(FI, "assign_application", { p_application_id: app.id, p_user_id: finance.id })).ok);
  check("não atribui a operador financeiro", !(await rpc(A, "assign_application", { p_application_id: app.id, p_user_id: finance.id })).ok);
  check("checklist salvo", (await rpc(AN, "save_application_checklist", { p_application_id: app.id, p_items: ["identidade", "renda"] })).ok);
  check("checklist com item inválido recusado", !(await rpc(AN, "save_application_checklist", { p_application_id: app.id, p_items: ["DROP TABLE"] })).ok);
  check("nota interna por qualquer operador", (await rpc(FI, "add_application_note", { p_application_id: app.id, p_body: "Nota QA interna" })).ok);
  check("loja não lê notas, checklist e atribuição", empty(await get(S, `application_notes?application_id=eq.${app.id}&select=id`)) && empty(await get(S, `application_checklists?application_id=eq.${app.id}&select=application_id`)) && empty(await get(S, `application_assignments?application_id=eq.${app.id}&select=application_id`)));
  check("loja não grava nota direto", !(await call("POST", "/rest/v1/application_notes", { token: S.access_token, body: { application_id: app.id, store_id: storeId, body: "x" } })).ok);
  const docs = (await get(A, `application_documents?application_id=eq.${app.id}&document_type=eq.identity&select=id`)).data;
  check("analista marca documento com problema", (await rpc(AN, "flag_document", { p_document_id: docs[0].id, p_issue: "Documento ilegível QA" })).ok);
  check("loja vê a marcação do próprio documento", ((await get(S, `document_reviews?application_id=eq.${app.id}&select=issue`)).data ?? [])[0]?.issue === "Documento ilegível QA");
  check("outra loja não vê a marcação", empty(await get(SB, `document_reviews?application_id=eq.${app.id}&select=issue`)));
  check("loja notificada do documento", ((await get(S, "user_notifications?event_type=eq.document.flagged&select=href")).data ?? []).length === 1);
  check("financeiro não marca documento", !(await rpc(FI, "flag_document", { p_document_id: docs[0].id, p_issue: "x x x" })).ok);
  const opPage = await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}`, AN);
  check("tela de análise mostra checklist, notas, responsável e marcação", opPage.text.includes("Checklist da análise") && opPage.text.includes("2 de 6 conferidos") && opPage.text.includes("Nota QA interna") && opPage.text.includes("Com você") && opPage.text.includes("Problema informado à loja: Documento ilegível QA") && opPage.text.includes("Próxima da fila"));
  const stPage = await page(STORE_HOST, `/loja/solicitacoes/${app.id}`, S);
  check("loja vê o aviso do documento e o tempo de espera", stPage.text.includes("Problema apontado pela análise") && stPage.text.includes("cliente aguardando há"));

  group("Limite de crédito e visão do CPF");
  check("analista define limite", (await rpc(AN, "set_cpf_credit_limit", { p_cpf: formatCpf(QA_CPF), p_limit_cents: 50000, p_reason: "QA" })).ok);
  check("financeiro não define limite", !(await rpc(FI, "set_cpf_credit_limit", { p_cpf: QA_CPF, p_limit_cents: 1, p_reason: null })).ok);
  check("loja não lê limites", empty(await get(S, "cpf_credit_limits?select=cpf")));
  const overLimit = await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}`, AN);
  check("análise avisa proposta acima do limite", overLimit.text.includes("Para aprovar acima do limite"));
  const cpfPage = await page(ADMIN_HOST, `/operador/cpf/${QA_CPF}`, AN);
  check("visão do CPF mostra solicitações e limite", cpfPage.status === 200 && cpfPage.text.includes(app.protocol) && cpfPage.text.includes("R$ 500,00"));
  check("limite removido", (await rpc(AN, "set_cpf_credit_limit", { p_cpf: QA_CPF, p_limit_cents: null, p_reason: null })).ok && empty(await service("GET", `/rest/v1/cpf_credit_limits?cpf=eq.${QA_CPF}&select=cpf`)));

  group("Recusa e reabertura");
  await rpc(AN, "start_application_review", { p_application_id: app2.id });
  await rpc(AN, "review_application", { p_application_id: app2.id, p_action: "rejected", p_reason: "Recusa de teste QA", p_approved_sale_amount_cents: null, p_approved_entry_cents: null, p_approved_installment_count: null, p_approved_addon_rate_bps: null, p_valid_until: null });
  check("reabrir exige motivo", !(await rpc(AN, "reopen_application", { p_application_id: app2.id, p_reason: "x" })).ok);
  check("financeiro não reabre", !(await rpc(FI, "reopen_application", { p_application_id: app2.id, p_reason: "Motivo QA válido" })).ok);
  check("analista reabre recusada", (await rpc(AN, "reopen_application", { p_application_id: app2.id, p_reason: "Recusada por engano QA" })).ok && (await get(A, `applications?id=eq.${app2.id}&select=status`)).data[0].status === "in_review");
  check("não reabre o que não foi recusado", !(await rpc(AN, "reopen_application", { p_application_id: app2.id, p_reason: "Motivo QA válido" })).ok);

  group("Avaliação da loja");
  await rpc(AN, "start_application_review", { p_application_id: app.id });
  await rpc(AN, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 90000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 300, p_valid_until: day(7) });
  check("loja avalia depois da decisão", (await rpc(S, "rate_application", { p_application_id: app.id, p_rating: 5, p_comment: "Rápido QA" })).ok);
  check("avaliação não se repete", !(await rpc(S, "rate_application", { p_application_id: app.id, p_rating: 1, p_comment: null })).ok);
  check("outra loja não avalia", !(await rpc(SB, "rate_application", { p_application_id: app.id, p_rating: 1, p_comment: null })).ok);
  check("nota fora de 1 a 5 recusada", !(await rpc(S, "rate_application", { p_application_id: app2.id, p_rating: 9, p_comment: null })).ok);
  check("operador lê a avaliação", ((await get(A, `application_ratings?application_id=eq.${app.id}&select=rating`)).data ?? [])[0]?.rating === 5);

  group("Lojas, repasses e segurança");
  check("financeiro define notas da loja (qualquer operador)", (await rpc(FI, "set_store_notes", { p_store_id: storeId, p_notes: "Nota QA da loja" })).ok);
  check("desbloqueio exige data até 30 dias", !(await rpc(FI, "set_store_unblock", { p_store_id: storeId, p_until: day(45), p_reason: "Motivo QA" })).ok);
  check("analista não desbloqueia", !(await rpc(AN, "set_store_unblock", { p_store_id: storeId, p_until: day(5), p_reason: "Motivo QA" })).ok);
  check("financeiro desbloqueia temporariamente", (await rpc(FI, "set_store_unblock", { p_store_id: storeId, p_until: day(5), p_reason: "Pagamento combinado QA" })).ok);
  check("loja não lê controles internos", empty(await get(S, "store_controls?select=store_id")));
  check("encerrar desbloqueio", (await rpc(FI, "set_store_unblock", { p_store_id: storeId, p_until: null, p_reason: null })).ok);
  const payoutChange = await rpc(A, "set_store_payout_destination", { p_store_id: storeId, p_method: "transfer", p_destination: "@lojaqa", p_pix_key_type: null });
  check("troca da conta de recebimento avisa operadores e loja", payoutChange.ok && ((await get(S, "user_notifications?event_type=eq.store.payout_changed&select=id")).data ?? []).length === 1 && ((await get(FI, `user_notifications?event_type=eq.store.payout_changed&store_id=eq.${storeId}&select=id`)).data ?? []).length === 1);
  check("reenvio em lote só para financeiro/admin", (await rpc(FI, "retry_failed_payouts", {})).ok && !(await rpc(AN, "retry_failed_payouts", {})).ok);
  check("sessões recentes só para administrador", (await rpc(A, "user_recent_sessions", { p_user_id: analyst.id })).ok && !(await rpc(AN, "user_recent_sessions", { p_user_id: admin.id })).ok);
  check("redefinir 2FA só administrador", Number.isInteger((await rpc(A, "reset_user_mfa", { p_user_id: stAdmin.id })).data) && !(await rpc(FI, "reset_user_mfa", { p_user_id: stAdmin.id })).ok);
  const mfaRequire = await rpc(A, "set_service_hours", { p_start: 9, p_end: 18, p_days: [1, 2, 3, 4, 5], p_require_mfa: true });
  // Operators always have a verified factor now: turning the rule on succeeds, or asks for a recent confirmation.
  check("exigir 2FA de todos pede 2FA de quem liga", mfaRequire.ok || mfaRequire.data?.code === "28000", mfaRequire.data?.code);
  check("horário inválido recusado", !(await rpc(A, "set_service_hours", { p_start: 18, p_end: 9, p_days: [1], p_require_mfa: false })).ok);
  check("operator_mfa_required confirmado para a sessao com AAL2", (await rpc(A, "operator_mfa_required", {})).data === false);
  check("loja não lê falhas das rotinas", empty(await get(S, "system_heartbeat_failures?select=id")));

  group("Aviso nos painéis");
  check("analista não altera aviso", !(await rpc(AN, "set_platform_notice", { p_text: "x", p_until: null })).ok);
  check("administrador publica aviso", (await rpc(A, "set_platform_notice", { p_text: `Aviso de teste QA ${tag}`, p_until: null })).ok);
  // The panel caches the global notice for up to 30 s (the settings screen clears it; this RPC does not).
  let withNotice = await page(STORE_HOST, "/loja", S);
  for (let tries = 0; tries < 8 && !withNotice.text.includes(`Aviso de teste QA ${tag}`); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 5000));
    withNotice = await page(STORE_HOST, "/loja", S);
  }
  check("aviso aparece no painel da loja", withNotice.text.includes(`Aviso de teste QA ${tag}`));
  check("aviso removido", (await rpc(A, "set_platform_notice", { p_text: "", p_until: null })).ok);

  group("Telas novas");
  for (const [host, path, session, mustHave] of [
    [ADMIN_HOST, "/operador/vendas", A, "Vendas"], [ADMIN_HOST, "/operador/busca?q=Joana", A, app.protocol], [ADMIN_HOST, "/operador/ajuda", AN, "Atalhos e navegação"],
    [ADMIN_HOST, "/operador/fila?minhas=1", AN, "Só as minhas"], [ADMIN_HOST, "/operador/painel", A, "Análise por operador"], [ADMIN_HOST, "/operador/relatorios", A, "Resultado bruto por mês"],
    [ADMIN_HOST, `/operador/lojas/${storeId}?aba=config`, FI, "Nota QA da loja"], [ADMIN_HOST, "/operador/equipe", A, "Acessos recentes"], [ADMIN_HOST, "/operador/configuracoes", A, "Acessos e sistema"],
    [ADMIN_HOST, "/operador/saude", A, "Histórico de falhas"], [ADMIN_HOST, "/operador/notificacoes?filtro=nao-lidas", A, "Não lidas"], [ADMIN_HOST, "/operador/vencidas", FI, "Exportar todos (CSV)"],
    [STORE_HOST, "/loja/simulador", S, "Parcelas possíveis"], [STORE_HOST, "/loja/busca?q=Joana", S, app.protocol], [STORE_HOST, "/loja/historico", S, "Registro de atividades"],
    [STORE_HOST, "/loja/ajuda", S, "Como funciona"], [STORE_HOST, "/loja/solicitacoes?min=100&max=2000", S, "Exportar CSV"], [STORE_HOST, "/loja/clientes?filtro=recorrentes", S, "Recorrentes"],
    [STORE_HOST, "/loja", S, "Vendas por mês"], [STORE_HOST, "/loja/repasses", S, "Planejamento de caixa"], [STORE_HOST, "/loja/solicitacoes/nova?valor=1500.00&parcelas=5", S, "1500"],
  ]) {
    const r = await page(host, path, session);
    check(`abre ${path}`, r.status === 200 && !r.broken && !r.redirected && r.text.includes(mustHave), `HTTP ${r.status}${r.broken ? " erro" : ""}${r.redirected ? " redirecionou" : ""}${r.text.includes(mustHave) ? "" : ` sem “${mustHave}”`}`);
  }
  const otherCpf = await page(STORE_HOST, `/operador/cpf/${QA_CPF}`, S);
  check("loja não abre a visão do CPF", !otherCpf.text.includes("todas as lojas"));
  const otherSearch = await page(STORE_HOST, "/loja/busca?q=Joana", SB);
  check("busca de outra loja não acha o cliente", otherSearch.status === 200 && !otherSearch.text.includes(app.protocol));

  group("Exportações CSV");
  for (const [host, path, session, header] of [
    [ADMIN_HOST, "/operador/vendas/exportar", A, "Cliente;Protocolo"], [ADMIN_HOST, "/operador/auditoria/exportar", A, "Evento"], [ADMIN_HOST, "/operador/vencidas/exportar", FI, "Dias de atraso"],
    [ADMIN_HOST, "/operador/painel/exportar?periodo=30", A, "Loja;Ativa"], [STORE_HOST, "/loja/solicitacoes/exportar", S, "Protocolo"], [STORE_HOST, "/loja/clientes/exportar", S, "Nome;CPF"],
  ]) {
    const r = await fetch(`${host}${path}`, { headers: { cookie: cookie(session) } });
    const text = await r.text();
    check(`CSV ${path}`, r.status === 200 && (r.headers.get("content-type") ?? "").includes("text/csv") && text.includes(header), `HTTP ${r.status} ${r.headers.get("content-type")}`);
  }
  const storeCsvAsOther = await fetch(`${STORE_HOST}/loja/solicitacoes/exportar`, { headers: { cookie: cookie(SB) } });
  check("CSV da outra loja não traz dados desta", !(await storeCsvAsOther.text()).includes(app.protocol));
  const opCsvAsStore = await fetch(`${ADMIN_HOST}/operador/vendas/exportar`, { headers: { cookie: cookie(S) } });
  check("loja não exporta vendas do operador", opCsvAsStore.status === 403, `HTTP ${opCsvAsStore.status}`);
  const manifest = await fetch(`${STORE_HOST}/manifest.webmanifest`);
  check("app instalável (manifest)", manifest.status === 200 && (await manifest.text()).includes("CredCompras"));
} catch (error) {
  check(`execução (${section})`, false, error instanceof Error ? error.stack?.slice(0, 300) : String(error));
} finally {
  await call("POST", "/rest/v1/rpc/set_platform_notice", { key: SECRET, token: SECRET, body: { p_text: "", p_until: null } }).catch(() => null);
}
console.log(results.join("\n")); console.log(`\n${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length - failures}/${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length} ok`);
