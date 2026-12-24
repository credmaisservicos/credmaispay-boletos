import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { normalizeCnpj } from "../src/lib/validation/cnpj.ts";
import { readFileSync } from "node:fs";
import { readSource } from "./_source.mjs";
const require = createRequire(import.meta.url);
function moduleAt(path, imports) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} }; new Function("require", "module", "exports", output)(name => name === "server-only" ? {} : Object.hasOwn(imports, name) ? imports[name] : require(name), module, module.exports); return module.exports;
}
function setup({ timeout = false, qrFailure = false, preExisting = false, transferTimeout = false, transferEndToEnd, listedDocument, companyPayer, blockCharge = false } = {}) {
  const api = moduleAt("../src/lib/bank/asaas-api.ts", { "@/lib/provider-observability": { fetchProvider: (_provider, ...args) => fetch(...args) } }), calls = [], writes = [];
  let expiredQr = false, claimed = false, op, remotePayment, qrCalls = 0, generation = 0, paymentNumber = 122;
  const client = {
    from(table) {
      let values;
      const q = { select: () => q, eq: () => q, in: () => q, maybeSingle: () => q, update: data => { values = data; return q; }, then(resolve, reject) {
        if (values) { Object.assign(op, values); writes.push(values); }
        return Promise.resolve({ data: table === "asaas_operations" ? op : { store_id: "store" }, error: null }).then(resolve, reject);
      } }; return q;
    },
    async rpc(name, args) {
      if (name === "charge_payer_context") return { data: blockCharge ? null : {
        store_id: "store", company_payer: args.p_store_pays_entry ? null : companyPayer ?? null,
      }, error: null };
      if (name === "remember_asaas_charge") return { error: null };
      if (op?.state === "closed") { op = undefined; claimed = false; generation++; }
      op ??= { id: `operation-${generation}`, created_at: new Date().toISOString(), creator: "creator", store_id: "store", amount_cents: args.p_amount, external_reference: `${args.p_external}:${generation}`, target_reference: args.p_reference, remote_id: null, customer_id: null, state: "creating", billing_type: args.p_billing };
      const data = { ...op, owner: !claimed && !preExisting }; claimed = true; return { data, error: null };
    },
  };
  async function request(config, path, method = "GET", body) {
    calls.push({ path, method, body });
    if (path.startsWith("/customers?")) return { data: listedDocument ? [{
      id: "cus_existing", cpfCnpj: listedDocument,
      externalReference: new URLSearchParams(path.split("?")[1]).get("externalReference"),
    }] : [] };
    if (path === "/customers") return { id: "cus_123" };
    if (path.startsWith("/payments?")) return { data: [] };
    if (path === "/payments") {
      if (timeout) throw new api.BankError("timeout", 0, true);
      remotePayment = { ...body, id: `pay_${++paymentNumber}`, status: "PENDING", bankSlipUrl: "https://www.asaas.com/b/pdf/test" }; return remotePayment;
    }
    if (path.endsWith("/pixQrCode")) { if (remotePayment.deleted) throw new api.BankError("asaas_http_400", 400, false); if (qrFailure && qrCalls++ === 0) throw new api.BankError("timeout", 0, true); return { payload: "pix-verified", expirationDate: new Date(Date.now() + (expiredQr ? -60000 : 86400000)).toISOString() }; }
    if (method === "DELETE" && path.startsWith("/payments/")) { remotePayment.status = "DELETED"; return { deleted: true }; }
    if (path.endsWith("/identificationField")) return { identificationField: "1".repeat(47) };
    if (path === "/transfers") { if (transferTimeout) throw new api.BankError("timeout", 0, true); return { id: "transfer_123", status: "PENDING", value: body.value, endToEndIdentifier: transferEndToEnd }; }
    throw Error(`Unexpected request: ${path}`);
  }
  const provider = moduleAt("../src/lib/bank/asaas.ts", { "@/lib/validation/cnpj": { normalizeCnpj }, "@/lib/supabase/admin": { createSupabaseAdminClient: () => client }, "./asaas-api": { ...api, asaasRequest: request,
    getPayment: async () => remotePayment, getTransfer: async () => ({ id: "transfer_123", status: "DONE", value: 285, endToEndIdentifier: transferEndToEnd }) } });
  return { provider, calls, writes, api, get operation() { return op; }, set expiredQr(v) { expiredQr = v; }, set paid(v) { remotePayment.status = v ? "RECEIVED" : "PENDING"; }, cancelPayment(status = "DELETED") { remotePayment.status = status; remotePayment.deleted = true; }, config: { environment: "sandbox", baseUrl: "https://api-sandbox.asaas.com/v3", apiKey: "test" } };
}
const input = { amountCents: 40791, description: "QA", externalReference: "installment:11111111-1111-4111-8111-111111111111", expiresInSeconds: 86400, payer: { name: "CUSTOMER QA", document: "00000000191" }, idempotencyKey: "test-payment-key" };
test("Pix is persisted and reused; no duplicate payment on retry", async () => {
  const s = setup(); const first = await s.provider.createPixCharge(s.config, input); const second = await s.provider.createPixCharge(s.config, input);
  assert.equal(first.id, "asaas:sandbox:pay_123"); assert.equal(second.id, first.id); assert.equal(s.calls.filter(c => c.path === "/payments").length, 1);
  assert.equal(s.calls.find(c => c.path === "/customers").body.notificationDisabled, true);
});
test("an uncertain creation is never posted again when reconciliation finds no payment", async () => {
  const s = setup({ timeout: true }); await assert.rejects(s.provider.createPixCharge(s.config, input)); await assert.rejects(s.provider.createPixCharge(s.config, input));
  assert.equal(s.calls.filter(c => c.path === "/payments").length, 1); assert.ok(s.writes.some(x => x.state === "uncertain"));
});
test("in-flight creator prevents a competing request from issuing another charge", async () => {
  const s = setup({ preExisting: true }); await assert.rejects(s.provider.createPixCharge(s.config, input)); assert.equal(s.calls.filter(c => c.method === "POST").length, 0);
});
test("QR retrieval failure preserves the remote payment for the next attempt", async () => {
  const s = setup({ qrFailure: true }); await assert.rejects(s.provider.createPixCharge(s.config, input)); const result = await s.provider.createPixCharge(s.config, input);
  assert.equal(result.copyPaste, "pix-verified"); assert.equal(s.calls.filter(c => c.path === "/payments").length, 1);
});
test("an expired grouped fee Pix waits for explicit cancellation and retains its charge", async () => {
  const s = setup({ companyPayer: { name: "MATRIZ QA", document: "11444777000161" } });
  const group = { ...input, payer: undefined, externalReference: "fee_batch:11111111-1111-4111-8111-111111111111" };
  const issued = await s.provider.createPixCharge(s.config, group);
  assert.equal(issued.copyPaste, "pix-verified");
  assert.equal(s.calls.find(c => c.path === "/customers").body.name, "MATRIZ QA");
  s.expiredQr = true;
  await assert.rejects(s.provider.createPixCharge(s.config, group), /asaas_pix_expired/);
  assert.equal(s.calls.filter(c => c.path === "/payments").length, 1);
  assert.equal(s.calls.some(c => c.method === "DELETE"), false);
  assert.equal(s.operation.state, "created");
});
test("boleto returns provider PDF and digit line without changing the contracted amount", async () => {
  const s = setup(); const result = await s.provider.createBoletoCharge(s.config, { ...input, dueDate: "2026-12-09", fineBps: 200, interestBps: 100 });
  const posted = s.calls.find(c => c.path === "/payments").body; assert.equal(posted.billingType, "BOLETO"); assert.equal(posted.value, 407.91); assert.equal(posted.dueDate, "2026-12-09"); assert.equal(posted.fine.value, 2); assert.equal(result.digitableLine.length, 47);
});
test("business boleto preserves the complete CNPJ and reuses only the matching Asaas customer", async () => {
  const buyer = { ...input, payer: { name: "EMPRESA QA", document: "12.ABC.345/01de-35" } };
  const created = setup({ listedDocument: "12.ABC.345/01DF-35" });
  await created.provider.createBoletoCharge(created.config, buyer);
  assert.equal(created.calls.find(call => call.path === "/customers").body.cpfCnpj, "12ABC34501DE35");
  assert.equal(created.calls.find(call => call.path === "/payments").body.customer, "cus_123");

  const existing = setup({ listedDocument: "12.ABC.345/01DE-35" });
  await existing.provider.createBoletoCharge(existing.config, buyer);
  assert.equal(existing.calls.some(call => call.path === "/customers"), false);
  assert.equal(existing.calls.find(call => call.path === "/payments").body.customer, "cus_existing");
});
test("a company sale uses the contract debtor instead of the representative for boleto and buyer entry", async () => {
  for (const reference of [input.externalReference, "entry:11111111-1111-4111-8111-111111111111"]) {
    const s = setup({ companyPayer: { name: "COMPRADORA QA", document: "12ABC34501DE35" } });
    await s.provider.createBoletoCharge(s.config, { ...input, externalReference: reference });
    assert.deepEqual(s.calls.find(call => call.path === "/customers").body.cpfCnpj, "12ABC34501DE35");
    assert.equal(s.calls.find(call => call.path === "/customers").body.name, "COMPRADORA QA");
  }
});
test("the charge guard fails closed while seller-paid entry keeps the seller document", async () => {
  const reference = "entry:11111111-1111-4111-8111-111111111111";
  const blocked = setup({ blockCharge: true });
  await assert.rejects(blocked.provider.createPixCharge(blocked.config, { ...input, externalReference: reference }), /payment_target_unavailable/);
  assert.deepEqual(blocked.calls, []);

  const seller = setup({ companyPayer: { name: "COMPRADORA QA", document: "12ABC34501DE35" } });
  await seller.provider.createPixCharge(seller.config, {
    ...input, externalReference: reference, storePaysEntry: true, payer: { name: "LOJA QA", document: "11444777000161" },
  });
  assert.equal(seller.calls.find(call => call.path === "/customers").body.cpfCnpj, "11444777000161");
});
test("old bank nicknames are rejected without any financial request", () => {
  const s = setup(); assert.throws(() => s.provider.createTransfer(s.config, { amountCents: 28500, storeId: "store", to: "@old-bank", description: "QA", idempotencyKey: "payout-key" })); assert.deepEqual(s.calls, []);
});
test("Pix payout keeps the full store amount and reused transfer is confirmed via API", async () => {
  const code = `E${"5".repeat(31)}`;
  const s = setup({ transferEndToEnd: code }); const data = { amountCents: 28500, storeId: "store", pixKey: "00000000191", pixKeyType: "CPF", description: "QA", idempotencyKey: "payout-key" };
  assert.equal((await s.provider.createPixPayout(s.config, data)).status, "processing");
  assert.equal(s.operation.pix_end_to_end_id, undefined);
  assert.equal((await s.provider.createPixPayout(s.config, data)).status, "completed");
  assert.equal(s.operation.pix_end_to_end_id, code);
  const posts = s.calls.filter(c => c.path === "/transfers"); assert.equal(posts.length, 1); assert.equal(posts[0].body.value, 285); assert.equal(posts[0].body.pixAddressKeyType, "CPF");
});
test("an ambiguous payout stays in reconciliation instead of paying again", async () => {
  const s = setup({ transferTimeout: true }); const data = { amountCents: 28500, storeId: "store", pixKey: "00000000191", pixKeyType: "CPF", description: "QA", idempotencyKey: "payout-key" };
  await assert.rejects(s.provider.createPixPayout(s.config, data)); await assert.rejects(s.provider.createPixPayout(s.config, data)); assert.equal(s.calls.filter(c => c.path === "/transfers").length, 1);
});
test("provider-confirmed cancellation permits a new charge instead of freezing the target", async () => {
  const s = setup(); const first = await s.provider.createPixCharge(s.config, input); s.cancelPayment();
  const second = await s.provider.createPixCharge(s.config, { ...input, amountCents: 50000 });
  assert.notEqual(first.id, second.id); assert.equal(s.calls.filter(c => c.path === "/payments").length, 2); assert.ok(s.writes.some(w => w.state === "closed"));
});
test("an Asaas Pix marked deleted with status PENDING is replaced without fetching its QR", async () => {
  const s = setup();
  const entry = { ...input, externalReference: "entry:11111111-1111-4111-8111-111111111111" };
  const first = await s.provider.createPixCharge(s.config, entry);
  s.cancelPayment("PENDING");
  const second = await s.provider.createPixCharge(s.config, {
    ...entry,
    previousChargeId: first.id,
    idempotencyKey: "store-entry-pix",
    storePaysEntry: true,
    payer: { name: "LOJA QA", document: "11444777000161" },
  });
  assert.notEqual(second.id, first.id);
  assert.equal(s.calls.filter(call => call.path === "/payments/pay_123/pixQrCode").length, 1);
  assert.equal(s.calls.filter(call => call.path === "/payments").length, 2);
  assert.ok(s.writes.some(row => row.state === "closed"));
});

