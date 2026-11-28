import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const uuid = n => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function setup({ authorizationCount = 1, authorizationReadError = false, authorizationStatus = "active", failureTable = null, installment = {},
  dueOn = "2026-11-26", holidays = [], calendarError = false, issueError = false } = {}) {
  const authorizations = Array.from({ length: authorizationCount }, (_, index) => ({
    id: uuid(index + 1), sale_id: `sale-${index + 1}`, remote_id: `auth-${index + 1}`, customer_id: "asaas-customer", status: authorizationStatus,
  }));
  const charges = [], providerCalls = [];
  const admin = {
    async rpc(name) {
      assert.equal(name, "collection_policy_calendar");
      return calendarError ? { data: null, error: { code: "XX000" } } : { data: { holidays }, error: null };
    },
    from(table) {
      const filters = {};
      let cursor = null, limit = null, single = false;
      const query = {
        select() { return query; },
        update() { return query; },
        eq(key, value) { filters[key] = value; return query; },
        gt(key, value) { if (key === "id") cursor = value; return query; },
        in(key, value) { filters[key] = value; return query; },
        not() { return query; },
        order() { return query; },
        limit(value) { limit = value; return query; },
        maybeSingle() { single = true; return query; },
        then(resolve, reject) {
          let result = { data: [], error: null };
          if (table === "pix_automatic_authorizations") {
            if (authorizationReadError) result = { data: null, error: { code: "XX000" } };
            else {
              let rows = authorizations.filter(row => (!cursor || row.id > cursor)
                && (filters.environment === undefined || filters.environment === "sandbox")
                && (filters.status === undefined || (Array.isArray(filters.status) ? filters.status.includes(row.status) : filters.status === row.status))
                && (filters.sale_id === undefined || filters.sale_id === row.sale_id));
              if (limit !== null) rows = rows.slice(0, limit);
              result = { data: rows, error: null };
            }
          } else if (table === "installments") {
            result = { data: filters.sale_id === `sale-${authorizationCount}` ? [{
              id: "installment-1", installment_number: 1, amount_cents: 12345, due_on: dueOn, status: "open", provider_charge_id: null, ...installment,
            }] : [], error: null };
          } else if (table === "sales") result = { data: { store_id: "store-1", application_id: "app-1" }, error: null };
          else if (table === "applications") result = { data: { protocol: "CM-1", customer_id: "customer-1" }, error: null };
          else if (table === "customers") result = { data: { full_name: "Cliente teste", cpf: "12345678901" }, error: null };
          else if (table === "asaas_operations") result = { data: null, error: null };
          if (failureTable === table) result = { data: null, error: { code: "XX000" } };
          if (single && Array.isArray(result.data)) result = { ...result, data: result.data[0] ?? null };
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const module = loadTs("src/lib/bank/pix-automatic.ts", {
    "server-only": {},
    "@/lib/bank/asaas": {
      getBankConfig: () => ({ environment: "sandbox" }),
      createPixCharge: async (_config, args) => { charges.push(args); if (issueError) throw new Error("test provider failure"); return { id: "charge-1" }; },
      centsToAmount: cents => (cents / 100).toFixed(2),
    },
    "@/lib/bank/asaas-api": { asaasRequest: async (...args) => { providerCalls.push(args); return {}; } },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  return { module, charges, providerCalls };
}

test("Pix Automático paginates active authorizations past the first 500", async () => {
  const s = setup({ authorizationCount: 501 });
  const result = await s.module.issueAutomaticInstallments("2026-11-20");
  assert.deepEqual(result, { created: 1, failed: 0, eligible: 1 });
  assert.equal(s.charges.length, 1);
  assert.equal(s.charges[0].externalReference, "installment:installment-1");
});

test("Pix Automático observes a Friday holiday when deciding whether to issue", async () => {
  const withoutHoliday = setup({ dueOn: "2026-11-24" });
  assert.deepEqual(await withoutHoliday.module.issueAutomaticInstallments("2026-11-19"), { created: 1, failed: 0, eligible: 1 });
  const withHoliday = setup({ dueOn: "2026-11-24", holidays: ["2026-11-20"] });
  assert.deepEqual(await withHoliday.module.issueAutomaticInstallments("2026-11-19"), { created: 0, failed: 0, eligible: 0 });
  assert.equal(withHoliday.charges.length, 0);
});

test("Pix Automático reports an unavailable calendar and issues no instruction", async () => {
  const unavailable = setup({ calendarError: true });
  assert.deepEqual(await unavailable.module.issueAutomaticInstallments("2026-11-20"), { created: 0, failed: 1, eligible: null });
  assert.equal(unavailable.charges.length, 0);
});

test("a failed Pix authorization query is reported as a failed job", async () => {
  const s = setup({ authorizationReadError: true });
  assert.deepEqual(await s.module.issueAutomaticInstallments("2026-11-20"), { created: 0, failed: 1, eligible: null });
  assert.equal(s.charges.length, 0);
});

test("a failed installment query does not disappear as an empty due list", async () => {
  const s = setup({ failureTable: "installments" });
  assert.deepEqual(await s.module.issueAutomaticInstallments("2026-11-20"), { created: 0, failed: 1, eligible: null });
  assert.equal(s.charges.length, 0);
});

test("a failed existing-charge lookup never starts a duplicate provider charge", async () => {
  const s = setup({ failureTable: "asaas_operations" });
  assert.deepEqual(await s.module.issueAutomaticInstallments("2026-11-20"), { created: 0, failed: 1, eligible: null });
  assert.equal(s.charges.length, 0);
});

test("a failed Pix provider attempt still counts as an eligible installment", async () => {
  const s = setup({ issueError: true });
  assert.deepEqual(await s.module.issueAutomaticInstallments("2026-11-20"), { created: 0, failed: 1, eligible: 1 });
  assert.equal(s.charges.length, 1);
});

test("Pix Automático skips an already charged or renegotiated installment", async () => {
  for (const installment of [{ provider_charge_id: "asaas:sandbox:pay_old" }, { boleto_url: "https://example.invalid/boleto" }, { agreement_id: "prior-agreement" }]) {
    const s = setup({ installment });
    assert.deepEqual(await s.module.issueAutomaticInstallments("2026-11-20"), { created: 0, failed: 0, eligible: 0 });
    assert.equal(s.charges.length, 0);
  }
});

test("an authorization lookup error blocks switching to a second entry payment method", async () => {
  const s = setup({ authorizationReadError: true });
  assert.equal(await s.module.cancelOpenAuthorization("sale-1"), false);
  assert.equal(s.providerCalls.length, 0);
});

test("an already active Pix authorization blocks creating another entry charge", async () => {
  const s = setup({ authorizationStatus: "active" });
  assert.equal(await s.module.cancelOpenAuthorization("sale-1"), false);
  assert.equal(s.providerCalls.length, 0);
});

test("a failed cancelled-sale authorization query is reported to the cron", async () => {
  const s = setup({ authorizationReadError: true });
  assert.deepEqual(await s.module.cancelAuthorizationsOfCancelledSales(), { cancelled: 0, failed: 1 });
  assert.equal(s.providerCalls.length, 0);
});

function startSetup({ saleReadError = false, authorizationReadError = false, updateError = false, live = null, saleOverrides = {}, cancelEntryChargeResult = true,
  reservationOverride = null, authorizationError = null, companyPayer = null, payerBlocked = false, parcelAmounts = [10000],
  operationClaim = { id: "operation-1", creator: "creator-1", owner: true, external_reference: "CM01234567890123456789012345678901", created_at: new Date().toISOString() } } = {}) {
  const providerCalls = [];
  const customerCalls = [];
  const cancelCalls = [];
  const rpcCalls = [];
  const operationUpdates = [];
  const sale = { id: "sale-1", store_id: "store-1", application_id: "app-1", entry_cents: 5000, entry_status: "pending", entry_charge_id: null, entry_charge_expires_at: null, payment_frequency: "monthly", installment_cents: 10000, ...saleOverrides };
  const client = { from: table => query(table, false) };
  const admin = {
    rpc: async (name, args) => {
      rpcCalls.push({ name, args });
      if (name === "reserve_entry_payment") {
        if (authorizationReadError) return { data: null, error: { code: "XX000" } };
        return { data: reservationOverride ?? { reservation_id: "claim-1", authorization_id: live?.id ?? null, authorization_status: live?.status ?? null }, error: null };
      }
      if (name === "claim_asaas_operation") return { data: operationClaim, error: null };
      return { data: null, error: null };
    },
    from: table => query(table, true),
  };
  function query(table, privileged) {
    let mode = "select";
    const builder = {
      select() { return builder; },
      update(payload) { mode = "update"; builder.payload = payload; return builder; },
      eq() { return builder; },
      in() { return builder; },
      order() { return builder; },
      maybeSingle() { return Promise.resolve(result(true)); },
      then(resolve, reject) { return Promise.resolve(result(false)).then(resolve, reject); },
    };
    function result(single) {
      if (table === "asaas_operations" && mode === "update") { operationUpdates.push({ ...builder.payload }); return { data: null, error: null }; }
      if (table === "sales") return { data: saleReadError ? null : sale, error: saleReadError ? { code: "XX000" } : null };
      if (table === "pix_automatic_authorizations") {
        if (mode === "update") return { data: null, error: updateError ? { code: "XX000" } : null };
        return { data: authorizationReadError ? null : live, error: authorizationReadError ? { code: "XX000" } : null };
      }
      if (table === "applications") return { data: { customer_id: "customer-1", protocol: "CM-1" }, error: null };
      if (table === "installments") return { data: parcelAmounts.map(amount_cents => ({ due_on: "2026-11-26", amount_cents })), error: null };
      if (table === "customers") return { data: { full_name: "Cliente teste", cpf: "12345678901" }, error: null };
      return { data: null, error: null };
    }
    return builder;
  }
  const module = loadTs("src/lib/bank/pix-automatic.ts", {
    "server-only": {},
    "@/lib/bank/asaas": {
      getBankConfig: () => ({ environment: "sandbox" }),
      resolveChargePayer: async (_admin, reference, fallback) => {
        assert.equal(reference, "pix-auto-entry:sale-1");
        if (payerBlocked) throw new Error("payment_target_unavailable");
        return { store: "store-1", payer: companyPayer ?? fallback };
      },
      asaasCustomerFor: async (_config, storeId, payer) => { customerCalls.push({ storeId, payer }); return "asaas-customer"; },
      cancelOpenCharge: async (...args) => { cancelCalls.push(args); return cancelEntryChargeResult; },
      centsToAmount: cents => (cents / 100).toFixed(2),
      createPixCharge: async () => ({}),
    },
    "@/lib/bank/asaas-api": { BankError: class BankError extends Error { constructor(code, status, ambiguous) { super(code); this.code = code; this.status = status; this.ambiguous = ambiguous; } },
      asaasRequest: async (...args) => { providerCalls.push(args); if (args[1] === "/pix/automatic/authorizations" && args[2] === "POST" && authorizationError) throw authorizationError;
        return { id: "remote-auth-1", payload: "qr-payload", immediateQrCode: { conciliationIdentifier: "conciliation-1", expirationDate: "2026-11-26 12:00:00" } }; } },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  return { module, client, providerCalls, customerCalls, cancelCalls, rpcCalls, operationUpdates };
}

test("entry authorization stops when the sale read fails", async () => {
  const s = startSetup({ saleReadError: true });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "failed");
  assert.equal(s.providerCalls.length, 0);
});

test("uneven contractual installments never start a fixed Pix authorization or cancel the existing entry charge", async () => {
  const s = startSetup({ saleOverrides: { entry_charge_id: "asaas:sandbox:current-entry" }, parcelAmounts: [10000, 9999] });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "unsupported_amounts");
  assert.deepEqual(s.providerCalls, []);
  assert.deepEqual(s.cancelCalls, []);
  assert.deepEqual(s.rpcCalls, []);
});

test("entry authorization stops when checking existing authorization fails", async () => {
  const s = startSetup({ authorizationReadError: true });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "failed");
  assert.equal(s.providerCalls.length, 0);
});

test("entry authorization stops when expiring the previous row fails", async () => {
  const s = startSetup({ updateError: true, live: { id: "old", status: "created", expires_at: "2000-01-01T00:00:00Z" } });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "failed");
  assert.equal(s.providerCalls.length, 0);
});

test("an expired entry charge is still confirmed cancelled before Pix Automatic replaces it", async () => {
  const s = startSetup({
    saleOverrides: { entry_charge_id: "asaas:sandbox:pay_old", entry_charge_expires_at: "2000-01-01T00:00:00Z" },
    cancelEntryChargeResult: false,
  });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "failed");
  assert.equal(s.cancelCalls.length, 1);
  assert.equal(s.cancelCalls[0][1], "asaas:sandbox:pay_old");
  assert.equal(s.providerCalls.length, 0);
});

test("an ambiguous Asaas timeout is persisted and does not permit a duplicate request", async () => {
  const timeout = Object.assign(new Error("asaas_network_error"), { ambiguous: true });
  const s = startSetup({ authorizationError: timeout });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "uncertain");
  assert.equal(s.providerCalls.filter((call) => call[1] === "/pix/automatic/authorizations" && call[2] === "POST").length, 1);
  assert(s.rpcCalls.some((call) => call.name === "claim_asaas_operation"));
  assert(s.operationUpdates.some((update) => update.state === "uncertain"));
});

test("an authorization already awaiting reconciliation does not send another Asaas request", async () => {
  const s = startSetup({ reservationOverride: { authorization_pending: true } });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "uncertain");
  assert.equal(s.providerCalls.length, 0);
});

test("a database claim owned by an earlier request never starts another Asaas POST", async () => {
  const s = startSetup({ operationClaim: { id: "operation-1", creator: "creator-1", owner: false, external_reference: "CM01234567890123456789012345678901" } });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "uncertain");
  assert.equal(s.providerCalls.length, 0);
});

test("the Asaas authorization request stays within its documented contract and description limits", async () => {
  const s = startSetup();
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "created");
  const request = s.providerCalls.find((call) => call[1] === "/pix/automatic/authorizations" && call[2] === "POST")?.[3];
  assert.equal(request.contractId.length, 34);
  assert.ok(request.description.length <= 35);
});

test("Pix Automático uses the signed company payer and invalid evidence cannot contact Asaas", async () => {
  const payer = { name: "COMPRADORA QA", document: "12ABC34501DE35" };
  const s = startSetup({ companyPayer: payer });
  assert.equal(await s.module.startEntryAuthorization(s.client, "sale-1"), "created");
  assert.deepEqual(s.customerCalls, [{ storeId: "store-1", payer }]);
  const blocked = startSetup({ payerBlocked: true, saleOverrides: { entry_charge_id: "asaas:sandbox:pay_old" } });
  assert.equal(await blocked.module.startEntryAuthorization(blocked.client, "sale-1"), "failed");
  assert.deepEqual(blocked.customerCalls, []);
  assert.deepEqual(blocked.providerCalls, []);
  assert.deepEqual(blocked.cancelCalls, []);
});

