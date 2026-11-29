// Wave 8: per-store fees, sensitive-action alerts, write-off, agreement discount cap, ending sessions, CPF identity links,
// document access log, LGPD requests from the app, anonymization and the operator security page.
// QA data only (cleanup.sql). The platform discount cap is restored; alerts sent to real admins by this run are removed.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { manualWriteoff } from "./_manual-writeoff.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
const startedAt = new Date().toISOString();
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : body instanceof Uint8Array ? body : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
async function changeSetting(first, reviewer, rpcName, args, action, expected) {
  const requested = await rpc(first, rpcName, args);
  if (requested.data === "unchanged") return true;
  if (!requested.ok || requested.data !== "awaiting_second") return false;
  const pending = await rpc(first, "pending_financial_setting_approvals", { p_page: 0 });
  const item = pending.data?.find?.(row => row.action === action && row.requested_by_me
    && Object.entries(expected).every(([key, value]) => row.review_details?.after?.[key] === value));
  return Boolean(item && (await rpc(reviewer, "approve_financial_settings", { p_id: item.id })).data === "approved");
}
const get = (s, path) => call("GET", `/rest/v1/${path}`, { token: s.access_token });
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function makeUser(label) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  const session = (await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } })).data;
  return { id: c.data.id, email, session };
}
async function makeOperator(label, role) {
  const user = await makeUser(label);
  await service("POST", "/rest/v1/user_memberships", { user_id: user.id, role: "operator", operator_role: role, active: true }, { Prefer: "return=minimal" });
  user.session = await enrollQaMfa(call, user.session);
  return user;
}
const makeCpf = () => {
  const base = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  const digit = (numbers) => { const sum = numbers.reduce((total, value, index) => total + value * (numbers.length + 1 - index), 0); const rest = (sum * 10) % 11; return rest === 10 ? 0 : rest; };
  const first = digit(base); const second = digit([...base, first]);
  return [...base, first, second].join("");
};
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (host, path, s) => { const r = await fetch(`${host}${path}`, { headers: { cookie: cookie(s) }, redirect: "manual" }); return { status: r.status, text: (await r.text()).replace(/<!-- -->/g, "") }; };
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const months = [1, 2, 3].map((b) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - b); return d.toISOString().slice(0, 8) + "01"; });

