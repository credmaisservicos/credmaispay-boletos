import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import * as terms from "../src/lib/billing/payment-terms.ts";
import * as storePermissions from "../src/lib/store/permissions.ts";
import * as cnpj from "../src/lib/validation/cnpj.ts";
import { parseMoneyCents } from "../src/lib/ui/money.ts";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const storeId = "22222222-2222-4222-8222-222222222222";
const buyerCompany = loadTs("src/lib/billing/buyer-company.ts", { "@/lib/validation/cnpj": cnpj });

function setup({ segment = "pneus", permissions = {} } = {}) {
  const rpcs = [];
  const rows = [];
  const result = (table) => table === "platform_settings" ? { data: { default_addon_rate_bps: 1299, default_weekly_rate_bps: 999, default_fortnightly_rate_bps: 899 }, error: null }
    : table === "stores" ? { data: { segment }, error: null } : { data: null, error: null };
  const client = {
    from(table) {
      const query = { select: () => query, eq: () => query, insert: (data) => { rows.push({ table, data }); return query; }, update: () => query, maybeSingle: async () => result(table), single: async () => ({ data: { id: `${table}-id` }, error: null }), then: (resolve) => resolve(result(table)) };
      return query;
    },
    async rpc(name, args) { rpcs.push({ name, args }); return { error: null }; },
  };
  const overrides = {
    zod: require("zod"), "next/cache": {}, "next/navigation": {}, "next/server": { after() {} },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, user: { id: "u" }, membership: { active: true, role: "store_staff", store_id: storeId, staff_profile: "vendedor", staff_permissions: permissions } }) },
    "@/lib/store/permissions": storePermissions,
    "@/lib/billing/payment-terms": terms, "@/lib/validation/cpf": { validCpf: () => true }, "@/lib/ui/labels": { todayInBrazil: () => "2026-11-14" },
    "@/lib/billing/buyer-company": buyerCompany,
    "@/lib/ui/money": { parseMoneyCents },
  };
  const source = readFileSync(new URL("../src/app/actions/applications.ts", import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", output)(name => overrides[name] ?? {}, module, module.exports);
  return { create: (extra) => {
    const data = new FormData();
    const base = { request_key: "11111111-1111-4111-8111-111111111111", full_name: "Maria Souza", cpf: "52998224725", birth_date: "1990-01-01", phone: "11999999999", email: "a@b.co", postal_code: "01001000",
      address_line: "Rua A", address_number: "1", address_complement: "", neighborhood: "Centro", city: "SP", state: "SP", occupation: "", monthly_income: "5000", proposed_sale_amount: "1000",
      proposed_entry: "0", proposed_installment_count: "5", proposed_payment_frequency: "monthly", proposed_first_due_on: "2026-12-01", sale_description: "", customer_waiting: "no", consent: "yes", ...extra };
    for (const [key, value] of Object.entries(base)) data.set(key, value);
    return module.exports.createDraftApplication(data);
  }, rpcs, rows };
}

test("despesas declaradas viram centavos e vão ao banco junto com a proposta", async () => {
  const { create, rpcs, rows } = setup();
  const result = await create({ proposed_sale_amount: "1.500,00", exp_moradia: "1.200,50", exp_alimentacao: "800", exp_pensao: "" });
  assert.equal(result.ok, true);
  assert.equal(rows.find((row) => row.table === "applications").data.proposed_sale_amount_cents, 150_000);
  assert.deepEqual(rpcs.find((call) => call.name === "save_declared_expenses").args.p_items, [{ category: "moradia", monthly_cents: 120050 }, { category: "alimentacao", monthly_cents: 80000 }]);
});

test("valor de despesa inválido recusa o envio sem gravar nada", async () => {
  const { create, rpcs } = setup();
  const result = await create({ exp_moradia: "abc" });
  assert.equal(result.ok, false);
  assert.equal(rpcs.some((call) => call.name === "save_declared_expenses"), false);
});

test("complementar propostas não concede criação de proposta", async () => {
  const { create, rpcs, rows } = setup({ permissions: { propostas_criar: false, propostas_complementar: true } });
  const result = await create({ exp_moradia: "1200,50" });
  assert.equal(result.ok, false);
  assert.match(result.message, /seu perfil/i);
  assert.deepEqual(rows, []);
  assert.deepEqual(rpcs, []);
});

const company = { buyer_type: "company", buyer_cnpj: "12.ABC.345/01de-35", buyer_legal_name: "  Oficina QA LTDA  ", buyer_address: "Rua A, 10,   São Paulo" };

test("tire-store draft stores the normalized buyer company apart from the representative CPF", async () => {
  const { create, rows } = setup();
  assert.equal((await create(company)).ok, true);
  const customer = rows.find(({ table }) => table === "customers").data;
  const draft = rows.find(({ table }) => table === "applications").data;
  assert.equal(customer.cpf, "52998224725");
  assert.equal(customer.full_name, "Maria Souza");
  assert.deepEqual(draft.buyer_company, { cnpj: "12ABC34501DE35", legal_name: "Oficina QA LTDA", address: "Rua A, 10, São Paulo" });
});

test("incomplete company data and company requests from another segment cause no writes", async () => {
  for (const [options, payload] of [[{}, { ...company, buyer_address: "" }], [{ segment: "otica" }, company]]) {
    const { create, rows } = setup(options);
    assert.equal((await create(payload)).ok, false);
    assert.deepEqual(rows, []);
  }
});
