// AI opinion and automatic approval of easy cases: database rules, permissions and screens. The Anthropic call
// itself is not made here (the opinion row is written as the worker would). QA data only (cleanup.sql).
// The automatic approval switch is global: the test restores the original settings at the end.
import { randomUUID, randomBytes } from "node:crypto";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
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
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
const srpc = (n, a) => service("POST", `/rest/v1/rpc/${n}`, a);
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (path, s) => (await (await fetch(`${ADMIN_HOST}${path}`, { headers: { cookie: cookie(s) } })).text()).replace(/<!-- -->/g, "");
const PHONE = `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const cpf = () => { const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const n of [9, 10]) { const s = d.reduce((a, x, i) => a + x * (n + 1 - i), 0); d.push((s * 10) % 11 % 10); } return d.join(""); };

console.log("\n## Parecer da IA e aprovação automática");
let original = null;
try {
  original = (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=auto_approve_enabled,auto_approve_max_cents,auto_approve_min_paid")).data[0];
  const admin = await makeUser("ia-admin", { role: "operator", operator_role: "admin" });
  const analyst = await makeUser("ia-an", { role: "operator", operator_role: "analyst" });
  const admin2 = await makeUser("ia-admin2", { role: "operator", operator_role: "admin" });
  const A = admin.session, AN = analyst.session;
  // The automatic approval policy needs a second administrator to confirm each change.
  const setAuto = async (args, retry = true) => {
    const requested = await rpc(A, "set_auto_approval", args);
    if (requested.data === "unchanged") return true;
    if (!requested.ok || requested.data !== "awaiting_second") { console.log("set_auto_approval:", requested.status, JSON.stringify(requested.data).slice(0, 200)); return false; }
    const pending = await rpc(A, "pending_financial_setting_approvals", { p_page: 0 });
    // An identical request left pending (e.g. by an earlier run) stays the one to approve.
    const item = pending.data?.find?.(row => row.action === "setting:automatic"
      && row.review_details?.after?.auto_approve_enabled === args.p_enabled && Number(row.review_details?.after?.auto_approve_max_cents) === args.p_max_cents);
    if (!item) return false;
    const approver = item.requested_by_me ? admin2.session : A;
    const approved = await rpc(approver, "approve_financial_settings", { p_id: item.id });
    // A request whose author is no longer an administrator is dropped ("changed"): ask again once.
    if (approved.data === "changed" && retry) return setAuto(args, false);
    if (approved.data !== "approved") console.log("aprovação:", JSON.stringify(approved.data).slice(0, 200));
    return approved.data === "approved";
  };
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-ia-${tag}` })).data;
  const st = await makeUser("ia-loja");
  await rpc(A, "assign_store_membership", { p_user_id: st.id, p_store_id: storeId, p_role: "store_admin" });
  st.session = await enrollQaMfa(call, st.session);
  const S = st.session;

  // Customer with a paid-on-time previous purchase (3 installments).
  const customer = (await service("POST", "/rest/v1/customers", { store_id: storeId, created_by: st.id, full_name: "Cliente QA IA", cpf: cpf(), birth_date: "1988-03-10", phone: PHONE, email: `c-ia-${tag}@teste.invalid`, occupation: "Vendedora", monthly_income_cents: 300000, city: "São Paulo", state: "SP" })).data[0];
  const application = (status, amount) => service("POST", "/rest/v1/applications", { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), status, proposed_sale_amount_cents: amount, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: Math.ceil(amount * 1.1 / 3), proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString(), submitted_at: new Date().toISOString() }).then((r) => r.data?.[0]);
  const addCompleteEvidence = async (applicationId) => {
    const statementMonths = [-1, -2, -3].map((offset) => {
      const month = new Date(); month.setUTCDate(1); month.setUTCMonth(month.getUTCMonth() + offset);
      return month.toISOString().slice(0, 10);
    });
    const documents = [
      { document_type: "identity", file_name: "identity.pdf", statement_month: null },
      { document_type: "address", file_name: "address.pdf", statement_month: null },
      ...statementMonths.map((statement_month, index) => ({ document_type: "bank_statement", file_name: `statement-${index}.pdf`, statement_month })),
      { document_type: "payslip", file_name: "payslip.pdf", statement_month: null },
    ].map((document) => ({ ...document, store_id: storeId, application_id: applicationId, mime_type: "application/pdf", file_size_bytes: 100, object_path: `${storeId}/${applicationId}/${document.file_name}`, uploaded_by: st.id }));
    return service("POST", "/rest/v1/application_documents", documents, { Prefer: "return=minimal" });
  };
  const previous = await application("approved", 60000);
  const sale = (await service("POST", "/rest/v1/sales", { store_id: storeId, application_id: previous.id, created_by: st.id, sale_amount_cents: 60000, entry_cents: 0, installment_count: 3, installment_cents: 20000, total_installments_cents: 60000, pricing_version: 0, status: "paid" })).data?.[0];
  const installments = (await service("POST", "/rest/v1/installments", [1, 2, 3].map((n) => ({ store_id: storeId, sale_id: sale?.id, installment_number: n, due_on: day(-100 + n * 30), amount_cents: 20000, status: "paid", paid_at: new Date(Date.now() + (-102 + n * 30) * 86400000).toISOString(), paid_amount_cents: 20000 })))).data;
  check("histórico de compra criado", Boolean(sale?.id) && Array.isArray(installments) && installments.length === 3, JSON.stringify(sale ?? installments).slice(0, 200));

  const app = await application("submitted", 90000);
  check("documentos completos criados para a proposta de teste", (await addCompleteEvidence(app.id)).ok);
  const input = (await srpc("ai_review_input", { p_application_id: app.id })).data;
  check("entrada da IA traz o histórico do CPF", input?.history?.paid_installments === 3 && input?.history?.paid_late_installments === 0, JSON.stringify(input?.history));
  check("entrada da IA sem nome, CPF ou contato", input && !JSON.stringify(input).includes("Cliente QA IA") && !JSON.stringify(input).includes(customer.cpf) && !JSON.stringify(input).includes(PHONE) && !JSON.stringify(input).includes("teste.invalid"));
  check("analista e loja não leem a entrada da IA", !(await rpc(AN, "ai_review_input", { p_application_id: app.id })).ok && !(await rpc(S, "ai_review_input", { p_application_id: app.id })).ok);
  check("ninguém além do servidor chama a aprovação automática", !(await rpc(A, "auto_approve_application", { p_application_id: app.id })).ok && !(await rpc(S, "auto_approve_application", { p_application_id: app.id })).ok);

  // Opinion row as the worker writes it.
  await service("POST", "/rest/v1/application_ai_reviews", { application_id: app.id, store_id: storeId, recommendation: "approve", documents_ok: true, documents_read_complete: true, summary: "Cliente com 3 parcelas pagas em dia e parcela de 11% da renda.", points: ["3 parcelas pagas em dia", "Comprometimento de 11%"], model: "claude-opus-5-5" }, { Prefer: "return=minimal" });
  check("loja não vê o parecer da IA", Array.isArray((await call("GET", `/rest/v1/application_ai_reviews?application_id=eq.${app.id}&select=summary`, { token: S.access_token })).data) && (await call("GET", `/rest/v1/application_ai_reviews?application_id=eq.${app.id}&select=summary`, { token: S.access_token })).data.length === 0);
  check("loja não grava parecer", !(await call("POST", "/rest/v1/application_ai_reviews", { token: S.access_token, body: { application_id: app.id, store_id: storeId, recommendation: "approve", documents_ok: true, summary: "x", model: "x" } })).ok);
  check("analista vê o parecer", (await call("GET", `/rest/v1/application_ai_reviews?application_id=eq.${app.id}&select=summary`, { token: AN.access_token })).data?.length === 1);

  check("analista não liga a aprovação automática", !(await rpc(AN, "set_auto_approval", { p_enabled: true, p_max_cents: 200000, p_min_paid: 3 })).ok);
  check("admin desliga", await setAuto({ p_enabled: false, p_max_cents: 200000, p_min_paid: 3 }));
  check("desligada: não aprova", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "desligada");
  check("admin liga com limites", await setAuto({ p_enabled: true, p_max_cents: 50000, p_min_paid: 3 }));
  check("acima do limite: não aprova", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "valor");
  await setAuto({ p_enabled: true, p_max_cents: 200000, p_min_paid: 4 });
  check("sem capacidade analisada: não aprova", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "capacidade");
  const capacity = await srpc("save_capacity_snapshot", {
    p_application_id: app.id, p_policy: "qa", p_status: "ready", p_document_ids: [],
    p_income: 1000000, p_expenses: 0, p_surplus: 1000000, p_cap: 300000, p_result: {},
  });
  check("capacidade completa registrada para o caso sintético", capacity.ok);
  check("histórico curto: não aprova", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "historico");
  await setAuto({ p_enabled: true, p_max_cents: 200000, p_min_paid: 3 });
  await service("PATCH", `/rest/v1/installments?id=eq.${installments[1].id}`, { paid_at: new Date(Date.now() + 5 * 86400000).toISOString() }, { Prefer: "return=minimal" });
  check("parcela paga com atraso: não aprova", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "atrasos");
  await service("PATCH", `/rest/v1/installments?id=eq.${installments[1].id}`, { paid_at: new Date(Date.now() - 45 * 86400000).toISOString() }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/application_ai_reviews?application_id=eq.${app.id}`, { recommendation: "request_info" }, { Prefer: "return=minimal" });
  check("IA não sugere aprovar: não aprova", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "parecer");
  await service("PATCH", `/rest/v1/application_ai_reviews?application_id=eq.${app.id}`, { recommendation: "approve" }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/application_ai_reviews?application_id=eq.${app.id}`, { documents_read_complete: false }, { Prefer: "return=minimal" });
  check("evidência não lida impede autoaprovação", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "documentos");
  await service("PATCH", `/rest/v1/application_ai_reviews?application_id=eq.${app.id}`, { documents_read_complete: true }, { Prefer: "return=minimal" });
  const detailBefore = await page(`/operador/solicitacoes/${app.id}`, AN);
  check("ficha mostra o parecer da IA", detailBefore.includes("Parecer da IA") && detailBefore.includes("Sugere aprovar") && detailBefore.includes("3 parcelas pagas em dia"), detailBefore.includes("Não foi possível carregar") ? "tela com erro" : "");

  check("caso fácil: aprova sozinho", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "approved");
  const after = (await service("GET", `/rest/v1/applications?id=eq.${app.id}&select=status`)).data?.[0];
  const decision = (await service("GET", `/rest/v1/application_decisions?application_id=eq.${app.id}&select=operator_id,action,approved_sale_amount_cents,approved_installment_count,valid_until,reason`)).data?.[0];
  check("ficha aprovada com as condições propostas", after?.status === "approved" && decision?.action === "approved" && decision?.operator_id === null && decision?.approved_sale_amount_cents === 90000 && decision?.approved_installment_count === 3 && decision?.valid_until > day(0), JSON.stringify(decision));
  const audit = (await service("GET", `/rest/v1/audit_events?application_id=eq.${app.id}&event_type=eq.application.approved&select=details`)).data?.[0];
  check("auditoria marca a aprovação como automática", audit?.details?.automatic === true);
  check("loja é avisada da aprovação", ((await service("GET", `/rest/v1/user_notifications?application_id=eq.${app.id}&user_id=eq.${st.id}&select=event_type`)).data ?? []).some((row) => row.event_type === "application.approved"));
  check("não aprova duas vezes", (await srpc("auto_approve_application", { p_application_id: app.id })).data === "status");

  // Attention signal blocks it (same CPF asked in another store this week is one; a restriction is simplest).
  const app2 = await application("submitted", 30000);
  check("documentos completos criados para segunda proposta", (await addCompleteEvidence(app2.id)).ok);
  const capacity2 = await srpc("save_capacity_snapshot", {
    p_application_id: app2.id, p_policy: "qa", p_status: "ready", p_document_ids: [],
    p_income: 1000000, p_expenses: 0, p_surplus: 1000000, p_cap: 300000, p_result: {},
  });
  check("capacidade completa registrada para a segunda proposta", capacity2.ok);
  await service("POST", "/rest/v1/application_ai_reviews", { application_id: app2.id, store_id: storeId, recommendation: "approve", documents_ok: true, documents_read_complete: true, summary: "QA", model: "x" }, { Prefer: "return=minimal" });
  await service("POST", "/rest/v1/cpf_restrictions", { cpf: customer.cpf, reason: "QA restrição" }, { Prefer: "return=minimal" });
  check("CPF com restrição: não aprova", (await srpc("auto_approve_application", { p_application_id: app2.id })).data === "sinais");
  check("analista ainda decide normalmente", (await rpc(AN, "start_application_review", { p_application_id: app2.id })).ok
    && (await rpc(AN, "review_application", { p_application_id: app2.id, p_action: "rejected", p_reason: "QA recusa manual", p_approved_sale_amount_cents: null, p_approved_entry_cents: null, p_approved_installment_count: null, p_approved_addon_rate_bps: null, p_valid_until: null })).ok);
  const manual = (await service("GET", `/rest/v1/application_decisions?application_id=eq.${app2.id}&select=operator_id`)).data?.[0];
  check("decisão manual guarda o analista", manual?.operator_id === analyst.id);
  await service("DELETE", `/rest/v1/cpf_restrictions?cpf=eq.${customer.cpf}`, undefined, { Prefer: "return=minimal" });

  const settingsPage = await page("/operador/configuracoes/aprovacao-automatica", A);
  check("configurações mostram a aprovação automática por regras", settingsPage.includes("Aprovação automática por regras") && settingsPage.includes('name="auto_max_reais"'));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
} finally {
  if (original) await service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", original, { Prefer: "return=minimal" });
  const restored = (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=auto_approve_enabled")).data?.[0];
  check("configuração original restaurada", restored?.auto_approve_enabled === (original?.auto_approve_enabled ?? false));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
