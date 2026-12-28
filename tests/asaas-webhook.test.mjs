import { readSource } from "./_source.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";
import { loadTs } from "./_ts-module.mjs";
const bankApi = loadTs("src/lib/bank/asaas-api.ts", { "server-only": {} });
const { confirmedTransferEndToEnd } = loadTs("src/lib/bank/asaas.ts");
function setup({ configured = true, valid = true, event = "PAYMENT_CONFIRMED", payment = null, settlementOutcome = "installment_paid", flagReviewErrors = 0, transfer = null, transferError = null } = {}) {
  const calls = [], writes = [];
  const logs = [];
  const rows = { asaas_webhook_log: { event_id: "evt_1", event_type: event, remote_id: "pay_1", processed_at: null } };
  const client = { from(table) { calls.push(table); const q = { upsert: data => { writes.push({ table, data }); return q; }, insert: data => { writes.push({ table, data }); return q; }, update: data => { if (data.pix_end_to_end_id) writes.push({ table, data }); return q; }, select: () => q, eq: () => q, neq: () => q, maybeSingle: () => q, then: (resolve, reject) => Promise.resolve({ data: rows[table] ?? null, error: null }).then(resolve, reject) }; return q; }, rpc: async (name, args) => { calls.push(name, { rpc: name, args }); if (name === "flag_payment_review" && flagReviewErrors > 0) { flagReviewErrors--; return { data: null, error: { code: "XX000" } }; } return { data: name === "record_provider_payment" ? settlementOutcome : "installment_paid", error: null }; } };
  const source = readFileSync(new URL("../src/app/api/webhooks/asaas/route.ts", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  const overrides = { "next/server": { NextResponse: { json: Response.json } }, "@/lib/bank/asaas": { getBankConfig: () => configured ? { environment: "production", apiKey: "api" } : null, verifyAsaasWebhook: () => valid, internalChargeId: (id, environment) => `asaas:${environment}:${id}`, amountToCents: value => Math.round(Number(value) * 100) }, "@/lib/bank/asaas-api": { getPayment: async () => { if (!payment) throw Error("Unexpected provider call"); return payment; }, getTransfer: () => { throw transferError ?? new Error("Unexpected provider call"); } }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => { calls.push("admin"); return client; } }, "@/lib/http/bounded-body": { readBoundedJson: request => request.json(), BodyTooLargeError: class extends Error {} }, "@/lib/logger": { logger: { error: (fields, message) => logs.push({ fields, message }), warn: (fields, message) => logs.push({ fields, message }) } } };
  overrides["@/lib/bank/asaas"].confirmedTransferEndToEnd = confirmedTransferEndToEnd;
  if (transfer) overrides["@/lib/bank/asaas-api"].getTransfer = async () => transfer;
  overrides["@/lib/bank/asaas-api"].confirmedRefundCents = bankApi.confirmedRefundCents;
  overrides["@/lib/bank/pix-automatic-fallback"] = { PIX_INSTRUCTION_REFUSED: "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED",
    publishAutomaticPixFallback: async (_admin, _config, type, id) => { calls.push(["automaticFallback", type, id]); return "ready"; } };
  const processor = loadTs("src/lib/bank/asaas-webhook.ts", overrides);
  overrides["@/lib/bank/asaas-webhook"] = processor;
  new Function("require", "module", "exports", "process", js)(name => overrides[name] ?? {}, module, module.exports, { env: { ASAAS_WEBHOOK_TOKEN: "x".repeat(40) } });
  return { calls, rows, writes, logs, post: body => module.exports.POST(new Request("https://app.test/api/webhooks/asaas", { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } })),
    retry: logged => processor.processAsaasWebhook({ config: { environment: "production" }, admin: client,
      eventId: "production:evt_1", type: logged.event_type, remoteId: logged.remote_id, logged, body: {}, reprocessing: true }) };
}
test("chargeback requests are mandatory in the Asaas webhook and monitored by health", () => {
  assert.ok(bankApi.REQUIRED_WEBHOOK_EVENTS.includes("PAYMENT_CHARGEBACK_REQUESTED"));
  const health = readSource(new URL("../src/app/api/cron/saude/route.ts", import.meta.url));
  assert.match(health, /missingRequiredWebhookEvents\(mine\)/);
  const docs = readFileSync(new URL("../docs/integrations/asaas.md", import.meta.url), "utf8");
  assert.match(docs, /Eventos requeridos[^\n]*PAYMENT_CHARGEBACK_REQUESTED/);
});

