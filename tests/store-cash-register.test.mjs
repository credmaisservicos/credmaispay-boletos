import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const today = "2026-11-26";
const store = randomUUID(), session = randomUUID(), movement = randomUUID(), key = randomUUID();
const cashRegister = loadTs("src/lib/store/cash-register.ts", {
  zod, "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"),
});
const cash = { active: null, count: 1, page: 1, rows: [{ id: movement, session_id: session, kind: "close", happened_at: "2026-11-26T14:30:00Z",
  amount_cents: 11900, expected_cents: 12000, difference_cents: -100, reason: "=Diferença na contagem" }] };

function setupExport(data = cash, { allow = true, audit = true } = {}) {
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: name === "store_billing_block" ? false : name === "record_data_export" ? audit : data, error: null };
  } };
  const { GET } = loadTs("src/app/loja/caixa/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "store_staff", store_id: store } }) },
    "@/lib/store/permissions": { storeCan: (_member, permission) => permission !== "financeiro_exportar" || allow },
    "@/lib/ui/labels": { todayInBrazil: () => today },
    "@/lib/store/cash-register": cashRegister, "@/lib/csv": loadTs("src/lib/csv.ts"),
  });
  return { calls, run: (query = `de=2026-11-15&ate=${today}&unidade=${store}`) => {
    const nextUrl = new URL(`https://example.invalid/loja/caixa/exportar?movimentos=1&${query}`);
    return GET({ url: nextUrl.href, nextUrl });
  } };
}

test("CSV exports the audited unit period and exact difference without spreadsheet formulas", async () => {
  const app = setupExport();
  const response = await app.run();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Disposition"), /movimentos-caixa-2026-11-15-2026-11-26/);
  const csv = await response.text();
  assert.ok(csv.includes(`26/11/2026, 11:30;Fechamento;${session};119,00;120,00;'-1,00;'=Diferença na contagem`));
  assert.deepEqual(app.calls[1], { name: "store_cash_register", args: { p_export: true, p_from: "2026-11-15", p_to: today, p_page: 1 } });
  assert.equal(app.calls.at(-1).args.p_row_count, 1);
});

test("period, incomplete data, missing audit and permission failures produce no attachment", async () => {
  const denied = setupExport(cash, { allow: false });
  assert.equal((await denied.run()).status, 403);
  assert.equal(denied.calls.length, 0);
  const invalid = setupExport();
  assert.equal((await invalid.run("de=2026-11-26&ate=2026-11-15")).status, 400);
  assert.equal(invalid.calls.length, 1);
  for (const app of [setupExport({ ...cash, count: 2 }), setupExport(cash, { audit: false })]) {
    const response = await app.run();
    assert.equal(response.status, 503);
    assert.equal(response.headers.has("Content-Disposition"), false);
  }
});

function setupMutation(error) {
  const calls = [];
  const { recordCashMovement } = loadTs("src/app/actions/cash-register.ts", {
    zod, "@/lib/store/cash-register": cashRegister, "@/lib/ui/money": loadTs("src/lib/ui/money.ts"),
    "@/lib/store/context": { requireStoreCan: async capabilities => {
      assert.deepEqual(capabilities, ["caixa_ler", "caixa_lancar"]);
      return { storeId: store, client: { rpc: async (name, args) => {
        calls.push({ name, args });
        return { data: error ? null : movement, error };
      } } };
    } },
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: href => { throw new Error(href); } },
  });
  return { calls, run: (fields = {}) => {
    const form = new FormData();
    for (const [name, value] of Object.entries({ store_id: store, session_id: session, request_key: key,
      kind: "close", amount: "119,00", reason: "Diferença na contagem", revision: "7", ...fields })) form.set(name, value);
    return recordCashMovement({}, form);
  } };
}

test("closing binds the confirmed unit, amount, retry key and seen revision", async () => {
  const app = setupMutation();
  await assert.rejects(() => app.run(), /registrado=1#caixa-atual/);
  assert.deepEqual(app.calls, [{ name: "store_cash_register_record", args: { p_store: store, p_session: session,
    p_request_key: key, p_kind: "close", p_amount_cents: 11900, p_reason: "Diferença na contagem", p_revision: 7 } }]);
  const stale = setupMutation({ code: "P4091" });
  assert.match((await stale.run()).error, /mudou durante a contagem/);
  const invalid = setupMutation();
  assert.match((await invalid.run({ store_id: randomUUID() })).error, /unidade mudou/);
  assert.match((await invalid.run({ revision: "" })).error, /Confira/);
  assert.match((await invalid.run({ kind: "supply", revision: "", amount: "0" })).error, /Confira/);
  assert.equal(invalid.calls.length, 0);
});
