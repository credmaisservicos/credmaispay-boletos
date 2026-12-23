import * as format from "../src/lib/format.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as serviceRules from "../src/lib/operator/service-rules.mjs";
import { loadTs, loadTsTree } from "./_ts-module.mjs";

const applicationId = "61000000-0000-4000-8000-000000000001";
const queueReturn = "/operador/solicitacoes?status=sale_completed&page=2";
const sale = { id: "sale-qa", status: "active", installment_count: 3, payout_model: "advance" };
const day = "2026-11-27";
const noOp = () => null;

function sheet({ role = "finance", status = "sale_completed", currentSale = sale, advanceError = false, accessible = true, assignedTo = null, buyerCompany = null } = {}) {
  const reads = [];
  const application = { id: applicationId, protocol: "QA-044", store_id: "unit-qa", customer_id: "person-qa", status, buyer_company: buyerCompany,
    proposed_sale_amount_cents: 45000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 15000,
    proposed_payment_frequency: "weekly", proposed_first_due_on: day, created_at: `${day}T10:00:00Z` };
  const rows = {
    customers: { full_name: "Cliente de teste", cpf: "00000000042", phone: "11900000042" },
    stores: { id: "unit-qa", name: "Loja de teste" },
    sales: currentSale,
    platform_settings: { default_weekly_rate_bps: 825, approval_valid_days: 14 },
    store_payouts: { provider_transfer_id: "transfer-qa" },
    sale_contracts: { status: "accepted" },
    agreement_proposals: [{ id: "proposal-qa", status: "pending", entry_cents: 0, installment_count: 3, part_cents: 15000, total_cents: 45000, first_due_on: day }],
    application_assignments: assignedTo ? { user_id: assignedTo } : null,
  };
  const client = {
    from(table) {
      const filters = [];
      let columns = "";
      let single = false;
      const chain = {
        select(value) { columns = value; return chain; },
        eq(column, value) { filters.push([column, value]); return chain; },
        neq() { return chain; }, is() { return chain; }, gt() { return chain; },
        order() { return chain; }, limit() { return chain; },
        maybeSingle() { single = true; return chain; },
        then(resolve) {
          reads.push({ table, columns, filters });
          const value = table === "applications" ? (single && accessible ? application : null) : rows[table];
          const result = table === "store_payouts" && advanceError
            ? { data: null, error: { code: "42501" } } : { data: value ?? (single ? null : []), count: 0 };
          return Promise.resolve(result).then(resolve);
        },
      };
      return chain;
    },
    async rpc(name) { reads.push({ rpc: name }); return { data: null }; },
  };
  const labels = loadTs("src/lib/ui/labels.ts", { "../format.ts": format });
  const nextStepCard = loadTs("src/components/store/next-step-card.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" },
    "lucide-react": { CheckCircle2: noOp, Circle: noOp }, "@/lib/ui/labels": labels,
  });
  const loader = loadTs("src/lib/operator/load-application.ts", {
    "@/lib/operator/customers": { loadCpfLinks: async () => [] },
    "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
    "@/lib/billing/late-charges": loadTs("src/lib/billing/late-charges.ts"),
    "@/lib/ui/labels": labels,
    "@/lib/ui/masks": loadTs("src/lib/ui/masks.ts"),
  });
  const { default: Page } = loadTsTree("src/app/operador/solicitacoes/[id]/page.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "next/link": { default: props => createElement("a", props) },
    "next/navigation": { notFound: () => { throw new Error("not found"); } },
    "@/lib/security/document-ref.mjs": { cpfHref: () => "/operador/cpf" },
    "@/lib/operator/context": { requireOperator: async () => ({ client, user: { id: "operator-qa" }, membership: { operator_role: role } }) },
    "@/lib/operator/load-application": loader,
    "@/lib/operator/service-rules.mjs": serviceRules,
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/billing/payment-terms": loadTs("src/lib/billing/payment-terms.ts"),
    "@/lib/workflow/operator-application": loadTs("src/lib/workflow/operator-application.ts"),
    "@/lib/ui/labels": labels,
    "@/lib/ui/dates": loadTs("src/lib/ui/dates.ts"),
    "@/lib/ui/masks": loadTs("src/lib/ui/masks.ts"),
    "@/lib/ai/findings": loadTs("src/lib/ai/findings.ts"),
    "@/app/operador/queue-context": loadTs("src/app/operador/queue-context.ts"),
    "lucide-react": new Proxy({}, { get: () => noOp }),
    "@/components/ui": { ApplicationStatus: noOp, StatusSteps: noOp },
    "@/components/operator/count-up": { CountUp: noOp },
    "@/components/application-management-menu": { ApplicationManagementMenu: noOp },
    "@/components/billing/reverse-payment-form": { ReversalNotice: noOp },
    "@/components/store/next-step-card": nextStepCard,
    "@/components/operator/analysis-tools": { AssignmentCard: noOp, ChecklistCard: noOp, NotesCard: noOp },
    "@/components/operator/analysis-insights": { AnalysisInsights: noOp },
    "@/components/operator/ai-review-card": { AiReviewCard: noOp },
    "@/components/operator/capacity-card": { CapacityCard: noOp },
    "@/components/operator/bureau-card": { BureauCard: noOp },
    "@/components/operator/company-approval": { CompanyCreditContext: noOp },
    "@/components/operator/field-agent-note": { FieldAgentNote: noOp },
    "@/components/operator/task-quick-add": { TaskQuickAdd: noOp },
    "@/components/verification-card": { VerificationCard: noOp },
    "@/components/identity-link-form": { IdentityLinkForm: noOp },
    "@/components/confirm-action": { ConfirmAction: noOp },
    "@/components/cancel-form": { CancelForm: noOp },
    "@/components/billing/collection-contact": { CollectionContactForm: noOp, CollectionHistory: noOp },
    "@/components/decision-form": { DecisionForm: ({ defaultAddonRateBps, validDays }) => createElement("output", null, `${defaultAddonRateBps} bps por ${validDays} dias`) },
    "./tab-hash-redirect": { DetailNavigation: ({ children }) => children },
  });
  return { reads, render: async searchParams => renderToStaticMarkup(await Page({
    params: Promise.resolve({ id: applicationId }), searchParams: Promise.resolve(searchParams),
  })) };
}

