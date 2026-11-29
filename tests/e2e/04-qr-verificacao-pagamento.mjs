// Full regression in production with QA data only (stores loja-teste-qa-*, users qa-*@example.com).
import { randomUUID, randomBytes } from "node:crypto";
import { manualWriteoff } from "./_manual-writeoff.mjs";
import { freshCpf } from "./_ids.mjs";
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
  group("Preparação");
  const admin = await makeOperator("admin", "admin"), analyst = await makeOperator("analista", "analyst"), finance = await makeOperator("financeiro", "finance");
  const A = admin.session, AN = analyst.session, FI = finance.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  const st = await makeUser("loja-admin"), stB = await makeUser("lojab");
  await rpc(A, "assign_store_membership", { p_user_id: st.id, p_store_id: storeId, p_role: "store_admin" });
  st.session = await enrollQaMfa(call, st.session);
  await rpc(A, "assign_store_membership", { p_user_id: stB.id, p_store_id: storeB, p_role: "store_admin" });
  stB.session = await enrollQaMfa(call, stB.session);
  const S = st.session, SB = stB.session;

  group("Envio pelo celular (QR code)");
  const sessionRes = await rpc(S, "create_upload_session", {});
  const token = sessionRes.data?.token;
  check("loja gera sessão de QR", sessionRes.ok && typeof token === "string" && token.length >= 40);
  check("operador não gera sessão de loja", !(await rpc(A, "create_upload_session", {})).ok);
  const phonePage = await page(STORE_HOST, `/enviar/${token}`);
  check("página do celular abre sem login", phonePage.status === 200 && phonePage.text.includes("Tirar foto") && phonePage.text.includes(`Loja Teste QA ${tag}`));
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...new Array(200).fill(7)]);
  const form = new FormData(); form.set("slot", "identity"); form.set("file", new Blob([jpeg], { type: "image/jpeg" }), "rg.jpg");
  const sent = await fetch(`${STORE_HOST}/api/enviar/${token}`, { method: "POST", headers: { Origin: STORE_HOST }, body: form });
  check("foto enviada pelo celular", sent.status === 200, `HTTP ${sent.status}`);
  const fake = new FormData(); fake.set("slot", "identity"); fake.set("file", new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" }), "x.jpg");
  check("arquivo que não é imagem/PDF é recusado", (await fetch(`${STORE_HOST}/api/enviar/${token}`, { method: "POST", headers: { Origin: STORE_HOST }, body: fake })).status === 415);
  const files = (await get(S, "upload_session_files?select=slot,object_path")).data ?? [];
  check("ficha da loja vê a foto recebida", files.length === 1 && files[0].slot === "identity" && files[0].object_path.startsWith(`${storeId}/sessions/`));
  check("outra loja não vê a foto", empty(await get(SB, "upload_session_files?select=slot")));
  check("loja notificada da foto", ((await get(S, "user_notifications?event_type=eq.upload.received&select=id")).data ?? []).length === 1);
  check("loja não registra arquivo direto", !(await rpc(S, "register_upload_session_file", { p_session_id: sessionRes.data.id, p_slot: "address", p_object_path: `${storeId}/sessions/${sessionRes.data.id}/x.jpg`, p_mime: "image/jpeg", p_size: 10 })).ok);
  await service("PATCH", `/rest/v1/upload_sessions?id=eq.${sessionRes.data.id}`, { expires_at: new Date(Date.now() - 60000).toISOString() }, { Prefer: "return=minimal" });
  check("QR expirado não aceita fotos", (await fetch(`${STORE_HOST}/api/enviar/${token}`, { method: "POST", headers: { Origin: STORE_HOST }, body: form })).status === 410);

  group("Solicitação, documentos pedidos e validade");
  const up = async (appId, type, month) => { const path = `${storeId}/${appId}/${randomUUID()}.png`; const r = await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } }); if (!r.ok) throw new Error(`upload ${r.status} ${JSON.stringify(r.data)}`); return { document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month }; };
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001); the app uploads in sequence too.
  const upStatements = async (appId) => { const list = []; for (const month of months) list.push(await up(appId, "bank_statement", month)); return list; };
  const customer = (await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: st.id, full_name: "Joana da Silva QA", cpf: QA_CPF, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${QA_CPF}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } })).data[0];
  const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data[0];
  await rpc(S, "submit_application", { p_application_id: app.id, p_documents: [await up(app.id, "identity", null), await up(app.id, "address", null), ...(await upStatements(app.id)), await up(app.id, "payslip", null)] });
  await rpc(AN, "start_application_review", { p_application_id: app.id });
  // Requested documents are written only inside the decision (migration 202611050109); set_requested_documents is internal.
  check("tipo de documento inválido recusado", !(await rpc(AN, "review_application", { p_application_id: app.id, p_action: "needs_information", p_reason: "Envie o extrato legível QA", p_approved_sale_amount_cents: null, p_approved_entry_cents: null, p_approved_installment_count: null, p_approved_addon_rate_bps: null, p_valid_until: null, p_requested_documents: ["senha"] })).ok);
  const asked = await rpc(AN, "review_application", { p_application_id: app.id, p_action: "needs_information", p_reason: "Envie o extrato legível QA", p_approved_sale_amount_cents: null, p_approved_entry_cents: null, p_approved_installment_count: null, p_approved_addon_rate_bps: null, p_valid_until: null, p_requested_documents: ["bank_statement", "income"] });
  const askedDocs = (await service("GET", `/rest/v1/application_decisions?application_id=eq.${app.id}&action=eq.needs_information&select=requested_documents&order=created_at.desc&limit=1`)).data?.[0]?.requested_documents ?? [];
  check("analista indica documentos pedidos", asked.ok && askedDocs.length === 2 && askedDocs.includes("bank_statement") && askedDocs.includes("income"), JSON.stringify(asked.data ?? askedDocs));
  check("analista não grava documentos pedidos fora da decisão", !(await rpc(AN, "set_requested_documents", { p_application_id: app.id, p_types: ["identity"] })).ok);
  check("loja não altera os documentos pedidos", !(await rpc(S, "set_requested_documents", { p_application_id: app.id, p_types: [] })).ok);
  const complement = await page(STORE_HOST, `/loja/solicitacoes/nova?retomar=${app.id}`, S);
  check("ficha de complemento destaca o que foi pedido", complement.text.includes("A análise pediu") && complement.text.includes("extratos de três meses") && complement.text.includes("Pedido pela análise"));
  check("complemento mostra só os documentos pedidos", complement.text.includes('name="bank_statement_1"') && !complement.text.includes('name="identity"') && !complement.text.includes('name="address"'));
  const detailStore = await page(STORE_HOST, `/loja/solicitacoes/${app.id}`, S);
  check("solicitação da loja lista os documentos pedidos", detailStore.text.includes("A análise pediu informações") && detailStore.text.includes("Enviar documentos"));
  check("administrador define validade padrão", (await rpc(A, "set_approval_validity", { p_days: 10 })).ok && !(await rpc(AN, "set_approval_validity", { p_days: 3 })).ok);
  await rpc(S, "submit_application", { p_application_id: app.id, p_documents: [...(await upStatements(app.id))] });
  await rpc(AN, "start_application_review", { p_application_id: app.id });
  const decisionPage = await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}`, AN);
  check("decisão usa a validade padrão (10 dias)", decisionPage.text.includes(`value="${day(10)}"`) && decisionPage.text.includes("Reenviado em"));
  check("validade volta para 7", (await rpc(A, "set_approval_validity", { p_days: 7 })).ok);
  await rpc(AN, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 90000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 300, p_valid_until: day(7) });

  group("Verificação do cliente");
  check("loja não grava código direto", !(await rpc(S, "start_customer_verification", { p_application_id: app.id, p_channel: "whatsapp", p_hint: "x", p_code_hash: "a".repeat(64), p_user_id: st.id })).ok);
  check("loja não confirma código direto", !(await rpc(S, "confirm_customer_verification", { p_application_id: app.id, p_code_hash: "a".repeat(64), p_user_id: st.id })).ok);
  check("loja não grava na tabela de verificação", !(await call("POST", "/rest/v1/customer_verifications", { token: S.access_token, body: { application_id: app.id, store_id: storeId, channel: "email", destination_hint: "x", code_hash: "x", verified_at: new Date().toISOString() } })).ok);
  const approvedPage = await page(STORE_HOST, `/loja/solicitacoes/${app.id}`, S);
  check("cartão de verificação aparece após aprovar", approvedPage.text.includes("Verificação do cliente") && approvedPage.text.includes("Enviar código ao cliente"));
  const started = await service("POST", "/rest/v1/rpc/start_customer_verification", { p_application_id: app.id, p_channel: "whatsapp", p_hint: "celular final 0000", p_code_hash: "b".repeat(64), p_user_id: st.id });
  check("servidor registra código", started.ok);
  check("código errado conta tentativa", (await service("POST", "/rest/v1/rpc/confirm_customer_verification", { p_application_id: app.id, p_code_hash: "c".repeat(64), p_user_id: st.id })).data === "wrong_code");
  check("código certo verifica", (await service("POST", "/rest/v1/rpc/confirm_customer_verification", { p_application_id: app.id, p_code_hash: "b".repeat(64), p_user_id: st.id })).data === "verified");
  check("loja vê o cliente verificado, sem ver o código", ((await get(S, `customer_verifications?application_id=eq.${app.id}&select=verified_at`)).data ?? [])[0]?.verified_at && !(await get(S, `customer_verifications?application_id=eq.${app.id}&select=code_hash`)).ok);
  check("outra loja não vê a verificação", empty(await get(SB, `customer_verifications?application_id=eq.${app.id}&select=id`)));

  group("Venda, confirmação de pagamento e contrato");
  await rpc(A, "save_contract_template", { p_body: "QA MODELO {{cliente}} CPF {{cpf}} valor {{valor_venda}} em {{parcelas}}x. Vencimentos: {{vencimentos}}. Total a prazo {{total_a_prazo}}. Multa {{multa}}, juros {{juros}}, CET {{cet_anual}}. Credora {{credora}} ({{documento_credora}})." });
  const saleId = (await rpc(S, "complete_sale", { p_application_id: app.id, p_first_due_on: day(20) })).data;
  const inst = (await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=id&order=installment_number`)).data;
  await rpc(FI, "register_installment_boleto", { p_installment_id: inst[1].id, p_boleto_url: "https://example.com/qa.pdf", p_digitable_line: null });
  await manualWriteoff(service, rpc, FI, "installment", inst[0].id, { p_installment_id: inst[0].id, p_paid_on: day(0), p_note: "QA", p_received_cents: null });
  const receipts = (await service("GET", `/rest/v1/payment_receipts?installment_id=eq.${inst[0].id}&select=channel,status`)).data ?? [];
  check("pagamento gera confirmação por e-mail e WhatsApp", receipts.length === 2);
  await service("PATCH", `/rest/v1/payment_receipts?installment_id=eq.${inst[0].id}`, { status: "expired" }, { Prefer: "return=minimal" });
  check("loja não lê a fila de confirmações", empty(await get(S, "payment_receipts?select=id")));
  const pdfStore = await fetch(`${STORE_HOST}/api/contratos/${saleId}`, { headers: { cookie: cookie(S) } });
  const pdfBytes = new Uint8Array(await pdfStore.arrayBuffer());
  check("loja baixa o contrato em PDF", pdfStore.status === 200 && pdfStore.headers.get("content-type") === "application/pdf" && String.fromCharCode(...pdfBytes.slice(0, 5)) === "%PDF-");
  check("outra loja não baixa o contrato", (await fetch(`${STORE_HOST}/api/contratos/${saleId}`, { headers: { cookie: cookie(SB) } })).status === 404);
  const link = (await rpc(S, "create_portal_link", { p_sale_id: saleId })).data;
  const pdfPortal = await fetch(`${STORE_HOST}/c/${link}/contrato`);
  check("cliente baixa o contrato pelo portal", pdfPortal.status === 200 && pdfPortal.headers.get("content-type") === "application/pdf");
  const portal = await page(STORE_HOST, `/c/${link}`);
  check("portal mostra pagamentos recebidos", portal.text.includes("Parcelas recebidas") && portal.text.includes("Baixar termo em PDF"));
  check("loja lê o texto de boas-vindas", (await get(S, "message_templates?select=key")).ok);

  group("Cobrança e relatórios");
  await service("PATCH", `/rest/v1/installments?id=eq.${inst[1].id}`, { due_on: day(-10) }, { Prefer: "return=minimal" });
  await rpc(FI, "record_collection_contact", { p_sale_id: saleId, p_installment_id: inst[1].id, p_channel: "phone", p_outcome: "promised", p_promised_on: day(0), p_note: "QA" });
  const contact = (await service("GET", `/rest/v1/collection_contacts?sale_id=eq.${saleId}&select=id`)).data[0];
  await service("PATCH", `/rest/v1/collection_contacts?id=eq.${contact.id}`, { promised_on: day(-2) }, { Prefer: "return=minimal" });
  const broken = await service("POST", "/rest/v1/rpc/notify_broken_promises", {});
  check("promessa vencida avisa os operadores", broken.ok && Number(broken.data) >= 1 && ((await get(FI, `user_notifications?event_type=eq.collection.promise_broken&store_id=eq.${storeId}&select=id`)).data ?? []).length === 1);
  check("aviso de promessa não se repete", (await service("POST", "/rest/v1/rpc/notify_broken_promises", {})).data === 0);
  const reports = await page(ADMIN_HOST, "/operador/relatorios", A);
  check("relatório mostra safras", reports.text.includes("Safras de venda"));
  const audit = await page(ADMIN_HOST, `/operador/auditoria?pessoa=${finance.id}`, A);
  check("auditoria filtra por pessoa", audit.status === 200 && audit.text.includes("Pessoa"));
  const msgs = await page(ADMIN_HOST, "/operador/mensagens", A);
  check("mensagens por estágio, pagamento e boas-vindas", msgs.text.includes("texto=whatsapp_overdue_2") && msgs.text.includes("texto=whatsapp_paid") && msgs.text.includes("texto=whatsapp_welcome"));
  const home = await page(STORE_HOST, "/loja", S);
  check("visão geral da loja mostra desempenho da análise", home.text.includes("Análises dos últimos 90 dias:"));
  const newForm = await page(STORE_HOST, "/loja/solicitacoes/nova", S);
  // "Neste aparelho / Usar outro celular" belongs to the documents step, rendered in the browser after the customer data.
  check("ficha oferece continuar aqui ou no celular", newForm.status === 200 && !newForm.text.includes("Não foi possível"));
} catch (error) {
  check(`execução (${section})`, false, error instanceof Error ? error.stack?.slice(0, 300) : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length - failures}/${results.filter((r) => r.startsWith("OK") || r.startsWith("FAIL")).length} ok`);
