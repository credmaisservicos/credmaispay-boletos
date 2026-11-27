import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const policy = loadTs("src/lib/store/customer-duplicate-review.ts");
const source = "12345678-0000-4000-8000-000000000001";
const other = "12345678-0000-4000-8000-000000000002";
const ticket = "12345678-0000-4000-8000-000000000003";
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function makeRequest({ preview = false, data = { ticket_id: ticket, opened: true }, error = null } = {}) {
  const called = [], checks = [], revalidations = [];
  const { requestCustomerDuplicateReview } = loadTs("src/app/actions/customer-duplicate-review.ts", {
    zod: { z }, "@/lib/store/customer-duplicate-review": policy, "@/lib/preview/client": { isPreviewMode: () => preview },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "next/cache": { revalidatePath: path => revalidations.push(path) },
    "@/lib/store/context": { requireStoreCan: async access => {
      checks.push(access);
      return { client: { rpc: async (name, args) => { called.push({ name, args }); return { data, error }; } } };
    } },
  });
  return { called, checks, revalidations, run(fields = {}) {
    const form = new FormData();
    for (const [key, value] of Object.entries({ customer: source, other, reason: "contato", ...fields })) form.set(key, value);
    return requestCustomerDuplicateReview(form);
  } };
}

test("a scoped review opens a support ticket or returns the existing case without opening another", async () => {
  const fresh = makeRequest();
  await assert.rejects(fresh.run({ note: "CPF informado fora do formulário" }), new RegExp(`/loja/suporte/${ticket}\\?aberto=1`));
  assert.deepEqual(fresh.checks, [["clientes_ler", "clientes_editar", "suporte_ler", "suporte_editar"]]);
  assert.deepEqual(fresh.called, [{ name: "request_customer_duplicate_review", args: { p_customer_id: source, p_other_id: other, p_reason: "contato" } }]);
  assert.deepEqual(fresh.revalidations, ["/loja/suporte", "/operador/suporte"]);
  await assert.rejects(makeRequest({ data: { ticket_id: ticket, opened: false } }).run(), new RegExp(`/loja/suporte/${ticket}$`));
});

test("incomplete selection, self-pairs, preview and lost access cannot open a support ticket", async () => {
  const input = makeRequest();
  for (const fields of [{ other: source }, { other: "not-a-record" }, { reason: "outro" }]) {
    await assert.rejects(input.run(fields), /erro=selecao/);
  }
  assert.deepEqual(input.called, []);
  const preview = makeRequest({ preview: true });
  await assert.rejects(preview.run(), /\/loja\/clientes$/);
  assert.deepEqual(preview.called, []);
  for (const [code, expected] of [["42501", "acesso"], ["54000", "limite"], ["50001", "pedido"]]) {
    const failed = makeRequest({ data: null, error: { code } });
    await assert.rejects(failed.run(), new RegExp(`erro=${expected}`));
    assert.deepEqual(failed.revalidations, []);
  }
});

test("the credit operator opens the pair through the existing CPF review without writing any identity association", async () => {
  const { OperatorCustomerDuplicateReview } = loadTs("src/components/operator/customer-duplicate-review.tsx", {
    zod: { z }, "@/lib/store/customer-duplicate-review": policy,
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "@/lib/ui/masks": { hideCpf: cpf => `***-${cpf.slice(-2)}` },
    "@/lib/security/document-ref.mjs": { cpfHref: () => "/operador/cpf/r/opaque" },
  });
  const denied = await OperatorCustomerDuplicateReview({ ticketId: ticket, client: { rpc: async () => ({ data: null }) } });
  assert.equal(denied, null);
  const calls = [];
  const view = await OperatorCustomerDuplicateReview({ ticketId: ticket, client: { rpc: async (name, args) => {
    calls.push({ name, args });
    return { data: { reason: "contato", customers: [
      { full_name: "Cliente QA 1", cpf: "52998224725", archived: false }, { full_name: "Cliente QA 2", cpf: "11144477735", archived: true },
    ] } };
  } } });
  const html = JSON.stringify(view);
  assert.deepEqual(calls, [{ name: "operator_customer_duplicate_review", args: { p_ticket_id: ticket } }]);
  assert.match(html, /Cliente QA 1/);
  assert.match(html, /\/operador\/cpf\/r\/opaque/);
  assert.match(html, /\/operador\/cadastros-parecidos/);
  assert.doesNotMatch(html, /52998224725|11144477735/);
  assert.match(read("src/components/support.tsx"), /operatorSide && ticket.subject === DUPLICATE_REVIEW_SUBJECT/);
});