test("a transfer response lost after execution is recovered by verified reference and destination", async () => {
  const s = setup({ transferTimeout: true }); const data = { amountCents: 28500, storeId: "store", pixKey: "00000000191", pixKeyType: "CPF", description: "QA", idempotencyKey: "payout-key" };
  await assert.rejects(s.provider.createPixPayout(s.config, data));
  const externalReference = s.calls.find(c => c.path === "/transfers").body.externalReference;
  const recovered = await s.provider.recoverTransfer(s.config, { id: "transfer_recovered", status: "DONE", value: 285, externalReference, bankAccount: { pixAddressKey: "00000000191" } });
  assert.equal(recovered.remote_id, "transfer_recovered"); assert.equal(s.operation.state, "created"); assert.equal(s.calls.filter(c => c.path === "/transfers").length, 1);
});
test("recovery refuses a matching reference with a different destination", async () => {
  const s = setup({ transferTimeout: true }); const data = { amountCents: 28500, storeId: "store", pixKey: "00000000191", pixKeyType: "CPF", description: "QA", idempotencyKey: "payout-key" };
  await assert.rejects(s.provider.createPixPayout(s.config, data));
  await assert.rejects(s.provider.recoverTransfer(s.config, { id: "wrong_destination", status: "DONE", value: 285, externalReference: s.operation.external_reference, bankAccount: { pixAddressKey: "99999999999" } }));
  assert.equal(s.operation.remote_id, null);
});

