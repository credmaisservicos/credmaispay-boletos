import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

const cpf = "19000000001";
const id = "20000000-0000-4000-9000-000000000001";
const labels = { formatCents: String, formatCpf: value => value };
const permissions = loadTs("src/lib/operator/permissions.ts");

test("finance browser list and preview use masked CPF and an opaque customer reference", async () => {
  let role = "finance";
  const row = { cpf, customerId: id, name: "Pessoa sintética", phone: "", city: "", birthDate: null, stores: new Set(), purchases: 0, paidOff: 0, onTime: 0, open: 0, overdue: 0 };
  const silent = () => null;
  const { default: Page } = loadTs("src/app/operador/clientes/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" },
    "lucide-react": { Download: silent, MessageCircle: silent, Phone: silent },
    "@/components/op/icon": { Icon: silent },
    "@/components/operator/admin-ui": {
      AdminPagination: silent,
      AdminHeading: ({ actions }) => actions ?? null,
      AdminPanel: ({ children }) => children,
      AdminBar: ({ children }) => children,
      AdminTable: ({ children }) => jsxRuntime.jsx("table", { children }),
    },
    "@/lib/auth/step-up-target": { fullCpfExportHref: path => `${path}?cpf_completo=1` },
    "@/lib/security/document-ref.mjs": {
      cpfHref: () => { assert.equal(role, "analyst"); return "/operador/cpf/r/opaque"; },
      sealDocument: () => { assert.equal(role, "analyst"); return "sealed"; },
      openDocument: token => token === "sealed" ? cpf : null,
      searchTerm: () => ({ term: cpf, ref: "sealed" }),
    },
    "./operator-customer-search": { OperatorCustomerSearch: () => jsxRuntime.jsx("form", {}) },
    "@/components/search-form": { SearchForm: ({ children }) => jsxRuntime.jsx("form", { children }) },
    "@/components/ui/list-toolbar": loadTs("src/components/ui/list-toolbar.tsx", {
      "react/jsx-runtime": jsxRuntime, "next/link": { default: ({ href, children, ...rest }) => jsxRuntime.jsx("a", { href, ...rest, children }) },
      "lucide-react": { Search: () => null, SlidersHorizontal: () => null, X: () => null },
      "@/components/search-form": { SearchForm: ({ children }) => jsxRuntime.jsx("form", { children }) },
      "./auto-submit-select": { AutoSubmitSelect: ({ children, ...rest }) => jsxRuntime.jsx("select", { ...rest, children }) },
    }),
    "@/components/ui": { ErrorNote: silent }, "@/components/list-pagination": { ListPagination: silent },
    "@/components/ui/data-table": loadTs("src/components/ui/data-table.tsx", { "react/jsx-runtime": jsxRuntime }),
    "@/lib/operator/context": { requireOperator: async () => ({ membership: { operator_role: role }, client: { from: () => ({ select: () => ({ order: async () => ({ data: [] }) }) }) } }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/operator/customers": { CUSTOMER_FILTERS: {}, ON_TIME_MIN: 3, isGoodPayer: () => false, loadOperatorCustomers: async () => ({ rows: [row], total: 1, storeName: new Map() }) },
    "@/lib/operator/sales-customers-view": { initials: () => "PS", telHref: () => null, whatsappHref: () => null },
    "@/lib/ui/labels": labels,
  });
  const render = async ver => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ ver }) }));
  const finance = await render(id);
  assert.match(finance, /CPF \*\*\*\.\*\*\*\.\*\*\*-01/);
  assert.match(finance, /Resumo do cliente/);
  assert.match(finance, new RegExp(`ver=${id}`));
  assert.doesNotMatch(finance, /19000000001|Abrir ficha|Consultar CPF|cpf_completo/);
  role = "analyst";
  const analyst = await render("sealed");
  assert.match(analyst, /19000000001/);
  assert.match(analyst, /Abrir ficha/);
});

test("client registry full CSV remains unavailable to finance before customer data is read", async () => {
  const { GET } = loadTs("src/app/operador/clientes/csv/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { role: "operator", operator_role: "finance", active: true } }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/operator/customers": { loadOperatorCustomers: () => assert.fail("finance read export data") },
  });
  assert.equal((await GET(new Request("https://app.example.invalid/operador/clientes/csv?cpf_completo=1"))).status, 403);
});
