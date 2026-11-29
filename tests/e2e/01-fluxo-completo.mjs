// Full regression in production with QA data only (stores loja-teste-qa-*, users qa-*@example.com).
import { randomUUID, randomBytes } from "node:crypto";
import { manualWriteoff } from "./_manual-writeoff.mjs";
import { formatCpf, freshCpf, maskCpf } from "./_ids.mjs";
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
async function appPost(host, path, body) {
  const r = await fetch(`${host}${path}`, { method: "POST", headers: { Origin: host, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
}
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
  group("Configuração: papéis e lojas");
  const admin = await makeOperator("admin", "admin"), analyst = await makeOperator("analista", "analyst"), finance = await makeOperator("financeiro", "finance");
  const A = admin.session, AN = analyst.session, FI = finance.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  check("administrador cadastra lojas", typeof storeId === "string" && typeof storeB === "string");
  const analystStore = await rpc(AN, "create_store", { p_name: `Loja Teste QA X ${tag}`, p_slug: `loja-teste-qa-x-${tag}` });
  check("analista não cadastra loja", !analystStore.ok);
  const stAdmin = await makeUser("loja-admin"), stStaff = await makeUser("loja-func"), stB = await makeUser("lojab");
  await rpc(A, "assign_store_membership", { p_user_id: stAdmin.id, p_store_id: storeId, p_role: "store_admin" });
  stAdmin.session = await enrollQaMfa(call, stAdmin.session);
  await rpc(A, "assign_store_membership", { p_user_id: stStaff.id, p_store_id: storeId, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: stB.id, p_store_id: storeB, p_role: "store_admin" });
  stB.session = await enrollQaMfa(call, stB.session);
  // Sessions issued before the membership still work (membership is read per request).
  const S = stStaff.session, SA = stAdmin.session, SB = stB.session;

  group("Solicitação de crédito (loja → analista)");
  const up = async (appId, type, month) => { const path = `${storeId}/${appId}/${randomUUID()}.png`; const r = await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } }); if (!r.ok) throw new Error(`upload ${r.status}`); return { document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month }; };
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001); the app uploads in sequence too.
  const upStatements = async (appId) => { const list = []; for (const month of months) list.push(await up(appId, "bank_statement", month)); return list; };
  const customerRes = await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: stStaff.id, full_name: "Joana da Silva QA", cpf: QA_CPF, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${QA_CPF}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } });
  const customer = customerRes.data?.[0];
  check("funcionário cadastra cliente", Boolean(customer?.id), JSON.stringify(customerRes.data).slice(0, 160));
  const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: stStaff.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data[0];
  const docs = [await up(app.id, "identity", null), await up(app.id, "address", null), ...(await upStatements(app.id)), await up(app.id, "payslip", null)];
  const submit = await rpc(S, "submit_application", { p_application_id: app.id, p_documents: docs });
  check("solicitação enviada com documentos", submit.ok, JSON.stringify(submit.data).slice(0, 160));
  check("outra loja não vê a solicitação", empty(await get(SB, `applications?id=eq.${app.id}&select=id`)));
  check("outra loja não vê o cliente", empty(await get(SB, `customers?id=eq.${customer.id}&select=id`)));
  const fila = await page(ADMIN_HOST, "/operador/fila", AN);
  check("fila de análise mostra a solicitação", fila.status === 200 && fila.text.includes(app.protocol), `HTTP ${fila.status}`);
  const finReview = await rpc(FI, "start_application_review", { p_application_id: app.id });
  check("financeiro não assume análise", !finReview.ok);
  check("analista assume análise", (await rpc(AN, "start_application_review", { p_application_id: app.id })).ok);

  group("Restrição interna de CPF");
  check("financeiro não inclui CPF", !(await rpc(FI, "add_cpf_restriction", { p_cpf: QA_CPF, p_reason: "Teste QA" })).ok);
  const restrictionRes = await rpc(AN, "add_cpf_restriction", { p_cpf: formatCpf(QA_CPF), p_reason: "Teste QA: documento divergente" });
  check("analista inclui CPF (com máscara)", restrictionRes.ok && typeof restrictionRes.data === "string", JSON.stringify(restrictionRes.data).slice(0, 120));
  const dup = await rpc(AN, "add_cpf_restriction", { p_cpf: QA_CPF, p_reason: "Outro motivo QA" });
  check("CPF duplicado é recusado", !dup.ok && dup.data?.code === "23505", dup.data?.code);
  check("loja não lê a lista de restrição", empty(await get(SA, "cpf_restrictions?select=id")));
  const opDetail = await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}`, AN);
  check("análise mostra aviso de CPF restrito", opDetail.text.includes("CPF na lista interna de restrição") && opDetail.text.includes("documento divergente"));
  const stDetail0 = await page(STORE_HOST, `/loja/solicitacoes/${app.id}`, S);
  check("loja não vê o aviso de restrição", stDetail0.status === 200 && !stDetail0.text.includes("lista interna"));
  const restrPage = await page(ADMIN_HOST, "/operador/restricoes", AN);
  check("página de restrições lista o CPF e a solicitação aberta", restrPage.text.includes(maskCpf(QA_CPF)) && restrPage.text.includes(app.protocol));
  const approve = await rpc(AN, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: "Aprovado em teste apesar do aviso", p_approved_sale_amount_cents: 90000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 300, p_valid_until: day(7) });
  check("decisão continua humana: analista aprova mesmo com aviso", approve.ok, JSON.stringify(approve.data).slice(0, 160));

  group("Contrato, venda e portal do cliente");
  check("analista não altera modelo de contrato", !(await rpc(AN, "save_contract_template", { p_body: "x".repeat(60) })).ok);
  const tpl = await rpc(A, "save_contract_template", { p_body: "QA MODELO DE TESTE {{cliente}} CPF {{cpf}} valor {{valor_venda}} em {{parcelas}}x. Vencimentos: {{vencimentos}}. Multa {{multa}} juros {{juros}}. Total a prazo {{total_a_prazo}}. Multa {{multa}}, juros {{juros}}, CET {{cet_anual}}. Credora {{credora}} ({{documento_credora}})." });
  check("administrador salva modelo de contrato", tpl.ok);
  const saleRes = await rpc(S, "complete_sale", { p_application_id: app.id, p_first_due_on: day(20) });
  const saleId = saleRes.data;
  check("loja conclui a venda", saleRes.ok && typeof saleId === "string", JSON.stringify(saleRes.data).slice(0, 160));
  const inst = (await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=id,installment_number,amount_cents,due_on,status&order=installment_number`)).data;
  check("3 parcelas criadas", inst.length === 3);
  const contract = (await rpc(S, "read_audited_sale_contract", { p_sale_id: saleId })).data?.[0];
  check("contrato gerado com valores em reais", contract?.status === "pending" && contract.body.includes("R$ 900,00") && contract.body.includes(formatCpf(QA_CPF)));
  check("outra loja não vê o contrato", empty(await get(SB, `sale_contracts?sale_id=eq.${saleId}&select=id`)));
  const link = (await rpc(S, "create_portal_link", { p_sale_id: saleId })).data;
  const portal = await page(STORE_HOST, `/c/${link}`);
  check("portal abre sem login e mostra contrato", portal.status === 200 && portal.text.includes("Termo de aceite da compra") && portal.text.includes("Aceitar contrato"));
  check("portal com noindex e sem cache", (portal.headers.get("x-robots-tag") ?? "").includes("noindex") && (portal.headers.get("cache-control") ?? "").includes("no-store"));
  const missingConsent = await appPost(STORE_HOST, "/api/contratos/aceite", { token: link, full_name: "Joana da Silva QA", sha256: contract.body_sha256, accepted: false });
  check("portal requires explicit consent", missingConsent.status === 400 && missingConsent.data.result === "consent_required", JSON.stringify(missingConsent.data));
  const accept = await appPost(STORE_HOST, "/api/contratos/aceite", { token: link, full_name: "Joana da Silva QA", sha256: contract.body_sha256, accepted: true });
  check("customer accepts contract with PDF digest", accept.data.result === "accepted", JSON.stringify(accept.data));
  const evidence = (await service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleId}&select=accepted_pdf_sha256,accepted_channel`)).data?.[0];
  check("acceptance PDF hash persisted", /^[0-9a-f]{64}$/.test(evidence?.accepted_pdf_sha256 ?? "") && evidence.accepted_channel === "portal_link");
  check("link inválido não abre o portal", (await call("POST", "/rest/v1/rpc/portal_view", { body: { p_token: "A".repeat(43) } })).data === null);

  group("Boletos, baixa e repasse");
  check("analista não registra boleto", !(await rpc(AN, "register_installment_boleto", { p_installment_id: inst[0].id, p_boleto_url: "https://example.com/qa.pdf", p_digitable_line: null })).ok);
  check("loja não registra boleto", !(await rpc(S, "register_installment_boleto", { p_installment_id: inst[0].id, p_boleto_url: "https://example.com/qa.pdf", p_digitable_line: null })).ok);
  // Keep installment 1 without a manually registered boleto so the cash write-off is a valid path.
  for (const item of inst.slice(1)) await rpc(FI, "register_installment_boleto", { p_installment_id: item.id, p_boleto_url: `https://example.com/qa-${item.installment_number}.pdf`, p_digitable_line: "00190000090000000000000000000000000000000000000" });
  const jobs = (await service("GET", `/rest/v1/notification_jobs?installment_id=in.(${inst.map((x) => x.id).join(",")})&select=id,status`)).data ?? [];
  check("financeiro registra boletos e lembretes são agendados", jobs.length >= 2, `${jobs.length} lembrete(s)`);
  // The store tries the write-off directly; only finance (with the second confirmation) may settle an installment.
  const storeWriteoff = await rpc(S, "mark_installment_paid", {
    p_installment_id: inst[0].id, p_paid_on: day(0), p_note: "QA", p_received_cents: null, p_reservation_id: null,
  });
  check("loja não dá baixa (permissão verificada)", !storeWriteoff.ok && storeWriteoff.data?.code === "42501", JSON.stringify(storeWriteoff.data).slice(0, 160));
  const paid = await manualWriteoff(service, rpc, FI, "installment", inst[0].id, { p_installment_id: inst[0].id, p_paid_on: day(0), p_note: "QA", p_received_cents: null });
  check("financeiro dá baixa", paid.ok, JSON.stringify(paid.data).slice(0, 160));
  const payouts = (await get(SA, `store_payouts?sale_id=eq.${saleId}&select=amount_cents,status`)).data ?? [];
  check("repasse gerado e visível para a loja", payouts.length === 1 && payouts[0].amount_cents > 0);
  check("outra loja não vê o repasse", empty(await get(SB, `store_payouts?sale_id=eq.${saleId}&select=id`)));
  const notif = (await get(SA, "user_notifications?event_type=eq.payout.created&select=id")).data ?? [];
  check("loja notificada do repasse", notif.length >= 1);

  group("Vencidas e fila de cobrança");
  await service("PATCH", `/rest/v1/installments?id=eq.${inst[1].id}`, { due_on: day(-12) }, { Prefer: "return=minimal" });
  const overduePage = await page(ADMIN_HOST, `/operador/vencidas?sel=${inst[1].id}`, FI); // actions live in the side pane of the chosen row
  check("vencidas lista a parcela atrasada com formulário de contato", overduePage.text.includes("Joana da Silva QA") && overduePage.text.includes("Registrar contato") && overduePage.text.includes("Promessas até hoje"));
  const noDate = await rpc(FI, "record_collection_contact", { p_sale_id: saleId, p_installment_id: inst[1].id, p_channel: "phone", p_outcome: "promised", p_promised_on: null, p_note: null });
  check("promessa sem data é recusada", !noDate.ok);
  const farDate = await rpc(FI, "record_collection_contact", { p_sale_id: saleId, p_installment_id: inst[1].id, p_channel: "phone", p_outcome: "promised", p_promised_on: day(90), p_note: null });
  check("promessa além de 60 dias é recusada", !farDate.ok);
  check("analista não registra contato", !(await rpc(AN, "record_collection_contact", { p_sale_id: saleId, p_installment_id: inst[1].id, p_channel: "phone", p_outcome: "no_answer", p_promised_on: null, p_note: null })).ok);
  check("contato sem resposta registrado", (await rpc(FI, "record_collection_contact", { p_sale_id: saleId, p_installment_id: inst[1].id, p_channel: "whatsapp", p_outcome: "no_answer", p_promised_on: null, p_note: "Mensagem sem resposta" })).ok);
  const promise = await rpc(FI, "record_collection_contact", { p_sale_id: saleId, p_installment_id: inst[1].id, p_channel: "phone", p_outcome: "promised", p_promised_on: day(3), p_note: "Paga na sexta" });
  check("promessa de pagamento registrada", promise.ok, JSON.stringify(promise.data).slice(0, 120));
  check("loja não lê contatos de cobrança", empty(await get(SA, `collection_contacts?sale_id=eq.${saleId}&select=id`)));
  const overdue2 = await page(ADMIN_HOST, "/operador/vencidas", FI);
  check("fila mostra a promessa como último contato", overdue2.text.includes("Prometeu pagar em"));
  const saleHistory = await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}?aba=cobranca`, A);
  check("tela da venda mostra o histórico de contatos", saleHistory.text.includes("Cobrança: histórico de contatos") && saleHistory.text.includes("Paga na sexta") && saleHistory.text.includes("Mensagem sem resposta"));
  const audit = (await service("GET", `/rest/v1/audit_events?store_id=eq.${storeId}&event_type=eq.collection.contact&select=id`)).data ?? [];
  check("contatos registrados na auditoria", audit.length === 2);

  group("Acordo de renegociação");
  // A manually registered boleto blocks a renegotiation (no double charge); the QA case starts from an installment without one.
  await service("PATCH", `/rest/v1/installments?id=eq.${inst[1].id}`, { boleto_url: null, digitable_line: null }, { Prefer: "return=minimal" });
  const ag = await rpc(FI, "create_agreement", { p_sale_id: saleId, p_installment_ids: [inst[1].id], p_discount_bps: 0, p_entry_cents: 0, p_installment_count: 2, p_first_due_on: day(10), p_note: "QA" });
  check("financeiro cria acordo da parcela vencida", ag.ok, JSON.stringify(ag.data).slice(0, 160));
  const agStore = (await get(SA, `agreements?sale_id=eq.${saleId}&select=id,status`)).data ?? [];
  check("loja vê o acordo", agStore.length === 1 && agStore[0].status === "active");
  check("loja notificada do acordo", ((await get(SA, "user_notifications?event_type=eq.agreement.created&select=id")).data ?? []).length >= 1);
  check("acordo cancelado devolve as parcelas", (await rpc(FI, "cancel_agreement", { p_agreement_id: ag.data, p_reason: "Teste QA de cancelamento" })).ok);

  group("Suporte (chamados)");
  const ticketRes = await rpc(S, "open_support_ticket", { p_subject: "Dúvida sobre o repasse QA", p_body: "Quando cai o repasse da parcela 1?", p_application_id: app.id, p_store_id: null });
  const ticket = ticketRes.data;
  check("funcionário abre chamado vinculado à solicitação", ticketRes.ok && typeof ticket === "string", JSON.stringify(ticketRes.data).slice(0, 160));
  check("loja não abre chamado para outra loja", !(await rpc(S, "open_support_ticket", { p_subject: "Teste", p_body: "x", p_application_id: null, p_store_id: storeB })).ok);
  check("loja não grava chamado direto na tabela", !(await call("POST", "/rest/v1/support_tickets", { token: S.access_token, body: { store_id: storeId, subject: "direto", status: "closed" } })).ok);
  check("solicitação de outra loja não pode ser vinculada", !(await rpc(SB, "open_support_ticket", { p_subject: "Teste QA", p_body: "x", p_application_id: app.id, p_store_id: null })).ok);
  const opNotif = (await get(FI, `user_notifications?event_type=eq.support.message&store_id=eq.${storeId}&select=href`)).data ?? [];
  check("operadores notificados do chamado", opNotif.length >= 1 && opNotif[0].href === `/operador/suporte/${ticket}`);
  check("outra loja não vê o chamado", empty(await get(SB, `support_tickets?id=eq.${ticket}&select=id`)) && empty(await get(SB, `support_messages?ticket_id=eq.${ticket}&select=id`)));
  check("outra loja não responde o chamado", !(await rpc(SB, "reply_support_ticket", { p_ticket_id: ticket, p_body: "intrusa" })).ok);
  check("analista responde", (await rpc(AN, "reply_support_ticket", { p_ticket_id: ticket, p_body: "O repasse sai em até 2 dias úteis." })).ok);
  const afterReply = (await get(SA, `support_tickets?id=eq.${ticket}&select=status`)).data?.[0];
  check("chamado fica como respondido", afterReply?.status === "answered");
  check("loja notificada da resposta", ((await get(SA, "user_notifications?event_type=eq.support.message&select=id")).data ?? []).length >= 1);
  const storeThread = await page(STORE_HOST, `/loja/suporte/${ticket}`, SA);
  check("loja vê a conversa", storeThread.status === 200 && storeThread.text.includes("O repasse sai em até 2 dias úteis.") && storeThread.text.includes("Quando cai o repasse"));
  // Answered tickets leave the default "to answer" view; the full list still shows them.
  const opInbox = await page(ADMIN_HOST, "/operador/suporte?filtro=todos", FI);
  check("caixa do operador lista o chamado", opInbox.text.includes("Dúvida sobre o repasse QA"));
  check("loja encerra o chamado", (await rpc(SA, "close_support_ticket", { p_ticket_id: ticket })).ok);
  await rpc(S, "reply_support_ticket", { p_ticket_id: ticket, p_body: "Mais uma dúvida" });
  check("nova mensagem reabre o chamado", (await get(SA, `support_tickets?id=eq.${ticket}&select=status`)).data?.[0]?.status === "open");
  const opTicket = await rpc(A, "open_support_ticket", { p_subject: "Atualize os dados bancários QA", p_body: "Precisamos da conta de recebimento.", p_application_id: null, p_store_id: storeB });
  check("operador abre chamado para uma loja", opTicket.ok && ((await get(SB, `support_tickets?id=eq.${opTicket.data}&select=id`)).data ?? []).length === 1);

  group("Mensagens ao cliente");
  check("analista não altera mensagens", !(await rpc(AN, "save_message_template", { p_key: "email_reminder", p_subject: "Assunto QA", p_body: "Texto de teste QA com {{nome}} e {{valor}}." })).ok);
  check("texto curto é recusado", !(await rpc(A, "save_message_template", { p_key: "whatsapp_reminder", p_subject: null, p_body: "curto" })).ok);
  check("e-mail sem assunto é recusado", !(await rpc(A, "save_message_template", { p_key: "email_reminder", p_subject: null, p_body: "Texto de teste QA com {{nome}} e {{valor}}." })).ok);
  check("administrador salva modelo de WhatsApp", (await rpc(A, "save_message_template", { p_key: "whatsapp_reminder", p_subject: null, p_body: "QA: Oi {{nome}}, sua parcela de {{valor}} vence em {{vencimento}}.\n\nLinha: {{linha_digitavel}}" })).ok);
  const msgPage = await page(ADMIN_HOST, "/operador/mensagens?texto=whatsapp_reminder", A);
  check("prévia usa o texto salvo", msgPage.text.includes("QA: Oi Maria, sua parcela de R$ 150,00") && msgPage.text.includes("Texto próprio · salvo em"));
  check("analista não abre a página de mensagens", !(await page(ADMIN_HOST, "/operador/mensagens?texto=whatsapp_reminder", AN)).text.includes("QA: Oi Maria"));
  check("voltar ao padrão remove o texto próprio", (await rpc(A, "save_message_template", { p_key: "whatsapp_reminder", p_subject: null, p_body: null })).ok && empty(await service("GET", "/rest/v1/message_templates?key=eq.whatsapp_reminder&select=key")));

  group("Relatórios");
  const report = await rpc(FI, "financial_report", { p_from: day(-30), p_to: day(0) });
  check("relatório financeiro para operador", report.ok, JSON.stringify(report.data).slice(0, 120));
  check("loja não acessa relatório financeiro", !(await rpc(SA, "financial_report", { p_from: day(-30), p_to: day(0) })).ok);
  check("carteira por atraso para operador", (await rpc(AN, "receivables_aging", {})).ok);
  check("loja não acessa carteira geral", !(await rpc(SA, "receivables_aging", {})).ok);
  const csv = await fetch(`${ADMIN_HOST}/operador/relatorios/exportar`, { headers: { cookie: cookie(A) } });
  check("exportação CSV do relatório", csv.status === 200 && (csv.headers.get("content-type") ?? "").includes("csv"), `HTTP ${csv.status} ${csv.headers.get("content-type")}`);

  group("Telas do operador (administrador)");
  for (const path of ["/operador/fila", "/operador/solicitacoes", "/operador/lojas", `/operador/lojas/${storeId}`, "/operador/painel", "/operador/relatorios", "/operador/vencidas", "/operador/cobrancas", "/operador/cobrancas/lembretes", "/operador/repasses", "/operador/mensalidades", "/operador/suporte", `/operador/suporte/${ticket}`, "/operador/restricoes", "/operador/mensagens", "/operador/whatsapp", "/operador/configuracoes", "/operador/equipe", "/operador/auditoria", "/operador/saude", "/operador/notificacoes", "/operador/conta", `/operador/solicitacoes/${app.id}`, `/crediario/carnes/${saleId}`]) {
    const r = await page(ADMIN_HOST, path, A);
    check(`abre ${path}`, r.status === 200 && !r.broken && !r.redirected, `HTTP ${r.status}${r.broken ? " erro" : ""}${r.redirected ? " redirecionou" : ""}`);
  }
  group("Telas do operador (papéis restritos)");
  for (const path of ["/operador/equipe", "/operador/configuracoes", "/operador/mensagens"]) {
    const r = await page(ADMIN_HOST, path, AN);
    check(`analista é desviado de ${path}`, r.redirected || r.text.includes("sem-permissao"));
  }
  // CPF restrictions belong to the credit team; finance opens the queue, collections and support.
  for (const path of ["/operador/fila", "/operador/vencidas", "/operador/suporte"]) {
    const r = await page(ADMIN_HOST, path, FI);
    check(`financeiro abre ${path}`, r.status === 200 && !r.broken && !r.redirected);
  }

  group("Telas da loja");
  for (const path of ["/loja", "/loja/solicitacoes", "/loja/solicitacoes/nova", `/loja/solicitacoes/${app.id}`, "/loja/clientes", "/loja/repasses", "/loja/mensalidade", "/loja/perfil", "/loja/equipe", "/loja/suporte", `/loja/suporte/${ticket}`, "/loja/notificacoes", "/loja/conta", `/crediario/carnes/${saleId}`]) {
    const r = await page(STORE_HOST, path, SA);
    check(`responsável abre ${path}`, r.status === 200 && !r.broken && !r.redirected, `HTTP ${r.status}${r.broken ? " erro" : ""}${r.redirected ? " redirecionou" : ""}`);
  }
  const staffTeam = await page(STORE_HOST, "/loja/equipe", S);
  check("funcionário não gerencia equipe", staffTeam.redirected || !staffTeam.text.includes("Convidar"));
  const otherSale = await page(STORE_HOST, `/loja/solicitacoes/${app.id}`, SB);
  check("outra loja não abre a solicitação", otherSale.status === 404 || otherSale.text.includes("não encontrad") || otherSale.text.includes("404"));
  const crossPanel = await page(STORE_HOST, "/operador/fila", SA);
  check("loja não entra no painel do operador", !crossPanel.text.includes("Fila de análise</h1>"));

  group("Cancelamento e segurança");
  const cancellationReservation = await rpc(FI, "reserve_sale_cancellation", { p_sale_id: saleId, p_request_id: null });
  // While the boleto routine is creating a charge for this sale, the database holds the cancellation (expected guard).
  const chargeInProgress = !cancellationReservation.ok && cancellationReservation.data?.message === "sale_payment_creation_in_progress";
  check("financeiro reserva o cancelamento", cancellationReservation.ok || chargeInProgress, JSON.stringify(cancellationReservation.data).slice(0, 120));
  const cancel = await rpc(FI, "cancel_sale", { p_sale_id: saleId, p_reason: "Teste QA de cancelamento" });
  // With the Asaas sandbox on, the boleto routine may already have issued charges for this sale: the app cancels them
  // first (covered by sandbox-asaas.mjs) and the database refuses a direct cancellation meanwhile.
  const asaasGuard = !cancel.ok && (cancel.data?.message === "sale_has_active_asaas_charge"
    || (chargeInProgress && cancel.data?.message === "sale_cancellation_reservation_required"));
  check("financeiro cancela a venda", cancel.ok || asaasGuard, JSON.stringify(cancel.data).slice(0, 120));
  if (cancel.ok) {
    const afterCancel = (await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=status&order=installment_number`)).data.map((x) => x.status);
    check("parcela paga mantida e abertas canceladas", afterCancel[0] === "paid" && afterCancel.slice(1).every((x) => x === "cancelled"), afterCancel.join(","));
    const pendingJobs = (await service("GET", `/rest/v1/notification_jobs?installment_id=in.(${inst.map((x) => x.id).join(",")})&status=eq.scheduled&select=id`)).data ?? [];
    check("lembretes pendentes cancelados", pendingJobs.length === 0, `${pendingJobs.length} pendente(s)`);
  }
  check("contrato aceito continua íntegro", (await service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleId}&select=status`)).data?.[0]?.status === "accepted");
  for (const route of ["notificacoes", "repasses", "saude"]) {
    const r = await fetch(`${ADMIN_HOST}/api/cron/${route}`, { method: "POST" });
    check(`cron ${route} exige segredo`, r.status === 401, `HTTP ${r.status}`);
  }
  const anonTables = await Promise.all(["support_tickets", "collection_contacts", "cpf_restrictions", "message_templates", "sale_contracts", "customers"].map((t) => call("GET", `/rest/v1/${t}?select=*&limit=1`)));
  check("anônimo não lê tabelas internas", anonTables.every((r) => !r.ok || (Array.isArray(r.data) && r.data.length === 0)), anonTables.map((r) => r.status).join(","));
  const home = await fetch(`${STORE_HOST}/entrar`);
  check("cabeçalhos de segurança", Boolean(home.headers.get("x-frame-options") || (home.headers.get("content-security-policy") ?? "").includes("frame-ancestors")) && home.headers.get("x-content-type-options") === "nosniff");
  const health = await page(ADMIN_HOST, "/operador/saude", A);
  check("saúde do sistema sem rotinas atrasadas", health.status === 200 && !health.text.includes("Atrasada"), health.text.match(/Atrasad[^<]{0,60}/)?.[0] ?? "");

  check("analista retira o CPF da lista", (await rpc(AN, "remove_cpf_restriction", { p_id: restrictionRes.data, p_reason: "Fim do teste QA" })).ok);
} catch (error) {
  check(`execução (${section})`, false, error instanceof Error ? error.stack?.slice(0, 300) : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length - failures}/${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length} ok`);
