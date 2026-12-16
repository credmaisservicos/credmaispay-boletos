import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

const customerId = "20000000-0000-4000-9000-000000000001";
const applicationId = "20000000-0000-4000-9000-000000000002";
const navigation = { notFound: () => assert.fail("Unexpected 404"), redirect: destination => { throw new Error(destination); } };
const permissions = loadTs("src/lib/operator/permissions.ts");

test("finance global search links by opaque customer ID and preserves sale and boleto routes", async () => {
  const saleHref = `/operador/solicitacoes/${applicationId}?aba=venda`;
  const empty = { data: [], error: null };
  const request = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve(empty) : () => request });
  const client = {
    rpc: async (name, args) => {
      assert.equal(name, "operator_search_customers");
      assert.ok(["19000000001", "Cliente QA"].includes(args.p_search));
      if (args.p_search === "19000000001") return empty;
      return { data: [{ id: customerId, full_name: "Cliente QA", cpf: "***.***.***-01", phone: "11900000001" }], error: null };
    },
    from: table => { assert.notEqual(table, "customers"); return request; },
  };
  const { OperatorSearchResults } = loadTs("src/app/operador/busca/search-results.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" }, "lucide-react": { Search: () => null },
    "@/lib/security/document-ref.mjs": { cpfHref: () => assert.fail("finance must never create CPF links") },
    "@/components/search-form": { SearchForm: ({ children }) => jsxRuntime.jsx("form", { children }) },
    "@/components/ui": { ApplicationStatus: () => null }, "./search-keys": { SearchKeys: () => null },
    "@/lib/queries/batch": { selectByIds: async () => empty },
    "@/lib/operator/system-module": { SEARCH_TYPES: ["clientes", "solicitacoes", "lojas"], searchType: () => null },
    "@/lib/ui/search-params.mjs": { queryText: String },
    "@/lib/ui/labels": { formatCents: value => `R$ ${value}` },
    "@/lib/queries/search-commerce": {
      COMMERCE_LABELS: { vendas: "Vendas", boletos: "Boletos" },
      searchCommerce: async () => ({ vendas: [{ href: saleHref }], boletos: [{ href: `${saleHref}#venda` }], antecipacoes: [] }),
    },
    "@/components/commerce-search-hits": { CommerceSearchHits: ({ hits }) => hits.map(({ href }) => jsxRuntime.jsx("a", { href, children: "Abrir" }, href)) },
  });
  const sealed = renderToStaticMarkup(await OperatorSearchResults({ client, canReadCpf: false, query: "19000000001", sealedRef: "opaque" }));
  assert.doesNotMatch(sealed, /19000000001|Visão completa do CPF/);
  const html = renderToStaticMarkup(await OperatorSearchResults({ client, canReadCpf: false, query: "Cliente QA" }));
  assert.match(html, /\*\*\*\.\*\*\*\.\*\*\*-01/);
  for (const href of [`/operador/cpf/r/${customerId}`, saleHref, `${saleHref}#venda`]) assert.ok(html.includes(`href="${href}"`));
});

test("finance customer profile checks an opaque ID before rendering purchases and rejects legacy CPF refs", async () => {
  const saleHref = `/operador/solicitacoes/${applicationId}?aba=venda`;
  const client = {
    rpc: async (name, args) => {
      assert.equal(name, "operator_finance_customer");
      assert.deepEqual(args, { p_customer_id: customerId });
      return { data: { name: "Cliente QA", cpf: "***.***.***-01", customer_ids: [customerId], store_ids: [] }, error: null };
    },
    from: () => assert.fail("finance must never query the raw customer profile"),
  };
  const { default: Page } = loadTs("src/app/operador/cpf/r/[ref]/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" }, "next/navigation": navigation,
    "@/lib/operator/context": { requireOperator: async () => ({ client, membership: { operator_role: "finance" }, user: {} }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/security/document-ref.mjs": { openDocument: () => assert.fail("finance must never decode CPF refs") },
    "@/lib/ui/labels": { formatCpf: value => value, formatCents: String, formatDateTime: String },
    "@/lib/queries/batch": { selectByIds: async () => ({ data: [] }) },
    "@/lib/operator/sales-customers-view": { telHref: () => null },
    "@/components/customer-file": { CustomerFile: ({ customerIds, section }) => {
      assert.deepEqual(customerIds, [customerId]);
      assert.equal(section, "compras");
      return jsxRuntime.jsx("a", { href: saleHref, children: "Abrir a venda" });
    } },
  });
  const render = ref => Page({ params: Promise.resolve({ ref }), searchParams: Promise.resolve({}) });
  await assert.rejects(render("old-sealed-cpf-ref"), /\/operador\/clientes/);
  const html = renderToStaticMarkup(await render(customerId));
  assert.match(html, /CPF \*\*\*\.\*\*\*\.\*\*\*-01/);
  assert.ok(html.includes(saleHref));
  assert.match(html, /\/operador\/vencidas/);
});

test("legacy document URL seals only for a role authorized to see full CPF", async () => {
  let role = "finance";
  const { GET } = loadTs("src/app/operador/cpf/[cpf]/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/operator/context": { requireOperator: async () => ({ membership: { operator_role: role } }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/public-origin": { publicOrigin: () => "https://app.example.invalid" },
    "@/lib/security/document-ref.mjs": { cpfHref: () => { assert.equal(role, "analyst"); return "/operador/cpf/r/opaque"; } },
  });
  const request = new Request("https://app.example.invalid/operador/cpf/19000000001");
  const context = { params: Promise.resolve({ cpf: "19000000001" }) };
  assert.equal((await GET(request, context)).status, 404);
  role = "analyst";
  const response = await GET(request, context);
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("Location"), "https://app.example.invalid/operador/cpf/r/opaque");
});
