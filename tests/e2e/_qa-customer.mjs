// QA customer with contacts and a completed sale (first installment paid, the others open) in a new QA store,
// for the customer app checks. Same flow as suite 21; removed by cleanup.sql (store loja-teste-qa-*, users qa-*@example.com).
import { randomBytes, randomUUID } from "node:crypto";
import { manualWriteoff } from "./_manual-writeoff.mjs";
import { freshCpf } from "./_ids.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
const must = (step, r, ok = r.ok) => { if (!ok) throw new Error(`cliente QA (${step}): HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`); return r.data; };

/** Creates the QA customer and returns { cpf, name, storeId, saleId }. Throws with the failing step. */
export async function createQaCustomer(label) {
  const tag = `${label}-${Date.now().toString(36)}`;
  const user = async (name, membership) => {
    const email = `qa-${name}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
    const id = must(`usuário ${name}`, await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true })).id;
    if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: id, active: true, ...membership }, { Prefer: "return=minimal" });
    const session = must(`login ${name}`, await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } }));
    return { id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
  };
  const admin = await user("cli-admin", { role: "operator", operator_role: "admin" });
  const owner = await user("cli-dono");
  const A = admin.session;
  const storeRes = await rpc(A, "create_store", { p_name: `Loja Teste QA Cliente ${tag}`, p_slug: `loja-teste-qa-cli-${tag}` });
  const storeId = must("loja", storeRes, typeof storeRes.data === "string");
  must("vínculo", await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" }));
  owner.session = await enrollQaMfa(call, owner.session);
  // The store session must carry the second factor (stores require it); the pre-membership one fails RLS.
  const S = owner.session;

  const cpf = freshCpf(), name = `Cliente App QA ${tag}`;
  const phone = `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const customer = must("cliente", await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, full_name: name, cpf, birth_date: "1990-05-10", phone, email: `qa-${cpf}@teste.invalid`, postal_code: "01001000", address_line: "Praça da Sé", address_number: "1", neighborhood: "Sé", city: "São Paulo", state: "SP" } }))[0];
  const app = must("solicitação", await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } }))[0];
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001).
  const docs = [];
  for (const [type, month] of [["identity", null], ["address", null], ...[1, 2, 3].map((b) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - b); return ["bank_statement", d.toISOString().slice(0, 8) + "01"]; }), ["payslip", null]]) {
    const path = `${storeId}/${app.id}/${randomUUID()}.png`;
    must(`envio ${type}`, await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } }));
    docs.push({ document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month });
  }
  must("envio da solicitação", await rpc(S, "submit_application", { p_application_id: app.id, p_documents: docs }));
  must("análise", await rpc(A, "start_application_review", { p_application_id: app.id }));
  must("aprovação", await rpc(A, "review_application", { p_application_id: app.id, p_action: "approved", p_reason: null, p_approved_sale_amount_cents: 90000, p_approved_entry_cents: 0, p_approved_installment_count: 3, p_approved_addon_rate_bps: 300, p_valid_until: day(7) }));
  const saleRes = await rpc(S, "complete_sale", { p_application_id: app.id, p_first_due_on: day(20) });
  const saleId = must("venda", saleRes, typeof saleRes.data === "string");
  const first = must("parcelas", await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=id&order=installment_number&limit=1`))[0];
  must("baixa", await manualWriteoff(service, rpc, A, "installment", first.id, { p_installment_id: first.id, p_paid_on: day(0), p_note: "QA", p_received_cents: null }));
  return { cpf, name, storeId, saleId };
}
