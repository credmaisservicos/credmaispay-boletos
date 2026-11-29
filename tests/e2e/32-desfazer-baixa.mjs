// Undo a manual write-off (installment and entry): payouts cancelled, summaries, refusals for bank
// payments and payouts already sent, role check, and a new payout after paying again. QA data only (cleanup.sql).
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { manualWriteoff } from "./_manual-writeoff.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const ADMIN_HOST = `https://${process.env.ADMIN_HOST}`, STORE_HOST = `https://${process.env.STORE_HOST}`;
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
let acceptedPdfPath = null;
function qaPdf() {
  const stream = "BT /F1 12 Tf 20 100 Td (QA contract evidence) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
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
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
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
  st.session = await enrollQaMfa(call, st.session);

  const customer = (await service("POST", "/rest/v1/customers", { store_id: storeId, created_by: st.id, full_name: `Cliente QA Desfazer ${tag}`, cpf: cpf(), birth_date: "1990-05-05", phone: phone(), email: `c-dbx-${tag}@teste.invalid` })).data[0];
  const app = (await service("POST", "/rest/v1/applications", { store_id: storeId, created_by: st.id, customer_id: customer.id, request_key: randomUUID(), status: "submitted", proposed_sale_amount_cents: 100000, proposed_entry_cents: 20000, proposed_installment_count: 4, proposed_installment_cents: 20000, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString(), submitted_at: new Date().toISOString() })).data?.[0];
  await rpc(A, "start_application_review", { p_application_id: app.id });
  await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 100000, p_approved_entry_cents: 20000, p_approved_installment_count: 4, p_approved_addon_rate_bps: 0, p_valid_until: day(7) });
  await rpc(A, "save_contract_template", { p_body: "QA MODELO {{cliente}} CPF {{cpf}} valor {{valor_venda}} em {{parcelas}}x. Vencimentos: {{vencimentos}}. Total a prazo {{total_a_prazo}}. Multa {{multa}}, juros {{juros}}, CET {{cet_anual}}. Credora {{credora}} ({{documento_credora}})." });
  const saleId = (await rpc(st.session, "complete_sale", { p_application_id: app.id, p_first_due_on: day(30) })).data;
  await service("PATCH", `/rest/v1/sales?id=eq.${saleId}`, { payout_model: "installments" }, { Prefer: "return=minimal" });
  // Accept in the DB with real PDF evidence, without calling the HTTP route that issues an Asaas entry charge.
  // The contract HTTP route and sandbox charge creation are covered by suites 01 and 30.
  const contract = (await service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleId}&select=body_sha256`)).data?.[0];
  const portalToken = (await rpc(st.session, "create_portal_link", { p_sale_id: saleId })).data;
  const pdfBytes = qaPdf();
  const pdfSha256 = createHash("sha256").update(pdfBytes).digest("hex");
  acceptedPdfPath = `${saleId}/${randomUUID()}.pdf`;
  const uploadPdf = await fetch(`${URL_}/storage/v1/object/sale-contracts/${acceptedPdfPath}`, {
    method: "POST",
    headers: {
      apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/pdf", "cache-control": "max-age=3600",
      "x-upsert": "false", "x-metadata": Buffer.from(JSON.stringify({ sha256: pdfSha256 })).toString("base64"),
    },
    body: pdfBytes,
  });
  check("PDF de evidência armazenado para o fixture", uploadPdf.ok, `HTTP ${uploadPdf.status}`);
  const acceptedAt = new Date().toISOString();
  const acceptance = await srpc("portal_accept_contract_with_evidence", {
    p_token: portalToken, p_full_name: customer.full_name, p_sha256: contract?.body_sha256, p_accepted: true,
    p_accepted_at: acceptedAt, p_pdf_sha256: pdfSha256, p_pdf_path: acceptedPdfPath, p_ip: "127.0.0.1", p_user_agent: "QA manual write-off fixture",
  });
  check("contrato aceito com evidência sem emitir cobrança", uploadPdf.ok && acceptance.ok && acceptance.data === "accepted", JSON.stringify(acceptance.data));
  const chargeId = `asaas:test:qa-dbx-${tag}`;
  const inst = (await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=id,installment_number,due_on,amount_cents,status&order=installment_number`)).data ?? [];
  await rpc(F, "register_installment_boleto", { p_installment_id: inst[0].id, p_boleto_url: `https://example.com/qa-${tag}-1`, p_digitable_line: "00190000090000000000000000000000000000000000000" });
  await service("PATCH", `/rest/v1/installments?id=eq.${inst[0].id}`, { provider_charge_id: chargeId }, { Prefer: "return=minimal" });
  const byNumber = (n) => inst.find((row) => row.installment_number === n);
  const payouts = async (filter) => (await service("GET", `/rest/v1/store_payouts?${filter}&select=id,status,amount_cents,cancel_reason&order=created_at`)).data ?? [];
  const summaryPending = async () => Number(((await rpc(A, "payout_summary", { p_store_id: storeId })).data ?? []).find((r) => r.status === "pending")?.amount_cents ?? -1);
  const dashboardPending = async () => Number(((await rpc(A, "operator_dashboard", { p_since: day(-30) })).data ?? []).find((r) => r.store_id === storeId)?.payout_pending_cents ?? -1);
  const reverse = (s, id, reason = "Baixa feita por engano (QA)") => rpc(s, "reverse_manual_payment", { p_installment_id: id, p_reason: reason });

  // 1. Manual payment, then undo.
  const two = byNumber(2);
  check("baixa manual da parcela 2", (await manualWriteoff(service, rpc, F, "installment", two.id, { p_installment_id: two.id, p_paid_on: day(0), p_note: "QA", p_received_cents: null })).ok);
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
  check("parcela volta ao estado anterior", back?.status === "scheduled" && back.paid_at === null && back.paid_amount_cents === null && back.paid_method === null, JSON.stringify(back));
  const cancelled = await payouts(`installment_id=eq.${two.id}`);
  check("repasse fica cancelado com motivo", cancelled.length === 1 && cancelled[0].status === "cancelled" && cancelled[0].cancel_reason?.includes("QA"), JSON.stringify(cancelled));
  check("resumo de repasses ignora o cancelado", (await summaryPending()) === pendingBefore - cancelled[0].amount_cents);
  check("painel do operador ignora o cancelado", (await dashboardPending()) === pendingBefore - cancelled[0].amount_cents);
  const audit = (await service("GET", `/rest/v1/audit_events?application_id=eq.${app.id}&event_type=eq.installment.payment_reversed&select=details`)).data ?? [];
  check("auditoria do desfazer com motivo", audit.length === 1 && audit[0].details?.reason?.includes("QA") && audit[0].details?.restored_status === "scheduled", JSON.stringify(audit));
  check("desfazer de novo é recusado", !(await reverse(F, two.id)).ok);

  // 2. Paying again creates a new payout.
  check("nova baixa depois do desfazer", (await manualWriteoff(service, rpc, F, "installment", two.id, { p_installment_id: two.id, p_paid_on: day(0), p_note: "QA 2", p_received_cents: null })).ok);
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
  const entryWriteoff = await manualWriteoff(service, rpc, F, "entry", saleId, { p_sale_id: saleId, p_paid_on: day(0), p_note: "QA" });
  check("baixa manual da entrada", entryWriteoff.ok, JSON.stringify(entryWriteoff.data));
  check("analista não desfaz entrada", !(await rpc(analyst.session, "reverse_manual_entry_payment", { p_sale_id: saleId, p_reason: "Engano QA" })).ok);
  const entryReversal = await rpc(F, "reverse_manual_entry_payment", { p_sale_id: saleId, p_reason: "Engano QA" });
  check("financeiro desfaz a entrada", entryReversal.ok, JSON.stringify(entryReversal.data));
  const entry = (await service("GET", `/rest/v1/sales?id=eq.${saleId}&select=entry_status,entry_paid_at,entry_paid_method`)).data?.[0];
  check("entrada volta a ficar pendente", entry?.entry_status === "pending" && entry.entry_paid_at === null && entry.entry_paid_method === null, JSON.stringify(entry));
  check("repasse da entrada cancelado", (await payouts(`sale_id=eq.${saleId}&source=eq.entry`)).every((p) => p.status === "cancelled"));
  await manualWriteoff(service, rpc, F, "entry", saleId, { p_sale_id: saleId, p_paid_on: day(0), p_note: "QA 2" });
  const entryPayouts = await payouts(`sale_id=eq.${saleId}&source=eq.entry`);
  check("nova baixa da entrada gera novo repasse", entryPayouts.length === 2 && entryPayouts.filter((p) => p.status === "pending").length === 1, JSON.stringify(entryPayouts));

  // 6. Screens.
  await manualWriteoff(service, rpc, F, "installment", byNumber(3).id, { p_installment_id: byNumber(3).id, p_paid_on: day(0), p_note: "QA", p_received_cents: null });
  check("financeiro vê o botão Desfazer baixa", (await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}?aba=venda`, F)).includes("Desfazer baixa"));
  check("analista não vê o botão Desfazer baixa", !(await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}?aba=venda`, analyst.session)).includes("Desfazer baixa"));
  check("loja vê o repasse cancelado como Cancelado", (await page(STORE_HOST, "/loja/repasses", st.session)).includes("Cancelado"));
} catch (error) {
  check("execução", false, error instanceof Error ? error.message : String(error));
} finally {
  if (acceptedPdfPath) await service("DELETE", "/storage/v1/object/sale-contracts", { prefixes: [acceptedPdfPath] });
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