test("terminal transfer evidence is persisted from the provider lookup, never the webhook payload", async () => {
  const event = "TRANSFER_DONE";
  const code = `E${"3".repeat(31)}`;
  for (const status of ["DONE", "PENDING"]) {
    const remote = { id: "transfer_qa", value: 45, status, endToEndIdentifier: code };
    const s = setup({ event, transfer: remote });
    s.rows.asaas_operations = { id: "op", remote_id: remote.id, amount_cents: 4500 };
    s.rows.asaas_webhook_log.remote_id = remote.id;
    const r = await s.post({ id: "evt_1", event, transfer: { id: remote.id, endToEndIdentifier: `E${"4".repeat(31)}` } });
    assert.equal(r.status, 200);
    const endToEnd = s.writes.find(item => item.table === "asaas_operations")?.data.pix_end_to_end_id;
    assert.equal(endToEnd, status === "DONE" ? code : undefined);
    assert.equal(s.calls.includes("record_payout_event"), status === "DONE");
  }
});

test("settled events for one Asaas payment are serialized and do not become duplicate-payment reviews", () => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migrations = readdirSync(directory).filter(name => name.endsWith(".sql")).sort().reverse();
  const migration = migrations.map(name => readSource(new URL(name, directory)))
    .find(source => source.includes("create or replace function public.record_provider_payment"));
  assert.ok(migration, "record_provider_payment migration exists");
  assert.match(migration, /(?:pg_catalog\.)?pg_advisory_xact_lock\((?:pg_catalog\.)?hashtextextended\(p_provider\s*\|\|\s*':'\s*\|\|\s*p_charge_id,\s*0\)\)/i);
  assert.match(migration, /if exists\s*\([\s\S]*from public\.provider_webhook_events[\s\S]*provider\s*=\s*p_provider[\s\S]*charge_id\s*=\s*p_charge_id[\s\S]*event_id\s*<>\s*p_event_id[\s\S]*outcome in\s*\([\s\S]*'installment_paid'/i);
  assert.match(migration, /'already_paid'/);
  const fixture = readFileSync(new URL("../tests/db/asaas.sql", import.meta.url), "utf8");
  assert.match(fixture, /qa-card-lifecycle/);
  assert.match(fixture, /qa-duplicate-lifecycle/);
  assert.match(fixture, /qa-card-new-payment/);
});
test("an explicitly empty Asaas webhook event list is unhealthy; a missing legacy list stays compatible", () => {
  const missing = bankApi.missingRequiredWebhookEvents([{ url: "https://app.test/api/webhooks/asaas" }]);
  assert.deepEqual(missing, []);
  assert.deepEqual(bankApi.missingRequiredWebhookEvents([{ events: [] }]), [...bankApi.REQUIRED_WEBHOOK_EVENTS]);
  assert.deepEqual(bankApi.missingRequiredWebhookEvents([{ events: ["PAYMENT_RECEIVED"] }]), bankApi.REQUIRED_WEBHOOK_EVENTS.filter(event => event !== "PAYMENT_RECEIVED"));
  assert.deepEqual(bankApi.missingRequiredWebhookEvents([{ events: [...bankApi.REQUIRED_WEBHOOK_EVENTS] }]), []);
});
test("Asaas webhook fails closed without configuration", async () => { const s = setup({ configured: false }); assert.equal((await s.post({})).status, 503); assert.deepEqual(s.calls, []); });
test("Asaas webhook authenticates before any privileged access", async () => { const s = setup({ valid: false }); assert.equal((await s.post({})).status, 401); assert.deepEqual(s.calls, []); });
test("an automatic debit refusal identifies the instruction and never settles the payment", async () => {
  const event = "PIX_AUTOMATIC_RECURRING_PAYMENT_INSTRUCTION_REFUSED";
  const s = setup({ event });
  const id = "80488f08-dd75-4bf3-85a3-bf4ee1e8986e";
  s.rows.asaas_webhook_log.remote_id = id;
  const response = await s.post({ id: "evt_1", event, paymentInstruction: { id } });
  assert.deepEqual(await response.json(), { outcome: "ready" });
  assert.ok(s.calls.some(call => Array.isArray(call) && call[0] === "automaticFallback" && call[2] === id));
  assert.ok(!s.calls.includes("record_provider_payment"));
});
test("Asaas webhook rejects malformed events", async () => { for (const body of [null, [], {}, { id: "evt" }, { id: "evt", event: 5 }]) { const s = setup(); assert.equal((await s.post(body)).status, 400); assert.ok(!s.calls.includes("record_provider_payment")); } });
test("authenticated events outside the handled families or without an object are acknowledged and ignored", async () => { for (const body of [{ id: "evt", event: "ACCOUNT_STATUS_UPDATED", accountStatus: {} }, { id: "evt", event: "INVOICE_CREATED", invoice: { id: "inv_1" } }, { id: "evt", event: "PAYMENT_RECEIVED" }, { id: "evt", event: "TRANSFER_DONE", transfer: {} }]) { const s = setup(); const r = await s.post(body); assert.equal(r.status, 200); assert.equal((await r.json()).outcome, "ignored"); assert.deepEqual(s.calls, []); assert.ok(!s.writes.length); } });
test("confirmed funds are recorded without a financial settlement", async () => { const s = setup({ payment: { id: "pay_1", customer: "cus_1", billingType: "PIX", value: 10, status: "CONFIRMED", externalReference: "cmp_1" } }); s.rows.asaas_operations = { id: "op" }; const r = await s.post({ id: "evt_1", event: "PAYMENT_CONFIRMED", payment: { id: "pay_1" } }); assert.equal(r.status, 200); assert.equal((await r.json()).outcome, "awaiting_available_balance"); assert.ok(s.calls.includes("asaas_webhook_log")); assert.ok(!s.calls.includes("record_provider_payment")); });
test("received webhook with a stale Asaas status is logged for operator reconciliation", async () => {
  const s = setup({ event: "PAYMENT_RECEIVED", payment: { id: "pay_1", customer: "cus_1", billingType: "PIX", value: 10, status: "CONFIRMED", externalReference: "cmp_1" } });
  s.rows.asaas_operations = { id: "op", external_reference: "cmp_1" };
  const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).outcome, "operator_review_status_pending");
  assert.ok(s.writes.some(({ table, data }) => table === "asaas_webhook_anomalies" && data.reason === "payment_received_status_pending"));
  assert.ok(!s.calls.includes("record_provider_payment"));
});
test("a processed receipt can be retried with the original identity after the provider confirms it", async () => {
  const s = setup({ event: "PAYMENT_RECEIVED", payment: { id: "pay_1", customer: "cus_1", billingType: "PIX", value: 10, netValue: 9,
    status: "RECEIVED", externalReference: "cmp_1", paymentDate: "2026-11-09" } });
  s.rows.asaas_operations = { id: "op", external_reference: "cmp_1", customer_id: "cus_1", billing_type: "PIX", amount_cents: 1000, remote_id: "pay_1" };
  s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  s.rows.asaas_webhook_log.processed_at = "2026-11-10T12:00:00Z";
  const post = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.deepEqual(await post.json(), { outcome: "duplicate" });
  const retried = await s.retry(s.rows.asaas_webhook_log);
  assert.deepEqual(await retried.json(), { outcome: "installment_paid" });
  const settlement = s.calls.find(item => item.rpc === "record_provider_payment");
  assert.equal(settlement.args.p_event_id, "production:evt_1");
  assert.equal(settlement.args.p_charge_id, "asaas:production:pay_1");
});
test("stale received event for a payment outside CredCompras does not create a provider-status anomaly", async () => {
  const s = setup({ event: "PAYMENT_RECEIVED", payment: { id: "pay_1", customer: "cus_1", billingType: "PIX", value: 10, status: "CONFIRMED", externalReference: "external", paymentDate: "2026-11-09" }, settlementOutcome: "unknown_charge" });
  const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).outcome, "external_payment");
  assert.ok(s.calls.some(item => item.rpc === "mark_external_provider_payment" && item.args.p_event_id === "production:evt_1"));
  assert.ok(!s.calls.includes("flag_payment_review"));
  assert.ok(!s.writes.some(({ table, data }) => table === "asaas_webhook_anomalies" && data.reason === "payment_received_status_pending"));
});
test("an unknown payment that carries an app reference still goes to operator review", async () => {
  const s = setup({ event: "PAYMENT_RECEIVED", payment: { id: "pay_1", customer: "cus_1", billingType: "PIX", value: 10, netValue: 9, status: "RECEIVED",
    externalReference: "installment:10000000-0000-4000-8000-000000000001", paymentDate: "2026-11-09" }, settlementOutcome: "unknown_charge" });
  const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal((await r.json()).outcome, "operator_review");
  assert.ok(!s.calls.some(item => item.rpc === "mark_external_provider_payment"));
});
test("stale received event for a Pix Automático entry is logged before it can be attached", async () => {
  const s = setup({ event: "PAYMENT_RECEIVED", payment: { id: "pay_1", customer: "cus_1", billingType: "PIX", value: 10, status: "CONFIRMED", pixQrCodeId: "qr_1" } });
  s.rows.pix_automatic_authorizations = { id: "auth_1" };
  const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).outcome, "operator_review_status_pending");
  assert.ok(s.writes.some(({ table, data }) => table === "asaas_webhook_anomalies" && data.reason === "payment_received_status_pending"));
  assert.ok(!s.calls.includes("attach_pix_automatic_entry_payment"));
});
test("an event of a charge the app never created is recorded without any provider call", async () => {
  const s = setup({ event: "PAYMENT_DELETED" });
  const r = await s.post({ id: "evt_1", event: "PAYMENT_DELETED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200); assert.equal((await r.json()).outcome, "untracked");
  assert.ok(!s.calls.includes("flag_payment_review"));
});
test("a tracked chargeback is sent to operator review", async () => {
  const s = setup({ event: "PAYMENT_CHARGEBACK_REQUESTED", payment: { id: "pay_1", customer: "cus_1", billingType: "BOLETO", value: 407.91, netValue: 403, status: "RECEIVED", externalReference: "cmp_1", paymentDate: "2026-11-09" } });
  s.rows.asaas_operations = { id: "op" };
  const r = await s.post({ id: "evt_1", event: "PAYMENT_CHARGEBACK_REQUESTED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).outcome, "operator_review");
  assert.ok(s.calls.some(call => call.rpc === "record_asaas_payment_review"));
});

test("an old tracked chargeback creates a reconciliation event without invoking settlement", async () => {
  const s = setup({ event: "PAYMENT_CHARGEBACK_REQUESTED", payment: { id: "pay_1", customer: "cus_1", billingType: "CREDIT_CARD", value: 37, status: "CHARGEBACK_REQUESTED", externalReference: "cmp_1" } });
  s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  const response = await s.post({ id: "evt_1", event: "PAYMENT_CHARGEBACK_REQUESTED", payment: { id: "pay_1" } });
  assert.deepEqual(await response.json(), { outcome: "operator_review" });
  assert.deepEqual(s.calls.find(call => call.rpc === "record_asaas_payment_review")?.args, {
    p_event_id: "production:evt_1", p_charge_id: "asaas:production:pay_1", p_outcome: "asaas:PAYMENT_CHARGEBACK_REQUESTED", p_amount_cents: 3700,
  });
  assert.ok(!s.calls.includes("record_provider_payment"));
});

test("tracked disputes and won disputes are recorded for review without settling", async () => {
  for (const event of ["PAYMENT_CHARGEBACK_DISPUTE", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL"]) {
    const scenario = setup({ event, payment: { id: "pay_1", billingType: "CREDIT_CARD", value: 37, externalReference: "cmp_1" } });
    scenario.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
    const response = await scenario.post({ id: "evt_1", event, payment: { id: "pay_1" } });
    assert.deepEqual(await response.json(), { outcome: "operator_review" });
    assert.equal(scenario.calls.find(call => call.rpc === "record_asaas_payment_review")?.args.p_outcome, `asaas:${event}`);
    assert.ok(!scenario.calls.includes("record_provider_payment"));
    assert.ok(bankApi.REQUIRED_WEBHOOK_EVENTS.includes(event));
  }
});

test("only completed refund cents from the provider lookup are stored for review", async () => {
  const event = "PAYMENT_PARTIALLY_REFUNDED";
  const s = setup({ event, payment: { id: "pay_1", billingType: "CREDIT_CARD", value: 37, status: "CONFIRMED", refunds: [
    { status: "DONE", value: 3.75 }, { status: "PENDING", value: 12 }, { status: "CANCELLED", value: 2 }, { status: "DONE", value: 1.25 },
  ] } });
  s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  const response = await s.post({ id: "evt_1", event, payment: { id: "pay_1", refunds: [{ status: "DONE", value: 37 }] } });
  assert.deepEqual(await response.json(), { outcome: "operator_review" });
  assert.deepEqual(s.calls.find(call => call.rpc === "record_asaas_payment_review")?.args, {
    p_event_id: "production:evt_1", p_charge_id: "asaas:production:pay_1", p_outcome: `asaas:${event}`, p_amount_cents: 3700, p_refunded_cents: 500,
  });
  assert.ok(!s.calls.includes("record_provider_payment"));
});

test("an integral refund without consistent Asaas evidence stays in review without an amount", async () => {
  for (const [status, refunds] of [["REFUNDED", null], ["REFUNDED", [{ status: "DONE", value: 5 }]], ["CHARGEBACK_DISPUTE", [{ status: "DONE", value: 37 }]]]) {
    const event = "PAYMENT_REFUNDED";
    const s = setup({ event, payment: { id: "pay_1", billingType: "CREDIT_CARD", value: 37, status, refunds } });
    s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
    const response = await s.post({ id: "evt_1", event, payment: { id: "pay_1" } });
    assert.deepEqual(await response.json(), { outcome: "operator_review" });
    assert.equal(s.calls.find(call => call.rpc === "record_asaas_payment_review")?.args.p_refunded_cents, undefined);
  }
});

test("a confirmed integral refund stores the entire returned amount for independent approval", async () => {
  const event = "PAYMENT_REFUNDED";
  const s = setup({ event, payment: { id: "pay_1", billingType: "CREDIT_CARD", value: 37, status: "REFUNDED", refunds: [{ status: "DONE", value: 37 }] } });
  s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  const response = await s.post({ id: "evt_1", event, payment: { id: "pay_1" } });
  assert.deepEqual(await response.json(), { outcome: "operator_review" });
  assert.equal(s.calls.find(call => call.rpc === "record_asaas_payment_review")?.args.p_refunded_cents, 3700);
  assert.ok(!s.calls.includes("record_provider_payment"));
});
test("an approved credit card settles on confirmation", async () => {
  const card = { id: "pay_1", customer: "cus_1", billingType: "CREDIT_CARD", value: 407.91, netValue: 395, status: "CONFIRMED", externalReference: "cmp_1", confirmedDate: "2026-11-09" };
  const s = setup({ event: "PAYMENT_CONFIRMED", payment: card });
  s.rows.asaas_operations = { id: "op", amount_cents: 40791, customer_id: "cus_1", billing_type: "CREDIT_CARD", remote_id: "pay_1", external_reference: "cmp_1" };
  s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  const r = await s.post({ id: "evt_1", event: "PAYMENT_CONFIRMED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200);
  const settlement = s.calls.find(call => call.rpc === "record_provider_payment").args;
  assert.equal(settlement.p_amount_cents, 40791); assert.equal(settlement.p_paid_at, "2026-11-09T15:00:00.000Z");
  assert.ok(!s.writes.some(write => write.table === "asaas_receipts"), "confirmation must not count card funds as received");
});
test("an approved card receipt is recorded only after Asaas reports funds received", async () => {
  const card = { id: "pay_1", customer: "cus_1", billingType: "CREDIT_CARD", value: 407.91, netValue: 395, status: "RECEIVED", externalReference: "cmp_1", paymentDate: "2026-12-09" };
  const s = setup({ event: "PAYMENT_RECEIVED", payment: card });
  s.rows.asaas_operations = { id: "op", amount_cents: 40791, customer_id: "cus_1", billing_type: "CREDIT_CARD", remote_id: "pay_1", external_reference: "cmp_1" };
  s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200);
  assert.ok(s.writes.some(write => write.table === "asaas_receipts" && write.data.payment_id === "pay_1"));
});
test("already processed Asaas event has no repeated financial effects", async () => { const s = setup({ event: "PAYMENT_RECEIVED" }); s.rows.asaas_webhook_log.processed_at = new Date().toISOString(); const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } }); assert.equal(r.status, 200); assert.ok(!s.calls.includes("record_provider_payment")); });
const received = { id: "pay_1", customer: "cus_1", billingType: "BOLETO", value: 407.91, netValue: 403, status: "RECEIVED", externalReference: "cmp_1", paymentDate: "2026-11-09" };
function receivedSetup(payment = received) {
  const s = setup({ event: "PAYMENT_RECEIVED", payment, settlementOutcome: arguments.length > 1 ? arguments[1] : "installment_paid" });
  s.rows.asaas_operations = { id: "op", amount_cents: 40791, customer_id: "cus_1", billing_type: "BOLETO", remote_id: "pay_1", external_reference: "cmp_1" };
  s.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  return s;
}
test("a new provider receipt for an already paid obligation opens review", async () => {
  const s = receivedSetup(received, "already_paid");
  const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).outcome, "operator_review");
  assert.ok(s.calls.some(call => call.rpc === "flag_payment_review"));
});
test("a receipt above an entry, fee or top-up is sent to operator review", async () => {
  const s = receivedSetup(received, "amount_above_entry");
  const response = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { outcome: "operator_review" });
  assert.ok(s.calls.some(call => call.rpc === "flag_payment_review" && call.args.p_outcome === "amount_above_entry"));
  assert.ok(s.writes.some(write => write.table === "asaas_receipts" && write.data.gross_cents === 40791));
});
test("a review persistence failure can be retried without accepting the payment", async () => {
  const retry = setup({ event: "PAYMENT_RECEIVED", payment: received, settlementOutcome: "already_paid", flagReviewErrors: 1 });
  retry.rows.asaas_operations = { id: "op", amount_cents: 40791, customer_id: "cus_1", billing_type: "BOLETO", remote_id: "pay_1", external_reference: "cmp_1" };
  retry.rows.bank_charge_history = { charge_id: "asaas:production:pay_1" };
  assert.equal((await retry.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } })).status, 503);
  assert.equal((await retry.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } })).status, 200);
  assert.ok(retry.calls.filter(call => call.rpc === "record_provider_payment").length >= 2);
});
test("received payment settles gross value and records fee separately, ignoring body-supplied amounts", async () => {
  const s = receivedSetup(); const r = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1", value: 0.01, netValue: 0.01 } });
  assert.equal(r.status, 200);
  const settlement = s.calls.find(call => call.rpc === "record_provider_payment").args;
  assert.equal(settlement.p_amount_cents, 40791); assert.equal(settlement.p_provider, "asaas"); assert.equal(settlement.p_paid_at, "2026-11-09T15:00:00.000Z");
  const receipt = s.writes.find(write => write.table === "asaas_receipts").data;
  assert.equal(receipt.fee_cents, 491); assert.equal(receipt.net_cents, 40300); assert.equal(receipt.gross_cents, 40791);
});
test("mismatched Asaas customer never settles the internal obligation", async () => {
  const s = receivedSetup({ ...received, customer: "cus_foreign" });
  const response = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, "operator_review_mismatch");
  assert.ok(s.calls.some(call => call.rpc === "flag_payment_review"));
  assert.ok(s.writes.some(write => write.table === "asaas_webhook_anomalies"));
  assert.ok(!s.calls.includes("record_provider_payment"));
});

