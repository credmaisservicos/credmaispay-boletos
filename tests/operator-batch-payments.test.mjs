import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";
import { manualWriteoff } from "./e2e/_manual-writeoff.mjs";

const require = createRequire(import.meta.url);
const id = "00000000-0000-4000-8000-000000000001";

function setup({ role = "finance", rpcError = null, reservation = "claim-1" } = {}) {
  const calls = [], prepared = [], released = [], paths = [];
  const context = { membership: { active: true, role: "operator", operator_role: role }, client: { rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: null, error: name === "mark_installment_paid" ? rpcError : null };
  } } };
  const actions = loadTs("src/app/actions/operator-tools.ts", {
    "next/cache": { revalidatePath: path => paths.push(path) },
    "next/navigation": { redirect: path => { throw Object.assign(new Error(path), { path }); } },
    zod: require("zod"),
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {} },
    "@/lib/operator/permissions": { operatorCan: (value, permission) => value === "admin" || value === permission },
    "@/lib/bank/manual-writeoff": {
      prepareManualWriteoff: async (...args) => { prepared.push(args); return reservation; },
      releaseManualWriteoff: async value => { released.push(value); },
    },
    "@/lib/email/layout": {},
    "@/lib/operator/task-date": {},
    "@/lib/operator/task-links": {},
    "@/lib/operator/task-repeat": {},
    "@/lib/preview/client": {},
    "@/lib/security/document-ref.mjs": {},
  });
  return { actions, calls, prepared, released, paths, client: context.client };
}

test("batch payment imports reserve and consume manual write-off claims", async () => {
  const s = setup();
  const result = await s.actions.importPayments([{ line: 4, installment_id: id, paid_on: "2026-11-20", received: "120,00" }]);
  assert.deepEqual(s.prepared, [["installment", id, "2026-11-20", 12000, s.client, "Baixa em lote"]]);
  assert.equal(s.calls[0].name, "mark_installment_paid");
  assert.equal(s.calls[0].args.p_reservation_id, "claim-1");
  assert.equal(s.calls[0].args.p_received_cents, 12000);
  assert.deepEqual(s.released, []);
  assert.equal(result[0].ok, true);
});

test("batch payment imports report a pending approval without posting the receipt", async () => {
  const s = setup({ reservation: { status: "awaiting_second" } });
  const [result] = await s.actions.importPayments([{ line: 8, installment_id: id, paid_on: "2026-11-20" }]);
  assert.equal(result.ok, false);
  assert.match(result.message, /segundo aval/);
  assert.deepEqual(s.calls, []);
});

test("a failed batch RPC releases its write-off claim", async () => {
  const s = setup({ rpcError: { code: "22023" } });
  const result = await s.actions.importPayments([{ line: 4, installment_id: id, paid_on: "2026-11-20" }]);
  assert.deepEqual(s.released, ["claim-1"]);
  assert.equal(result[0].ok, false);
});

test("batch boleto and payment imports require finance permission", async () => {
  const s = setup({ role: "analyst" });
  await assert.rejects(s.actions.importPayments([{ line: 1, installment_id: id, paid_on: "2026-11-20" }]), error => error.path === "/acesso-negado");
  await assert.rejects(s.actions.importBoletos([{ line: 1, installment_id: id, boleto_url: "https://example.test/boleto" }]), error => error.path === "/acesso-negado");
  assert.deepEqual(s.calls, []);
  assert.deepEqual(s.prepared, []);
});

test("QA manual write-off only drives the database path when no provider charge needs cancellation", async () => {
  const serviceCalls = [], rpcCalls = [];
  const service = async (_method, path, body) => {
    serviceCalls.push({ path, body });
    if (path.endsWith("reserve_manual_writeoff_for_confirmation")) return { ok: true, data: { reservation_id: "claim-2", charge_ids: [], authorizations: [] } };
    return { ok: true, data: null };
  };
  const rpc = async (_session, name, args) => { rpcCalls.push({ name, args }); return { ok: true }; };
  const result = await manualWriteoff(service, rpc, {}, "installment", id, { p_installment_id: id, p_paid_on: "2026-11-20" });
  assert.equal(result.ok, true);
  assert.deepEqual(serviceCalls[0].body, { p_kind: "installment", p_id: id, p_paid_on: "2026-11-20", p_received_cents: null });
  assert.ok(serviceCalls.some(call => call.path.endsWith("invalidate_manual_payment_pix")));
  assert.deepEqual(rpcCalls.map(call => call.name), ["authorize_manual_payment_writeoff", "mark_installment_paid"]);
  assert.equal(rpcCalls[0].args.p_reservation_id, "claim-2");
});

test("QA manual write-off refuses an active provider charge without recording payment", async () => {
  const serviceCalls = [], rpcCalls = [];
  const service = async (_method, path, body) => {
    serviceCalls.push({ path, body });
    return { ok: true, data: path.endsWith("reserve_manual_writeoff_for_confirmation")
      ? { reservation_id: "claim-3", charge_ids: ["asaas:sandbox:charge"], authorizations: [] } : null };
  };
  const rpc = async (...args) => { rpcCalls.push(args); return { ok: true }; };
  const result = await manualWriteoff(service, rpc, {}, "installment", id, { p_installment_id: id, p_paid_on: "2026-11-20" });
  assert.equal(result.ok, false);
  assert.equal(result.data.code, "external_cancellation_required");
  assert.equal(rpcCalls.length, 0);
  assert.ok(serviceCalls.some(call => call.path.endsWith("release_sale_payment_creation")));
});
