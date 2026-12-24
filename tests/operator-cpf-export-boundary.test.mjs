import * as format from "../src/lib/format.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const permissions = loadTs("src/lib/operator/permissions.ts");
const labels = loadTs("src/lib/ui/labels.ts", { "../format.ts": format });
const referralProps = loadTs("src/lib/operator/referrals.ts");
const pagination = loadTs("src/components/list-pagination.tsx");
const req = path => new Request(`https://app.example.invalid/operador/${path}`);
const finance = client => ({ client, membership: { active: true, role: "operator", operator_role: "finance" } });

test("finance downloads audited CPF-masked overdue data with the same contact and payment columns", async () => {
  const audit = [];
  const rows = [{ id: "parcel-qa", store_id: "unit-qa", sale_id: "sale-qa", installment_number: 2, due_on: "2026-11-20", amount_cents: 10000, boleto_url: "https://example.invalid/conta" }];
  const redirect = new Error("step-up redirect");
  let recent = false;
  const query = { select: () => query, not: () => query, lt: () => query, order: () => query, range: async () => ({ data: rows }) };
  const context = finance({ from: () => query, rpc: async (name, args) => {
    if (name === "collection_policy_calendar") return { data: {} };
    audit.push(args);
    return { data: true };
  } });
  const csv = loadTs("src/lib/csv.ts", { "@/lib/auth/step-up": { requireFreshMfa: async () => { if (!recent) throw redirect; } } });
  const { GET } = loadTs("src/app/operador/vencidas/exportar/route.ts", {
    "next/navigation": { unstable_rethrow: error => { if (error === redirect) throw error; } },
    "@/lib/auth/access": { getAccessContext: async () => context }, "@/lib/operator/permissions": permissions,
    "@/lib/csv": csv, "@/lib/csv-batches": loadTs("src/lib/csv-batches.ts", { "@/lib/csv": csv }),
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-27" },
    "@/lib/billing/late-charges": { effectiveDueOn: (day) => day, readCollectionPolicy: () => null, lateChargesCents: () => 150 },
    "@/lib/queries/batch": {
      selectByIds: async (_client, table) => ({ data: table === "stores" ? [{ id: "unit-qa", name: "Loja QA" }] : [{ id: "customer-qa", cpf: "19000000001", phone: "11900000001", email: "customer@example.invalid" }] }),
    },
    "@/lib/queries/billing": { loadSaleContextResult: async () => ({ contexts: new Map([["sale-qa", { customerId: "customer-qa", customerName: "Pessoa QA", protocol: "PROTOCOLO-QA", installmentCount: 4 }]]) }) },
  });
  const denied = await GET(req("vencidas/exportar?cpf_completo=1"));
  assert.equal(denied.status, 403);
  assert.equal(audit.length, 0);
  const response = await GET(req("vencidas/exportar"));
  const content = await response.text();
  assert.equal(response.status, 200);
  assert.match(content, /\*\*\*\.\*\*\*\.\*\*\*-01;11900000001;customer@example.invalid;PROTOCOLO-QA;Loja QA;2\/4;20\/11\/2026;7;100,00;101,50;registrado/);
  assert.doesNotMatch(content, /19000000001/);
  assert.equal(audit[0].p_scope, "operador/vencidas");
  assert.equal(audit[0].p_full_document, false);
  context.membership.operator_role = "admin";
  await assert.rejects(GET(req("vencidas/exportar?cpf_completo=1")), /step-up redirect/);
  assert.equal(audit.length, 1);
  recent = true;
  const full = await GET(req("vencidas/exportar?cpf_completo=1"));
  assert.match(await full.text(), /;19000000001;/);
  assert.equal(audit.at(-1).p_full_document, true);
});

test("referrals export uses the requested page and acknowledges audit before returning CPF and benefit data", async () => {
  let recent = false;
  let auditAllowed = true;
  const calls = [];
  const context = finance({ rpc: async (name, args) => {
    calls.push({ name, args });
    if (name === "record_data_export") return { data: auditAllowed };
    assert.equal(name, "operator_referrals");
    assert.deepEqual(args, { p_status: "recompensada", p_page: 3 });
    return { data: { rows: [{ referrer_name: "Pessoa QA", referrer_cpf: context.membership.operator_role === "finance" ? "***.***.***-01" : "19000000001", code: "QATEST32", referred_name: "Cliente QA", store: "Loja QA", status: "recompensada", created_at: "2026-11-25T12:00:00Z", note: "Concluído" }] } };
  } });
  const { GET } = loadTs("src/app/operador/indicacoes/exportar/route.ts", {
    "@/components/list-pagination": pagination,
    "@/lib/auth/access": { getAccessContext: async () => context }, "@/lib/operator/permissions": permissions,
    "@/lib/operator/referrals": referralProps, "@/lib/ui/labels": labels,
    "@/lib/csv": loadTs("src/lib/csv.ts", { "@/lib/auth/step-up": { requireFreshMfa: async () => { if (!recent) throw new Error("confirmation required"); } } }),
  });
  const path = "indicacoes/exportar?filtro=recompensada&pagina=3";
  const complete = req(`${path}&cpf_completo=1`);
  assert.equal((await GET(complete)).status, 403);
  assert.equal(calls.length, 0);
  const masked = await GET(req(path));
  assert.equal(masked.status, 200);
  assert.match(await masked.text(), /Pessoa QA;\*\*\*\.\*\*\*\.\*\*\*-01;QATEST32;Cliente QA;Loja QA;Benefício concedido/);
  assert.deepEqual(calls.map(call => call.name), ["operator_referrals", "record_data_export"]);
  assert.equal(calls[1].args.p_scope, "operador/indicacoes");
  assert.deepEqual(calls[1].args.p_filters, ["filtro", "pagina"]);
  context.membership.operator_role = "analyst";
  await assert.rejects(GET(complete), /confirmation required/);
  recent = true;
  auditAllowed = false;
  const unaudited = await GET(complete);
  assert.equal(unaudited.status, 503);
  assert.doesNotMatch(await unaudited.text(), /QATEST32|190\.000\.000-01/);
  auditAllowed = true;
  assert.match(await (await GET(complete)).text(), /190\.000\.000-01/);
  assert.equal(calls.at(-1).args.p_full_document, true);
});