test("reused Asaas event ID with different payload is persisted as an anomaly and acknowledged", async () => {
  const s = setup({ event: "PAYMENT_CONFIRMED" });
  const response = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_other" } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, "event_mismatch_review");
  assert.ok(s.writes.some(write => write.table === "asaas_webhook_anomalies"));
  assert.ok(!s.calls.includes("record_provider_payment"));
});
test("a payment of a charge never attached waits briefly, then goes to review without settling or blocking the queue", async () => {
  const fresh = receivedSetup(); delete fresh.rows.bank_charge_history; fresh.rows.asaas_webhook_log.received_at = new Date().toISOString();
  assert.equal((await fresh.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } })).status, 503);
  assert.ok(!fresh.calls.includes("flag_unattached_asaas_payment"));
  const old = receivedSetup(); delete old.rows.bank_charge_history; old.rows.asaas_webhook_log.received_at = new Date(Date.now() - 11 * 60_000).toISOString();
  const r = await old.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(r.status, 200); assert.equal((await r.json()).outcome, "operator_review_unattached");
  assert.deepEqual(old.calls.find(call => call.rpc === "flag_unattached_asaas_payment").args, { p_operation: "op", p_remote_id: "pay_1", p_amount_cents: 40791 });
  assert.ok(!old.calls.includes("record_provider_payment"));
});
test("invalid provider fees never reduce the payment or store payout", async () => {
  const s = receivedSetup({ ...received, netValue: 500 });
  const response = await s.post({ id: "evt_1", event: "PAYMENT_RECEIVED", payment: { id: "pay_1" } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, "operator_review_mismatch");
  assert.ok(s.calls.some(call => call.rpc === "flag_payment_review"));
  assert.ok(s.writes.some(write => write.table === "asaas_webhook_anomalies"));
  assert.ok(!s.calls.includes("record_provider_payment"));
});

test("failed Asaas transfer confirmation logs a safe diagnostic and preserves retry response", async () => {
  const providerError = Object.assign(new Error("do not log this message"), { code: "asaas_network_error" });
  const s = setup({ event: "TRANSFER_DONE", transferError: providerError });
  const response = await s.post({ id: "evt_1", event: "TRANSFER_DONE", transfer: { id: "pay_1" } });
  assert.equal(response.status, 503);
  assert.deepEqual(s.logs, [{ fields: { eventType: "TRANSFER_DONE", code: "asaas_network_error" }, message: "Asaas webhook processing failed; event remains pending" }]);
  assert.ok(!JSON.stringify(s.logs).includes("do not log this message"));
});
