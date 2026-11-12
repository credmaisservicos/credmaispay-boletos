// Undo a manual write-off (installment and entry): payouts cancelled, summaries, refusals for bank
// payments and payouts already sent, role check, and a new payout after paying again. QA data only (cleanup.sql).
import { randomUUID, randomBytes } from "node:crypto";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`, STORE_HOST = `https://${process.env.STORE_HOST}`;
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
const srpc = (n, a) => call("POST", `/rest/v1/rpc/${n}`, { key: SECRET, token: SECRET, body: a ?? {} });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a ?? {} });
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  return { id: c.data.id, session: (await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } })).data };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (host, path, s) => (await (await fetch(`${host}${path}`, { headers: { cookie: cookie(s) } })).text()).replace(/<!-- -->/g, "");
const cpf = () => { const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const n of [9, 10]) { const s = d.reduce((a, x, i) => a + x * (n + 1 - i), 0); d.push((s * 10) % 11 % 10); } return d.join(""); };
const phone = () => `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

console.log("\n## Desfazer baixa manual");
try {
  const admin = await makeUser("dbx-admin", { role: "operator", operator_role: "admin" });
  const analyst = await makeUser("dbx-an", { role: "operator", operator_role: "analyst" });
  const fin = await makeUser("dbx-fin", { role: "operator", operator_role: "finance" });
  const A = admin.session, F = fin.session;
  const storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA Desfazer ${tag}`, p_slug: `loja-teste-qa-dbx-${tag}` })).data;
  const st = await makeUser("dbx-loja");
  await rpc(A, "assign_store_membership", { p_user_id: st.id, p_store_id: storeId, p_role: "store_admin" });

  const customer = (await service("POST", "/rest/v1/customers", { store_id: storeId, created_by: st.id, full_name: `Cliente QA Desfazer ${tag}`, cpf: cpf(), birth_date: "1990-05-05", phone: phone(), email: `c-dbx-${tag}@teste.invalid` })).data[0];
  const app = (await service("POST", "/rest/v1/applications", { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), status: "submitted", proposed_sale_amount_cents: 100000, proposed_entry_cents: 20000, proposed_installment_count: 4, proposed_installment_cents: 20000, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString(), submitted_at: new Date().toISOString() })).data?.[0];
  await rpc(A, "start_application_review", { p_application_id: app.id });
  await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 100000, p_approved_entry_cents: 20000, p_approved_installment_count: 4, p_approved_addon_rate_bps: 0, p_valid_until: day(7) });
  const sale = (await service("POST", "/rest/v1/sales", { store_id: storeId, application_id: app.id, created_by: st.id, sale_amount_cents: 100000, entry_cents: 20000, installment_count: 4, installment_cents: 20000, total_installments_cents: 80000, pricing_version: 0, status: "active", payout_model: "installments" })).data?.[0]; // advance-model sales have no per-installment payouts to undo
  const chargeId = `qa-dbx-${tag}`;
  const inst = (await service("POST", "/rest/v1/installments", [1, 2, 3, 4].map((n) => ({ store_id: storeId, sale_id: sale.id, installment_number: n, due_on: day(30 * n), amount_cents: 20000, status: "issued", boleto_url: `https://example.com/qa-${tag}-${n}`, provider_charge_id: n === 1 ? chargeId : null })))).data ?? [];
  const byNumber = (n) => inst.find((row) => row.installment_number === n);
  const payouts = async (filter) => (await service("GET", `/rest/v1/store_payouts?${filter}&select=id,status,amount_cents,cancel_reason&order=created_at`)).data ?? [];
  const summaryPending = async () => Number(((await rpc(A, "payout_summary", { p_store_id: storeId })).data ?? []).find((r) => r.status === "pending")?.amount_cents ?? -1);
  const dashboardPending = async () => Number(((await rpc(A, "operator_dashboard", { p_since: day(-30) })).data ?? []).find((r) => r.store_id === storeId)?.payout_pending_cents ?? -1);
  const reverse = (s, id, reason = "Baixa feita por engano (QA)") => rpc(s, "reverse_manual_payment", { p_installment_id: id, p_reason: reason });

  // 1. Manual payment, then undo.
  const two = byNumber(2);
  check("baixa manual da parcela 2", (await rpc(F, "mark_installment_paid", { p_installment_id: two.id, p_paid_on: day(0), p_note: "QA", p_received_cents: null })).ok);
  const paidRow = (await service("GET", `/rest/v1/installments?id=eq.${two.id}&select=status,paid_method`)).data?.[0];
  check("baixa manual grava o método", paidRow?.status === "paid" && paidRow?.paid_method === "manual", JSON.stringify(paidRow));
  const pendingBefore = await summaryPending();
  check("repasse pendente aparece no resumo", pendingBefore > 0, String(pendingBefore));
  check("analista não desfaz baixa", !(await reverse(analyst.session, two.id)).ok);
  check("motivo é obrigatório", !(await reverse(F, two.id, "")).ok);
  check("loja não desfaz baixa", !(await reverse(st.session, two.id)).ok);
  const undone = await reverse(F, two.id);
  check("financeiro desfaz a baixa manual", undone.ok, JSON.stringify(undone.data));
  const back = (await service("GET", `/rest/v1/installments?id=eq.${two.id}&select=status,paid_at,paid_amount_cents,paid_method`)).data?.[0];
  check("parcela volta a ficar em aberto", back?.status === "issued" && back.paid_at === null && back.paid_amount_cents === null && back.paid_method === null, JSON.stringify(back));
  const cancelled = await payouts(`installment_id=eq.${two.id}`);
  check("repasse fica cancelado com motivo", cancelled.length === 1 && cancelled[0].status === "cancelled" && cancelled[0].cancel_reason?.includes("QA"), JSON.stringify(cancelled));
  check("resumo de repasses ignora o cancelado", (await summaryPending()) === pendingBefore - cancelled[0].amount_cents);
  check("painel do operador ignora o cancelado", (await dashboardPending()) === pendingBefore - cancelled[0].amount_cents);
  const audit = (await service("GET", `/rest/v1/audit_events?application_id=eq.${app.id}&event_type=eq.installment.payment_reversed&select=details`)).data ?? [];
  check("auditoria do desfazer com motivo", audit.length === 1 && audit[0].details?.reason?.includes("QA") && audit[0].details?.restored_status === "issued", JSON.stringify(audit));
  check("desfazer de novo é recusado", !(await reverse(F, two.id)).ok);

  // 2. Paying again creates a new payout.
  check("nova baixa depois do desfazer", (await rpc(F, "mark_installment_paid", { p_installment_id: two.id, p_paid_on: day(0), p_note: "QA 2", p_received_cents: null })).ok);
  const again = await payouts(`installment_id=eq.${two.id}`);
  check("pagar de novo gera um novo repasse", again.length === 2 && again.filter((p) => p.status === "pending").length === 1, JSON.stringify(again));

  // 3. Payout already handed to the bank: refused.
  const live = again.find((p) => p.status === "pending");
  await service("PATCH", `/rest/v1/store_payouts?id=eq.${live.id}`, { attempts: 1 }, { Prefer: "return=minimal" });
  const sent = await reverse(F, two.id);
  check("repasse já enviado ao banco: recusado", !sent.ok && JSON.stringify(sent.data).includes("payout already sent"), JSON.stringify(sent.data));
  check("parcela continua paga após a recusa", (await service("GET", `/rest/v1/installments?id=eq.${two.id}&select=status`)).data?.[0]?.status === "paid");

  // 4. Bank-confirmed payment: refused.
  const one = byNumber(1);
  const bank = await srpc("record_provider_payment", { p_provider: "asaas", p_event_id: `qa-dbx-ev-${tag}`, p_charge_id: chargeId, p_amount_cents: 20000, p_paid_at: new Date().toISOString() });
  check("pagamento pelo banco registrado", bank.ok && bank.data === "installment_paid", JSON.stringify(bank.data));
  check("pagamento pelo banco grava o método", (await service("GET", `/rest/v1/installments?id=eq.${one.id}&select=paid_method`)).data?.[0]?.paid_method === "bank");
  const bankUndo = await reverse(A, one.id);
  check("pagamento do banco não é desfeito", !bankUndo.ok && JSON.stringify(bankUndo.data).includes("only a manual payment"), JSON.stringify(bankUndo.data));

  // 5. Manual entry payment, undo, pay again.
  check("baixa manual da entrada", (await rpc(F, "mark_entry_paid", { p_sale_id: sale.id, p_paid_on: day(0), p_note: "QA" })).ok);
  check("analista não desfaz entrada", !(await rpc(analyst.session, "reverse_manual_entry_payment", { p_sale_id: sale.id, p_reason: "Engano QA" })).ok);
  check("financeiro desfaz a entrada", (await rpc(F, "reverse_manual_entry_payment", { p_sale_id: sale.id, p_reason: "Engano QA" })).ok);
  const entry = (await service("GET", `/rest/v1/sales?id=eq.${sale.id}&select=entry_status,entry_paid_at,entry_paid_method`)).data?.[0];
  check("entrada volta a ficar pendente", entry?.entry_status === "pending" && entry.entry_paid_at === null && entry.entry_paid_method === null, JSON.stringify(entry));
  check("repasse da entrada cancelado", (await payouts(`sale_id=eq.${sale.id}&source=eq.entry`)).every((p) => p.status === "cancelled"));
  await rpc(F, "mark_entry_paid", { p_sale_id: sale.id, p_paid_on: day(0), p_note: "QA 2" });
  const entryPayouts = await payouts(`sale_id=eq.${sale.id}&source=eq.entry`);
  check("nova baixa da entrada gera novo repasse", entryPayouts.length === 2 && entryPayouts.filter((p) => p.status === "pending").length === 1, JSON.stringify(entryPayouts));

  // 6. Screens.
  await rpc(F, "mark_installment_paid", { p_installment_id: byNumber(3).id, p_paid_on: day(0), p_note: "QA", p_received_cents: null });
  check("financeiro vê o botão Desfazer baixa", (await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}?aba=venda`, F)).includes("Desfazer baixa"));
  check("analista não vê o botão Desfazer baixa", !(await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}?aba=venda`, analyst.session)).includes("Desfazer baixa"));
  check("loja vê o repasse cancelado como Cancelado", (await page(STORE_HOST, "/loja/repasses", st.session)).includes("Cancelado"));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
