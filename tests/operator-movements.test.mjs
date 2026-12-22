import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import { operatorMonthRange } from "../src/lib/operator-modules.ts";
import { queryText } from "../src/lib/ui/search-params.mjs";

function fixture({ preview = false, denied = false, results = {} } = {}) {
  const calls = [];
  const database = (scope) => ({
    from(table) {
      calls.push([scope, "from", table]);
      const result = results[table] ?? { data: [], count: 0, error: null };
      const query = new Proxy({}, { get: (_, method) => method === "then"
        ? (resolve, reject) => Promise.resolve(result).then(resolve, reject)
        : (...args) => { calls.push([scope, method, ...args]); return query; } });
      return query;
    },
  });
  const mod = loadTs("src/lib/operator/movements.ts", {
    "@/lib/operator/context": { requireOperatorPermission: async (permission) => {
      calls.push(["permission", permission]);
      if (denied) throw new Error("denied");
      return { client: database("session") };
    } },
    "@/lib/operator-modules": { operatorMonthRange },
    "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { calls.push(["create", "service"]); return database("service"); } },
    "@/lib/ui/search-params.mjs": { queryText },
  });
  return { mod, calls };
}

const filters = (view) => ({ view, month: "2026-10", reference: "", page: 1 });

test("the financial movements loader never creates a service client for unauthorized or preview accounts", async () => {
  const denied = fixture({ denied: true });
  await assert.rejects(denied.mod.readOperatorMovements(filters("recebimentos"), ""), /denied/);
  assert.deepEqual(denied.calls, [["permission", "finance"]]);
  const preview = fixture({ preview: true });
  assert.equal((await preview.mod.readOperatorMovements(filters("recebimentos"), "")).status, "preview");
  assert.deepEqual(preview.calls, [["permission", "finance"]]);
});

test("the movement filters keep bounded months and exact provider references", () => {
  const { mod } = fixture();
  const safe = mod.movementFilters({ tipo: "transferencias", mes: "2026-10", referencia: "asaas:production:tr_qa", pagina: "3" }, "2026-11");
  assert.deepEqual(safe, { view: "transferencias", month: "2026-10", reference: "asaas:production:tr_qa", page: 3, byReference: false });
  const invalid = mod.movementFilters({ tipo: "constructor", mes: "2029-01", referencia: ["first", "second"], escopo: "referencia" }, "2026-11");
  assert.deepEqual(invalid, { view: "recebimentos", month: "2026-11", reference: "", page: 1, byReference: false });
  assert.match(mod.movementHref({ ...safe, byReference: true }), /escopo=referencia/);
});

test("receipts use the same production records and registration period as Treasury", async () => {
  const { mod, calls } = fixture({ results: { asaas_receipts: { data: [{ payment_id: "pay_qa", gross_cents: 10000, fee_cents: 199, net_cents: 9801, received_at: "2026-10-01T03:01:00Z" }], count: 1, error: null } } });
  const result = await mod.readOperatorMovements(filters("recebimentos"), "");
  assert.equal(result.rows[0].value, 10000);
  assert.equal(result.rows[0].fee, 199);
  assert.equal(result.rows[0].net, 9801);
  assert.match(result.rows[0].href, /tipo=cobrancas.*referencia=pay_qa.*escopo=referencia/);
  assert.deepEqual(calls.find((call) => call[1] === "eq"), ["service", "eq", "environment", "production"]);
  assert.deepEqual(calls.find((call) => call[1] === "gte"), ["service", "gte", "received_at", "2026-10-01T00:00:00-03:00"]);
  assert.deepEqual(calls.find((call) => call[1] === "range"), ["service", "range", 0, 49]);
});

test("the closing drill-through selects only completed transfers by completion date with stable paging", async () => {
  const { mod, calls } = fixture();
  await mod.readOperatorMovements({ ...filters("transferencias"), page: 3 }, "");
  assert.ok(calls.some((call) => call.join(":") === "session:eq:status:completed"));
  assert.deepEqual(calls.find((call) => call[1] === "gte"), ["session", "gte", "completed_at", "2026-10-01T00:00:00-03:00"]);
  assert.deepEqual(calls.find((call) => call[1] === "range"), ["session", "range", 100, 149]);
});

test("review events disclose their state without treating the original payment amount as the reversal", async () => {
  const { mod } = fixture({ results: { provider_webhook_events: { data: [{ id: "event-qa", charge_id: "asaas:production:pay_qa", outcome: "asaas:PAYMENT_PARTIALLY_REFUNDED", received_at: "2026-10-05T15:00:00Z" }], count: 1, error: null } } });
  const result = await mod.readOperatorMovements(filters("revisoes"), "");
  assert.equal(result.rows[0].value, null);
  assert.equal(result.rows[0].label, "Estorno parcial comunicado");
  assert.match(result.rows[0].href, /historico=1&tipo=payment_problem&ref=event-qa/);
});

test("an installment emission resolves the original application through the authenticated session", async () => {
  const { mod, calls } = fixture({ results: {
    bank_charge_history: { count: 1, data: [{ charge_id: "pay_qa", target_kind: "installment", target_id: "installment-qa", store_id: "store-qa", amount_cents: 12000, created_at: "2026-10-08T14:00:00Z" }], error: null },
    installments: { data: [{ id: "installment-qa", sales: { application_id: "application-qa" } }], error: null },
  } });
  const result = await mod.readOperatorMovements(filters("cobrancas"), "");
  assert.equal(result.rows[0].href, "/operador/solicitacoes/application-qa");
  assert.deepEqual(calls.find((call) => call[1] === "in"), ["session", "in", "id", ["installment-qa"]]);
  assert.ok(calls.some((call) => call.join(":") === "session:not:charge_id:like:asaas:sandbox:%"));
});

test("query failures stay distinct from empty movement records", async () => {
  const { mod } = fixture({ results: { installments: { error: { code: "timeout" }, count: null, data: null } } });
  assert.equal((await mod.readOperatorMovements(filters("baixas"), "")).status, "unavailable");
});

test("a failed destination join does not leave a charge row looking available", async () => {
  const { mod } = fixture({ results: {
    bank_charge_history: { count: 1, data: [{ charge_id: "pay_qa", target_kind: "installment", target_id: "installment-qa", store_id: "store-qa", amount_cents: 12000, created_at: "2026-10-08T14:00:00Z" }], error: null },
    installments: { data: null, count: null, error: { code: "timeout" } },
  } });
  assert.equal((await mod.readOperatorMovements(filters("cobrancas"), "")).status, "unavailable");
});


test("a transfer reference can include every completed payout in an Asaas batch", async () => {
  const id = "00000000-0000-4000-8001-000000000004";
  const { mod, calls } = fixture({ results: { store_payout_batches: { data: [{ id }], error: null } } });
  const result = await mod.readOperatorMovements({ ...filters("transferencias"), reference: "asaas:production:tr_group", byReference: true }, "");
  assert.equal(result.status, "ok");
  assert.deepEqual(calls.find((call) => call[1] === "in"), ["session", "in", "provider_transfer_id", ["tr_group", "asaas:production:tr_group"]]);
  assert.ok(calls.some((call) => call[1] === "or" && call[2].includes("batch_id.in.(" + id + ")")));
});
