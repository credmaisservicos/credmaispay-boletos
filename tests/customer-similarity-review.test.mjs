import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const group = "20000000-0000-4000-9000-000000000001";
const application = "20000000-0000-4000-9000-000000000002";
const first = "20000000-0000-4000-9000-000000000003";
const other = "20000000-0000-4000-9000-000000000004";
const revision = "20000000-0000-4000-9000-000000000005";
const links = loadTs("src/lib/operator/customer-similarity.ts");

test("confirmed comparison consumes only opaque IDs and credit authorization", async () => {
  const calls = [];
  let canCredit = false;
  const { linkCustomerSimilarity, reviewCustomerSimilarity } = loadTs("src/app/actions/sales-customers.ts", {
    zod: { z }, "next/cache": { revalidatePath() {} }, "next/navigation": { redirect: path => { throw new Error(path); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator" }, client: {
      rpc: async (...args) => { calls.push(args); return { data: true }; },
    } }) },
    "@/lib/operator/permissions": { operatorCan: () => canCredit },
    "@/lib/operator/customer-similarity": links,
  });
  const form = new FormData();
  for (const [key, value] of Object.entries({ group_id: group, revision, customer_id: first, other_customer_id: other, cpf: "hidden-raw-value" })) form.set(key, value);
  await assert.rejects(linkCustomerSimilarity(form), /erro=permissao/);
  canCredit = true;
  await assert.rejects(linkCustomerSimilarity(form), /erro=vincular/);
  await assert.rejects(reviewCustomerSimilarity(form), /erro=separar/);
  assert.deepEqual(calls, []);
  form.set("confirmed", "on");
  await assert.rejects(linkCustomerSimilarity(form), /vinculado=1$/);
  await assert.rejects(reviewCustomerSimilarity(form), /separado=1$/);
  assert.deepEqual(calls, [
    ["operator_link_customer_similarity", { p_group_id: group, p_customer_id: first, p_other_customer_id: other }],
    ["operator_review_customer_similarity", { p_group_id: group, p_revision: revision, p_undo: false }],
  ]);
});

test("comparison and index use separate pagination and expose no signal values", async () => {
  const calls = [];
  let canCredit = true;
  const { default: Page } = loadTs("src/app/operador/cadastros-parecidos/page.tsx", {
    zod: { z }, "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" },
    "@/app/actions/sales-customers": { linkCustomerSimilarity() {}, reviewCustomerSimilarity() {} },
    "@/components/confirm-action": { ConfirmAction: () => null },
    "@/components/list-pagination": { positivePage: value => Number(value) || 1, ListPagination: ({ label, href, page, count }) => jsxRuntime.jsx("a", { href: href(page + 1), children: `${label} (${count})` }) },
    "@/components/ui": { ErrorNote: ({ children }) => jsxRuntime.jsx("aside", { children }), FilterChips: () => null },
    "@/lib/operator/permissions": { operatorCan: () => canCredit },
    "@/lib/operator/customer-similarity": links,
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/security/document-ref.mjs": { cpfHref: () => "/operador/cpf/r/opaque" },
    "@/lib/ui/labels": { formatCpf: () => "CPF QA", formatDateTime: String },
    "@/lib/operator/context": { requireOperator: async () => ({ membership: { role: "operator" }, client: {
      rpc: async (name, args) => {
        calls.push([name, args]);
        const gathered = { id: group, revision, reason: "email", dismissed_at: null, digest: "PRIVATE_DIGEST", match_key: "PRIVATE_EMAIL" };
        return { data: name.endsWith("comparison") ? { ...gathered, count: 40, page: 1, items: [
          { id: first, cpf: "19200009991", full_name: "Pessoa QA", store_name: "Loja QA", subject: true, phone: "PRIVATE_PHONE" },
        ] } : { count: 90, page: 2, pending: true, items: [{ ...gathered, people: 40 }] } };
      },
    } }) },
  });
  const render = async searchParams => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(searchParams) }));
  const index = await render({ pagina: "2", resolvidos: "1" });
  assert.match(index, /índice está sendo atualizado.*Mesmo e-mail.*40 CPFs/);
  assert.match(index, /resolvidos=1&amp;pagina=3/);
  const detail = await render({ grupo: group, solicitacao: application });
  assert.match(detail, /Mesmo e-mail.*Solicitação atual.*Pessoa QA/);
  assert.match(detail, /solicitacao=.*&amp;pagina=2/);
  assert.doesNotMatch(index + detail, /PRIVATE_|19200009991/);
  assert.deepEqual(calls, [
    ["operator_customer_similarity_groups", { p_page: 2, p_dismissed: true }],
    ["operator_customer_similarity_comparison", { p_group_id: group, p_page: 1, p_application_id: application }],
  ]);
  canCredit = false;
  assert.match(await render({ grupo: group }), /Analistas e administradores/);
  assert.equal(calls.length, 2);
});