console.log("\n## Onda 8");
let token = null, originalMax = null, adminSession = null, reviewerSession = null;
try {
  const admin = await makeOperator("admin21", "admin"), analyst = await makeOperator("analista21", "analyst"), finance = await makeOperator("financeiro21", "finance");
  const reviewer = await makeOperator("revisor21", "admin"); reviewerSession = reviewer.session;
  const A = admin.session, AN = analyst.session, F = finance.session; adminSession = A;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-${tag}` })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-b-${tag}` })).data;
  const owner = await makeUser("dono21"), staff = await makeUser("func21"), ownerB = await makeUser("donob21");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: staff.id, p_store_id: storeId, p_role: "store_staff" });
  await rpc(A, "assign_store_membership", { p_user_id: ownerB.id, p_store_id: storeB, p_role: "store_admin" });
  ownerB.session = await enrollQaMfa(call, ownerB.session);
  const S = owner.session;

  // Per-store fees
  check("analista não muda condições da loja", !(await rpc(AN, "set_store_fees", { p_store_id: storeId, p_commission_rate_bps: 500, p_monthly_fee_cents: 0 })).ok);
  check("dois administradores definem comissão e isenção", await changeSetting(A, reviewerSession, "set_store_fees",
    { p_store_id: storeId, p_commission_rate_bps: 500, p_monthly_fee_cents: 0 }, "setting:unit_tariffs",
    { commission_rate_bps: 500, monthly_fee_cents: 0 }));
  const fees = (await rpc(S, "store_effective_fees", {})).data?.[0];
  check("loja vê as próprias condições", fees?.commission_rate_bps === 500 && Number(fees?.monthly_fee_cents) === 0, JSON.stringify(fees));

  // Sale through the real flow
  const up = async (appId, type, month) => { const path = `${storeId}/${appId}/${randomUUID()}.png`; const r = await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } }); if (!r.ok) throw new Error(`upload ${r.status} ${JSON.stringify(r.data)}`); return { document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month }; };
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001); the app uploads in sequence too.
  const upStatements = async (appId) => { const list = []; for (const month of months) list.push(await up(appId, "bank_statement", month)); return list; };
  const cpf = makeCpf();
  const customer = (await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, full_name: "Cliente Onda8 QA", cpf, birth_date: "1990-05-10", phone: "11999990000", email: `c-${tag}@teste.invalid` } })).data[0];
  const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data[0];
  await rpc(S, "submit_application", { p_application_id: app.id, p_documents: [await up(app.id, "identity", null), await up(app.id, "address", null), ...(await upStatements(app.id)), await up(app.id, "payslip", null)] });
  await rpc(A, "start_application_review", { p_application_id: app.id });
  await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 90000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 300, p_valid_until: day(7) });
  const saleId = (await rpc(S, "complete_sale", { p_application_id: app.id, p_first_due_on: day(20) })).data;
  // Late rates come from the accepted contract; this QA sale skips the acceptance, so set what it would record.
  await service("PATCH", `/rest/v1/sales?id=eq.${saleId}`, { late_fee_bps: 200, late_interest_monthly_bps: 100 }, { Prefer: "return=minimal" });
  const sale = (await service("GET", `/rest/v1/sales?id=eq.${saleId}&select=commission_rate_bps,commission_cents`)).data?.[0];
  check("venda usa a comissão da loja", sale?.commission_rate_bps === 500 && Number(sale?.commission_cents) === 4500, JSON.stringify(sale));
  const inst = (await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=id&order=installment_number`)).data;

  // Sensitive action alert (manual payment by finance reaches the admin)
  await manualWriteoff(service, rpc, F, "installment", inst[0].id, { p_installment_id: inst[0].id, p_paid_on: day(0), p_note: "QA", p_received_cents: null });
  const alerts = (await get(A, `user_notifications?user_id=eq.${admin.id}&event_type=eq.sensitive.action&store_id=eq.${storeId}&select=details`)).data ?? [];
  check("admin avisado da baixa manual", alerts.some((n) => n.details?.action === "installment.paid_manual"));
  check("quem fez não recebe o próprio aviso", ((await get(F, `user_notifications?user_id=eq.${finance.id}&event_type=eq.sensitive.action&select=id`)).data ?? []).length === 0);

  // Write-off
  await service("PATCH", `/rest/v1/installments?id=eq.${inst[1].id}`, { due_on: day(-40) }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/installments?id=eq.${inst[2].id}`, { due_on: day(-100) }, { Prefer: "return=minimal" });
  check("analista não baixa como perda", !(await rpc(AN, "write_off_installment", { p_installment_id: inst[2].id, p_reason: "Perda QA" })).ok);
  check("menos de 90 dias recusado", !(await rpc(F, "write_off_installment", { p_installment_id: inst[1].id, p_reason: "Perda QA" })).ok);
  check("sem motivo recusado", !(await rpc(F, "write_off_installment", { p_installment_id: inst[2].id, p_reason: "" })).ok);
  check("financeiro baixa como perda", (await rpc(F, "write_off_installment", { p_installment_id: inst[2].id, p_reason: "Perda QA" })).ok);
  const off = (await service("GET", `/rest/v1/installments?id=eq.${inst[2].id}&select=status,written_off_at`)).data?.[0];
  check("dívida continua em aberto após a baixa", off?.written_off_at && !["paid", "cancelled"].includes(off.status), JSON.stringify(off));
  check("não baixa duas vezes", !(await rpc(F, "write_off_installment", { p_installment_id: inst[2].id, p_reason: "Perda QA" })).ok);
  const summary = (await rpc(A, "write_off_summary", { p_from: day(-1), p_to: day(1) })).data?.[0];
  check("resumo de perdas", Number(summary?.written_off_count) >= 1 && Number(summary?.written_off_cents) > 0, JSON.stringify(summary));
  check("loja não lê resumo de perdas", !(await rpc(S, "write_off_summary", { p_from: day(-1), p_to: day(1) })).ok);

  // Agreement discount cap
  originalMax = (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=agreement_max_discount_bps")).data?.[0]?.agreement_max_discount_bps ?? 10000;
  check("analista não muda o teto", !(await rpc(AN, "set_agreement_max_discount", { p_bps: 100 })).ok);
  check("dois administradores definem teto de desconto", await changeSetting(A, reviewerSession, "set_agreement_max_discount",
    { p_bps: 2000 }, "setting:discount", { agreement_max_discount_bps: 2000 }));
  const agreement = (bps) => rpc(F, "create_agreement", { p_sale_id: saleId, p_installment_ids: [inst[2].id], p_discount_bps: bps, p_entry_cents: 0, p_installment_count: 2, p_first_due_on: day(5), p_note: "QA" });
  const above = await agreement(5000);
  check("acordo acima do teto recusado", !above.ok, JSON.stringify(above.data));
  check("acordo dentro do teto aceito", (await agreement(1500)).ok);
  const changes = (await get(AN, "security_events?event_type=eq.settings.changed&order=created_at.desc&limit=5&select=details,actor_id")).data ?? [];
  check("mudança de configuração registrada", originalMax === 2000 || changes.some((e) => e.actor_id === reviewer.id && e.details?.agreement_max_discount_bps?.para === 2000));
  check("loja não vê eventos da plataforma", ((await get(S, "security_events?store_id=is.null&select=id")).data ?? []).length === 0);

  // Ending sessions
  const refresh = staff.session.refresh_token;
  check("loja não encerra sessão de operador", !(await rpc(S, "end_user_sessions", { p_user_id: analyst.id })).ok);
  check("analista não encerra sessões", !(await rpc(AN, "end_user_sessions", { p_user_id: staff.id })).ok);
  const ended = await rpc(S, "end_user_sessions", { p_user_id: staff.id });
  check("responsável encerra sessão do funcionário", ended.ok && Number(ended.data) >= 1, JSON.stringify(ended.data));
  check("funcionário precisa entrar de novo", !(await call("POST", "/auth/v1/token?grant_type=refresh_token", { body: { refresh_token: refresh } })).ok);
  check("responsável vê o registro da loja", ((await get(S, `security_events?store_id=eq.${storeId}&event_type=eq.sessions.ended&select=id`)).data ?? []).length === 1);

  // CPF identity links
  const other = makeCpf(); const [a, b] = [cpf, other].sort();
  check("loja não liga CPFs", !(await call("POST", "/rest/v1/cpf_identity_links", { token: S.access_token, body: { cpf_a: a, cpf_b: b, reason: "QA", created_by: owner.id } })).ok);
  check("analista liga CPFs", (await call("POST", "/rest/v1/cpf_identity_links", { token: AN.access_token, body: { cpf_a: a, cpf_b: b, reason: "Mesma pessoa QA", created_by: analyst.id } })).ok);
  check("ordem dos CPFs exigida", !(await call("POST", "/rest/v1/cpf_identity_links", { token: AN.access_token, body: { cpf_a: b, cpf_b: a, reason: "QA", created_by: analyst.id } })).ok);
  check("loja não lê ligações", ((await get(S, "cpf_identity_links?select=id")).data ?? []).length === 0);
  await call("DELETE", `/rest/v1/cpf_identity_links?cpf_a=eq.${a}&cpf_b=eq.${b}`, { token: AN.access_token });
  check("analista não desfaz ligação", ((await get(AN, `cpf_identity_links?cpf_a=eq.${a}&select=id`)).data ?? []).length === 1);

  // Document access log
  check("loja lê acessos aos documentos", Array.isArray((await rpc(S, "application_document_access", { p_application_id: app.id })).data));
  check("outra loja barrada nos acessos", !(await rpc(ownerB.session, "application_document_access", { p_application_id: app.id })).ok);

  // Anonymization
  check("analista não anonimiza", !(await rpc(AN, "anonymize_customer", { p_cpf: cpf, p_request_id: null })).ok);
  check("com dívida em aberto não anonimiza", (await rpc(A, "anonymize_customer", { p_cpf: cpf, p_request_id: null })).data === "open_debt");
  const loneCpf = makeCpf();
  await call("POST", "/rest/v1/customers", { token: S.access_token, body: { store_id: storeId, created_by: owner.id, full_name: "Cliente Sem Compra QA", cpf: loneCpf, birth_date: "1985-01-01", phone: "11988887777", email: `l-${tag}@teste.invalid`, city: "Campinas" }, headers: { Prefer: "return=minimal" } });
  check("sem compras anonimiza", (await rpc(A, "anonymize_customer", { p_cpf: loneCpf, p_request_id: null })).data === "ok");
  const anon = (await service("GET", `/rest/v1/customers?cpf=eq.${loneCpf}&select=full_name,phone,city`)).data?.[0];
  check("dados pessoais removidos", anon?.full_name === "Titular anonimizado" && anon.phone === "" && anon.city === null, JSON.stringify(anon));

  // Customer app: LGPD request and "I don't recognize this purchase"
  token = randomBytes(32).toString("base64url");
  await service("POST", "/rest/v1/customer_sessions", { cpf: "39053344705", token_hash: createHash("sha256").update(token).digest("hex"), user_agent: "qa", expires_at: new Date(Date.now() + 3600_000).toISOString() }, { Prefer: "return=minimal" });
  const crpc = (n, args) => call("POST", `/rest/v1/rpc/${n}`, { body: { p_token: token, ...args } });
  await service("DELETE", "/rest/v1/lgpd_requests?cpf=eq.39053344705&source=eq.cliente&note=eq.QA%20onda%208");
  check("cliente pede acesso aos dados (LGPD)", (await crpc("customer_lgpd_request", { p_kind: "acesso", p_note: "QA onda 8" })).data === "ok");
  check("pedido repetido não duplica", (await crpc("customer_lgpd_request", { p_kind: "acesso", p_note: "QA onda 8" })).data === "exists");
  check("tipo inválido recusado", (await crpc("customer_lgpd_request", { p_kind: "apagar_tudo", p_note: null })).data === "invalid");
  const mine = (await crpc("customer_lgpd_requests", {})).data ?? [];
  check("cliente vê pedido com prazo", mine.some((r) => r.kind === "acesso" && r.status === "open" && r.due_on === day(15)), JSON.stringify(mine[0]));
  check("sessão inválida barrada", (await call("POST", "/rest/v1/rpc/customer_lgpd_request", { body: { p_token: "x".repeat(43), p_kind: "acesso", p_note: null } })).data === "invalid_session");
  check("não reconheço exige a compra", (await crpc("customer_create_request", { p_kind: "nao_reconheco", p_sale_id: null, p_message: "Não fiz esta compra QA" })).data === "invalid");
  check("aviso de prazo só pelo sistema", !(await rpc(A, "notify_lgpd_due", {})).ok);
  await service("DELETE", "/rest/v1/lgpd_requests?cpf=eq.39053344705&source=eq.cliente&note=eq.QA%20onda%208");

  // Pages
  check("operador: tela de segurança", (await page(ADMIN_HOST, "/operador/seguranca", A)).status === 200);
  check("cliente: segurança com direitos LGPD", (await fetch(`${STORE_HOST}/cliente/seguranca`, { headers: { cookie: `__Host-cmp_cliente=${token}` } })).status === 200);
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
} finally {
  if (originalMax !== null && adminSession && reviewerSession) check("restaura teto de desconto", await changeSetting(adminSession, reviewerSession,
    "set_agreement_max_discount", { p_bps: originalMax }, "setting:discount", { agreement_max_discount_bps: originalMax }));
  if (token) await call("POST", "/rest/v1/rpc/customer_logout", { body: { p_token: token } });
  // Alerts this run sent to real operators (no QA store): settings changes and the LGPD request.
  await service("DELETE", `/rest/v1/user_notifications?created_at=gte.${encodeURIComponent(startedAt)}&store_id=is.null&event_type=eq.sensitive.action&details->>action=in.(settings.changed,lgpd.anonymized)`);
  await service("DELETE", `/rest/v1/user_notifications?created_at=gte.${encodeURIComponent(startedAt)}&event_type=eq.lgpd.request&details->>kind=eq.acesso`);
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