test("an inaccessible application triggers not found before related customer or sales reads", async () => {
  const { render, reads } = sheet({ accessible: false });
  await assert.rejects(render({}), /not found/);
  assert.deepEqual(reads.map(read => read.table), ["applications"]);
});

test("finance proposal details show a masked CPF and no related credit restrictions", async () => {
  const { render, reads } = sheet();
  const html = await render({});
  assert.match(html, /\*\*\*\.\*\*\*\.\*\*\*-42/);
  assert.doesNotMatch(html, /000\.000\.000-42|00000000042|Visão do CPF/);
  assert.match(html, /\(11\) 90000-0042/);
  assert.match(html, /Venda e parcelas/);
  assert.equal(reads.some(read => read.table === "cpf_restrictions"), false);

  const analyst = sheet({ role: "analyst" });
  const credit = await analyst.render({});
  assert.match(credit, /000\.000\.000-42/);
  assert.match(credit, /Visão do CPF/);
  assert.equal(analyst.reads.some(read => read.table === "cpf_restrictions"), true);
});

test("the legal company's representative is also masked on the finance proposal", async () => {
  const { render } = sheet({ buyerCompany: { legal_name: "Empresa fictícia", cnpj: "00000000000142", address: "Endereço de teste" } });
  const html = await render({});
  assert.match(html, /Empresa fictícia/);
  assert.match(html, /Ficha do representante/);
  assert.match(html, /\*\*\*\.\*\*\*\.\*\*\*-42/);
  assert.doesNotMatch(html, /000\.000\.000-42|00000000042/);
});

