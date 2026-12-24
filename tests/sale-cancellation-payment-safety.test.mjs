import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

const saleId = "00000000-0000-4000-8000-000000000001";
const installmentId = "00000000-0000-4000-8000-000000000002";
const agreementId = "00000000-0000-4000-8000-000000000003";
const agreementInstallmentId = "00000000-0000-4000-8000-000000000004";
const config = { environment: "production" };

function harness({ operations = [], authorizations = [], cancelResult = true, authorizationError = null, updateError = null, reserveError = null, config: bankConfig = config } = {}) {
  const calls = [];
  const tables = {
    sales: [{ id: saleId, status: "active", store_id: "store-1" }],
    installments: [{ id: installmentId, sale_id: saleId }],
    agreements: [{ id: agreementId, sale_id: saleId, status: "active" }],
    agreement_installments: [{ id: agreementInstallmentId, agreement_id: agreementId, status: "open" }],
    asaas_operations: operations.map((row) => ({ result: {}, ...row })),
    pix_automatic_authorizations: authorizations.map((row) => ({ sale_id: saleId, environment: "production", status: "active", ...row })),
  };
  const matches = (row, filters) => filters.every(({ method, column, value }) => method === "eq"
    ? row[column] === value
    : method === "in" ? value.includes(row[column]) : true);
  const admin = {
    async rpc(name, args) {
      calls.push({ type: "rpc", name, args });
      return { data: null, error: name === "reserve_sale_cancellation" ? reserveError : null };
    },
    from(table) {
      let filters = [];
      let update = null;
      const query = {
        select() { return query; },
        eq(column, value) { filters.push({ method: "eq", column, value }); return query; },
        in(column, value) { filters.push({ method: "in", column, value }); return query; },
        update(values) { update = values; return query; },
        async maybeSingle() {
          const row = (tables[table] ?? []).find((item) => matches(item, filters)) ?? null;
          if (update && row) Object.assign(row, update);
          calls.push({ table, filters, update, result: row });
          return { data: update && updateError ? null : row, error: update ? updateError : null };
        },
        then(resolve, reject) {
          const rows = (tables[table] ?? []).filter((item) => matches(item, filters));
          calls.push({ table, filters, result: rows });
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return query;
    },
  };
  const asaas = {
    async cancelOpenCharge(receivedConfig, id) {
      calls.push({ type: "cancel", config: receivedConfig, id });
      return cancelResult;
    },
    internalChargeId(id, environment) { return `asaas:${environment}:${id}`; },
  };
  const asaasApi = {
    async asaasRequest(receivedConfig, path, method) {
      calls.push({ type: "authorization_cancel", config: receivedConfig, path, method });
      if (authorizationError) throw authorizationError;
      return {};
    },
  };
  const module = loadTs("src/lib/bank/sale-cancellation.ts", {
    "server-only": {},
    "@/lib/bank/asaas": asaas,
    "@/lib/bank/asaas-api": asaasApi,
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  return { cancel: (id = saleId) => module.cancelTrackedSaleCharges(admin, bankConfig, id), calls, tables };
}

const operation = (overrides = {}) => ({
  id: "op-1", environment: "production", kind: "charge", target_reference: `installment:${installmentId}`,
  remote_id: "pay_qa123", state: "created", ...overrides,
});

test("sale cancellation confirms every active Asaas charge, including agreement installments", async () => {
  const h = harness({ operations: [operation(), operation({ id: "op-2", target_reference: `agreement_installment:${agreementInstallmentId}`, remote_id: "pay_qa456" })] });
  await h.cancel();
  assert.deepEqual(h.calls.filter((call) => call.type === "cancel").map((call) => call.id), [
    "asaas:production:pay_qa456", "asaas:production:pay_qa123",
  ]);
  assert.deepEqual(h.calls.filter((call) => call.update).map((call) => call.update.state), ["closed", "closed"]);
});

test("no tracked charges means cancellation does not require Asaas configuration", async () => {
  await harness({ config: null }).cancel();
});

test("missing configuration with open charges blocks sale cancellation", async () => {
  const h = harness({ config: null, operations: [operation()] });
  await assert.rejects(h.cancel(), /asaas_not_configured/);
  assert.equal(h.calls.some((call) => call.type === "cancel"), false);
});

test("an in-flight charge without a remote ID blocks cancellation for reconciliation", async () => {
  const h = harness({ operations: [operation({ remote_id: null, state: "creating" })] });
  await assert.rejects(h.cancel(), /charge_reconciliation_required/);
  assert.equal(h.calls.some((call) => call.type === "cancel"), false);
});

test("a charge in another Asaas environment blocks cancellation", async () => {
  const h = harness({ operations: [operation({ environment: "sandbox" })] });
  await assert.rejects(h.cancel(), /asaas_environment_mismatch/);
  assert.equal(h.calls.some((call) => call.type === "cancel"), false);
});

test("a paid or otherwise non-cancellable provider charge leaves the operation active", async () => {
  const h = harness({ cancelResult: false, operations: [operation()] });
  await assert.rejects(h.cancel(), /charge_not_confirmed_cancelled/);
  assert.equal(h.tables.asaas_operations[0].state, "created");
});

test("sale cancellation also cancels Pix Automático authorizations at Asaas", async () => {
  const authorizationId = "00000000-0000-4000-8000-000000000005";
  const h = harness({ authorizations: [{ id: authorizationId, remote_id: "auth_qa123" }] });
  await h.cancel();
  assert.deepEqual(h.calls.find((call) => call.type === "authorization_cancel"), {
    type: "authorization_cancel", config, path: "/pix/automatic/authorizations/auth_qa123", method: "DELETE",
  }, JSON.stringify(h.calls));
  assert.equal(h.tables.pix_automatic_authorizations[0].status, "cancelled");
});

test("authorization cancellation failure leaves the sale cancellation incomplete", async () => {
  const h = harness({ authorizationError: new Error("provider timeout"), authorizations: [{ id: "auth-row", remote_id: "auth_qa123" }] });
  await assert.rejects(h.cancel(), /provider timeout/);
  assert.equal(h.tables.pix_automatic_authorizations[0].status, "active");
  assert.ok(h.calls.some((call) => call.name === "release_sale_cancellation"));
});

test("a database failure while closing an operation blocks local sale cancellation", async () => {
  const h = harness({ updateError: { code: "db_error" }, operations: [operation()] });
  await assert.rejects(h.cancel(), /charge_state_update_failed/);
});

test("cancellation reservation failure prevents provider calls", async () => {
  const h = harness({ reserveError: { code: "55P03" }, operations: [operation()] });
  await assert.rejects(h.cancel(), /sale_cancellation_reservation_failed/);
  assert.equal(h.calls.some((call) => call.type === "cancel"), false);
});

test("both operator cancellation entry points cancel provider charges before calling the cancellation RPC", () => {
  const direct = readSource(new URL("../src/app/actions/cancellations.ts", import.meta.url));
  const approval = readSource(new URL("../src/app/actions/store-tools.ts", import.meta.url));
  const directStart = direct.indexOf("export async function cancelSale(");
  const directEnd = direct.indexOf("export async function cancelInstallment(", directStart);
  const directBody = direct.slice(directStart, directEnd);
  assert.ok(directBody.indexOf("cancelSaleCharges(") < directBody.indexOf('rpc("cancel_sale"'));
  const approvalStart = approval.indexOf("export async function decideSaleCancellation(");
  const approvalEnd = approval.indexOf("// ---- 12.", approvalStart);
  const approvalBody = approval.slice(approvalStart, approvalEnd);
  assert.ok(approvalBody.indexOf("cancelSaleCharges(") < approvalBody.indexOf('rpc("decide_sale_cancellation"'));
});

test("database migration serializes new Asaas charges with cancellation and blocks unresolved operations", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611220241_sale_cancellation_asaas_guard.sql", import.meta.url), "utf8").toLowerCase();
  assert.match(sql, /before insert or update of kind, state, target_reference on public\.asaas_operations/);
  assert.match(sql, /for update of s/);
  assert.match(sql, /v_status is distinct from 'active'/);
  assert.match(sql, /before update of status on public\.sales/);
  assert.match(sql, /sale_has_active_asaas_charge/);
  assert.match(sql, /'creating', 'created', 'uncertain'/);
  assert.match(sql, /agreement_installment/);
  assert.match(sql, /reserve_sale_cancellation/);
  assert.match(sql, /release_sale_cancellation/);
  assert.match(sql, /cancellation_pending_at/);
  assert.match(sql, /block_payout_during_sale_cancellation/);
  const guardStart = sql.indexOf("create function private.block_sale_cancellation_with_active_asaas_charges()");
  const guardEnd = sql.indexOf("create function private.block_payout_during_sale_cancellation()", guardStart);
  const cancelGuard = sql.slice(guardStart, guardEnd);
  assert.match(cancelGuard, /from public\.pix_automatic_authorizations a[\s\S]*a\.status in \('created', 'active'\)/);
  assert.match(cancelGuard, /sale_has_active_pix_automatic_authorization/);
  assert.match(sql, /create trigger guard_active_sale_pix_automatic_authorization/);
  assert.match(sql, /sale_payment_creations c where c\.sale_id = p_sale_id and c\.expires_at > v_now/);
});
