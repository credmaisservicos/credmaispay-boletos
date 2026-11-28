import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import * as jsxRuntime from "react/jsx-runtime";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as birthDate from "../src/lib/validation/customer-birth-date.ts";

const id = "123e4567-e89b-12d3-a456-426614174000";
const token = "A".repeat(43);
const company = {
  buyer_type: "company", buyer_cnpj: "12.ABC.345/01DE-35",
  buyer_legal_name: " Compradora  QA Ltda ", buyer_address: " Rua QA, 1, São Paulo/SP ",
};
const expected = { cnpj: "12ABC34501DE35", legal_name: "Compradora QA Ltda", address: "Rua QA, 1, São Paulo/SP" };
const cnpj = loadTs("src/lib/validation/cnpj.ts");
const buyerCompany = loadTs("src/lib/billing/buyer-company.ts", { "@/lib/validation/cnpj": cnpj });

function form(overrides = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    id, store: "pneus-qa", full_name: "Representante QA", cpf: "529.982.247-25", phone: "(11) 99999-9999",
    consent: "yes", submission_token: token, ...overrides,
  })) data.set(key, value);
  return data;
}

async function harness(source, rpcResponse = { data: { id }, error: null }, role = "field_agent") {
  const calls = [];
  const context = { user: { id }, membership: { active: true, role }, client: { async rpc(name, args) {
    calls.push({ name, args });
    return rpcResponse;
  } } };
  const action = loadTs(source, {
    "next/cache": { revalidatePath() {} },
    "next/headers": { cookies: async () => ({ set() {} }) },
    "next/navigation": { redirect(path) { throw new Error(path); } },
    zod: await import("zod"),
    "@/lib/validation/customer-birth-date": birthDate,
    "@/lib/auth/access": {
      getAccessContext: async () => context,
      requireRole: async (roles) => { if (!roles.includes(role)) throw new Error("acesso negado"); return context; },
    },
    "@/lib/billing/buyer-company": buyerCompany,
    "@/lib/security/field-receipt.mjs": { fieldReceiptCookie: () => ({}) },
    "@/lib/ui/money": { parseMoneyCents: () => Number.NaN },
  });
  return { action, calls };
}

test("Rua sends buyer company to the existing agent RPC and keeps the person as representative", async () => {
  const { action, calls } = await harness("src/app/actions/field.ts");
  await assert.rejects(action.submitFieldForm({}, form({ ...company, monthly_income: "inválida", occupation: "ignorada" })), /rua\/nova\?referencia=/);
  assert.equal(calls[0].name, "submit_field_pre_application");
  assert.equal(calls[0].args.p_slug, "pneus-qa");
  assert.equal(calls[0].args.p_token_hash, createHash("sha256").update(token).digest("hex"));
  assert.deepEqual({ ...calls[0].args.p_data.buyer_company }, expected);
  assert.equal(calls[0].args.p_data.cpf, "52998224725");
  assert.equal(calls[0].args.p_data.full_name, "Representante QA");
  assert.equal(calls[0].args.p_data.monthly_income_cents, "");
  assert.equal(calls[0].args.p_data.occupation, "");
});

test("Rua rejects invalid company data before RPC and preserves the legal address on retry", async () => {
  const { action, calls } = await harness("src/app/actions/field.ts");
  const address = "Rua de São Paulo ".repeat(14).trim();
  const result = await action.submitFieldForm({}, form({ ...company, buyer_cnpj: "00", buyer_address: address }));
  assert.equal(result.error, "buyer_cnpj");
  assert.equal(result.values.buyer_address, address);
  assert.equal(calls.length, 0);
});

test("Rua preserves the existing CPF request fingerprint and denies non-agents", async () => {
  const individual = await harness("src/app/actions/field.ts");
  await assert.rejects(individual.action.submitFieldForm({}, form()), /rua\/nova\?referencia=/);
  assert.equal(Object.hasOwn(individual.calls[0].args.p_data, "buyer_company"), false);
  const otherRole = await harness("src/app/actions/field.ts", undefined, "store");
  await assert.rejects(otherRole.action.submitFieldForm({}, form(company)), /entrar/);
  assert.equal(otherRole.calls.length, 0);
});

test("Rua opportunity attaches the company through its owner-checked RPC and preserves the draft on error", async () => {
  const { action, calls } = await harness("src/app/actions/customer-field-modules.ts");
  await assert.rejects(action.submitOpportunityForm({}, form(company)), /rua\/nova\?referencia=/);
  assert.equal(calls[0].name, "field_opportunity_submit");
  assert.equal(calls[0].args.p_id, id);
  assert.deepEqual({ ...calls[0].args.p_buyer_company }, expected);

  const rejected = await harness("src/app/actions/customer-field-modules.ts", { data: { error: "invalid_buyer_company" }, error: null });
  const state = await rejected.action.submitOpportunityForm({}, form(company));
  assert.match(state.message, /pneus/);
  assert.equal(state.values.buyer_cnpj, company.buyer_cnpj);
});

test("Rua mostra andamento paginado e indica indisponibilidade sem atribuir a venda do resumo antigo", async () => {
  const nothing = () => null;
  const form = { id, name: "Comprador QA", store: "Unidade QA", agent: "Vendedor QA", created_at: "2026-11-26", pre_status: "converted", application_status: "submitted" };
  const panel = { me: { kind: "seller", name: "Vendedor QA", rate_bps: 200 }, late: [], commission: { pending_cents: 0, month_cents: 0, paid_cents: 0 }, forms: [{ ...form, name: "Resumo antigo", sale_status: "cancelled" }] };
  const calls = [];
  let unavailable = false;
  const { default: Page } = loadTs("src/app/rua/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" }, "lucide-react": new Proxy({}, { get: () => nothing }),
    "@/components/modal-action": { ModalAction: nothing }, "@/components/field-home-focus": { FieldHomeFocus: nothing },
    "@/components/ui": { ErrorNote: ({ children }) => createElement("p", null, children) },
    "@/lib/auth/access": { requireRole: async (roles) => {
      assert.deepEqual(roles, ["field_agent"]);
      return { client: { rpc: async (rpc, args) => {
        calls.push({ rpc, args });
        return rpc === "field_panel" ? { data: panel } : unavailable ? { error: true } : { data: [form] };
      } } };
    } },
    "@/lib/ui/search-params.mjs": { queryText: value => value ?? "" },
    "@/lib/ui/labels": { APPLICATION_STATUS_LABELS: { submitted: "Em análise" }, formatCents: String, formatDateTime: String },
  });
  const render = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ fichas: "50" }) }));
  assert.match(await render(), /Comprador QA.*Em análise/);
  assert.deepEqual(calls.find(call => call.rpc === "field_forms_page").args, { p_limit: 50 });
  unavailable = true;
  const failed = await render();
  assert.match(failed, /Não foi possível consultar o andamento/);
  assert.doesNotMatch(failed, /Resumo antigo|Venda cancelada|Nenhuma ficha ainda/);
});