test("the next step is visible in review and on returned requests without offering unauthorized decisions", async () => {
  const { render } = sheet({ role: "analyst", status: "in_review", currentSale: null, assignedTo: "another-analyst" });
  const analysis = await render({});
  assert.match(analysis, /Próximo passo: Acompanhar a análise/);
  assert.match(analysis, /Quem precisa agir:<\/strong> Analista responsável/);
  assert.doesNotMatch(analysis, />Registrar decisão</);

  const waiting = await sheet({ role: "analyst", status: "needs_information", currentSale: null }).render({ aba: "historico", queue_return: queueReturn });
  assert.match(waiting, /Quem precisa agir:<\/strong> Loja/);
  assert.ok(waiting.includes(`?aba=analise&amp;queue_return=${encodeURIComponent(queueReturn)}#pendencia`));
});

test("credit analysis reads both decision settings together and does not look up proposals without a sale", async () => {
  const { render, reads } = sheet({ role: "analyst", status: "submitted", currentSale: null });
  const html = await render({});
  assert.match(html, /825 bps por 14 dias/);
  const settings = reads.filter(read => read.table === "platform_settings");
  assert.equal(settings.length, 1);
  assert.match(settings[0].columns, /approval_valid_days/);
  assert.equal(reads.filter(read => read.table === "sales").length, 1);
  assert.equal(reads.some(read => read.table === "agreement_proposals"), false);
  assert.equal(reads.some(read => read.rpc === "collection_policy_calendar" || read.rpc === "application_document_access" || read.table === "application_messages"), false);
});

test("the collection tab reads pending proposals for the same sale without a second sale lookup", async () => {
  const { render, reads } = sheet();
  const html = await render({ contato: "1" });
  assert.match(html, /id="cobranca"/);
  assert.match(html, /Proposta aguardando o cliente/);
  assert.equal(reads.filter(read => read.table === "sales").length, 1);
  assert.deepEqual(reads.find(read => read.table === "agreement_proposals").filters, [["sale_id", sale.id]]);
  assert.equal(reads.some(read => read.rpc === "collection_policy_calendar" || read.table === "platform_settings"), false);
  assert.equal(reads.some(read => read.table === "store_payouts"), false);
});

test("only finance-capable roles can open the advance tab and fetch the transfer reference", async () => {
  for (const role of ["finance", "admin"]) {
    const { render, reads } = sheet({ role });
    const html = await render({ aba: "antecipacao", queue_return: queueReturn });
    assert.ok(html.includes(`?aba=antecipacao&amp;queue_return=${encodeURIComponent(queueReturn)}" aria-current="page">Antecipação</a>`));
    assert.match(html, /<h2 id="sale-payout-title">Antecipação desta venda<\/h2>/);
    assert.match(html, /href="\/operador\/conciliacao\?[^" ]*ref=transfer-qa/);
    assert.deepEqual(reads.find(read => read.table === "store_payouts").filters,
      [["store_id", "unit-qa"], ["sale_id", sale.id], ["source", "advance"]]);
  }

  for (const options of [{ role: "analyst" }, { currentSale: { ...sale, payout_model: "settlement" } }]) {
    const { render, reads } = sheet(options);
    const html = await render({ aba: "antecipacao" });
    assert.match(html, /\?aba=analise" aria-current="page">Análise<\/a>/);
    assert.doesNotMatch(html, /sale-payout-title|\?aba=antecipacao|transfer-qa/);
    assert.equal(reads.some(read => read.table === "store_payouts"), false);
  }

  const { render } = sheet({ advanceError: true });
  const html = await render({ aba: "antecipacao" });
  assert.match(html, /Não foi possível consultar a referência da transferência/);
  assert.match(html, /Ver antecipação no histórico/);
  assert.doesNotMatch(html, /transfer-qa/);
});