test("a sandbox charge can never be reused or replaced using production credentials", async () => {
  const s = setup(); await assert.rejects(s.provider.createPixCharge({ ...s.config, environment: "production" }, { ...input, previousChargeId: "asaas:sandbox:pay_old" })); assert.deepEqual(s.calls, []);
});
test("an expired Pix QR code of a still-pending payment is cancelled and replaced by a new charge", async () => {
  const s = setup(); const first = await s.provider.createPixCharge(s.config, input);
  s.expiredQr = true; await assert.rejects(s.provider.createPixCharge(s.config, { ...input, idempotencyKey: "new-key" }));
  assert.equal(s.calls.filter(c => c.method === "DELETE").length, 1); assert.ok(s.writes.some(x => x.state === "closed"));
  s.expiredQr = false; const second = await s.provider.createPixCharge(s.config, { ...input, idempotencyKey: "new-key" });
  assert.notEqual(second.id, first.id); assert.equal(s.calls.filter(c => c.path === "/payments").length, 2);
});
test("an expired Pix QR code of a payment that is already paid is never cancelled or replaced", async () => {
  const s = setup(); await s.provider.createPixCharge(s.config, input);
  s.expiredQr = true; s.paid = true; await assert.rejects(s.provider.createPixCharge(s.config, input));
  assert.equal(s.calls.filter(c => c.method === "DELETE").length, 0); assert.equal(s.calls.filter(c => c.path === "/payments").length, 1);
});
