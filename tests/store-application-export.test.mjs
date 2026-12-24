import * as format from "../src/lib/format.ts";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import * as documentRef from "../src/lib/security/document-ref.mjs";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import * as storeListFilters from "../src/lib/store/list-filters.ts";
import { readSource } from "./_source.mjs";

function load(file, imports = {}) {
  const module = { exports: {} };
  const source = readFileSync(new URL(file, import.meta.url), "utf8"); // raw: compiled
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(output, {
    module, exports: module.exports, Request, Response, URL, URLSearchParams, Intl, Date,
    require(name) {
      if (Object.hasOwn(imports, name)) return imports[name];
      throw new Error(`Unexpected dependency ${name}`);
    },
  });
  return module.exports;
}

function storeExport({ role = "store_staff", memberResult = { data: [], error: null }, readList, listResult } = {}) {
  const calls = [];
  const getAccessContext = async () => ({
    membership: { active: true, role, store_id: "store-1" },
    user: { id: "user-1" },
    client: { rpc: async (name, args) => {
      if (name === "record_data_export") return { data: true, error: null };
      calls.push(name);
      if (name === "store_member_emails") return memberResult;
      assert.equal(name, "application_request_list");
      const items = readList?.(args) ?? [];
      return listResult ?? { data: { items, count: items.length }, error: null };
    } },
  });
  const labels = load("../src/lib/ui/labels.ts", { "../format.ts": format });
  const filters = load("../src/lib/store/application-list.ts", {
    "./list-filters": storeListFilters,
    "../ui/labels": labels,
  });
  const queries = load("../src/lib/queries/applications.ts", { "server-only": {}, "@/lib/queries/batch": {} });
  const GET = load("../src/app/loja/solicitacoes/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext },
    "@/lib/csv": load("../src/lib/csv.ts", { "server-only": {} }),
    "@/lib/billing/payment-terms": { PAYMENT_FREQUENCY_LABELS: { monthly: "Mensal" } },
    "@/lib/store/application-list": filters,
    "@/lib/store/active-unit.mjs": activeUnit,
    "@/lib/queries/applications": queries,
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/security/document-ref.mjs": documentRef,
    "@/lib/ui/labels": labels,
  }).GET;
  return { calls, get: (query) => GET(new Request(`https://loja.example.test/loja/solicitacoes/exportar?${query}`)) };
}

test("store CSV for pending documents contains only customers in that filter", async () => {
  const date = "2026-11-23T15:00:00Z";
  const rows = [
    { id: "a", protocol: "P-DOCUMENTOS", display_status: "needs_information", customer_name: "Ana", cpf: "11111111111", created_at: date },
    { id: "b", protocol: "P-APROVADA", display_status: "approved", customer_name: "Bruno", cpf: "22222222222", created_at: date },
  ].map(row => ({ proposed_sale_amount_cents: 10000, proposed_installment_count: 1, proposed_installment_cents: 10000, proposed_payment_frequency: "monthly", ...row }));
  const { get } = storeExport({ readList: (args) => {
    assert.equal(args.p_export, true);
    assert.deepEqual(Array.from(args.p_statuses ?? []), ["needs_information"]);
    return rows.filter(row => args.p_statuses.includes(row.display_status));
  } });
  const response = await get("filtro=documentos");
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /P-DOCUMENTOS/);
  assert.doesNotMatch(csv, /P-APROVADA|222\.222\.222-22/);
});

test("store CSV rejects an unknown status filter before fetching customer data", async () => {
  const { get, calls } = storeExport();
  const response = await get("filtro=__proto__");
  assert.equal(response.status, 400);
  assert.deepEqual(calls, []);
});

test("store CSV rejects an unknown author before fetching customer data", async () => {
  const { get, calls } = storeExport({ role: "store_admin" });
  const response = await get("quem=outside-store");
  assert.equal(response.status, 400);
  assert.deepEqual(calls, ["store_member_emails"]);
});

test("store CSV stops if the explicit author cannot be validated while the team is unavailable", async () => {
  const { get, calls } = storeExport({ role: "store_admin", memberResult: { data: null, error: { message: "unavailable" } } });
  const response = await get("quem=member");
  assert.equal(response.status, 503);
  assert.deepEqual(calls, ["store_member_emails"]);
});

test("store CSV continues with the validated author filter", async () => {
  const { get, calls } = storeExport({
    role: "store_admin",
    memberResult: { data: [{ user_id: "member" }], error: null },
    readList: (args) => { assert.equal(args.p_author, "member"); return []; },
  });
  assert.equal((await get("quem=member")).status, 200);
  assert.deepEqual(calls, ["store_member_emails", "application_request_list"]);
});

test("store CSV refuses a truncated or unavailable result", async () => {
  const partial = storeExport({ listResult: { data: { count: 5001, items: [] }, error: null } });
  const absent = storeExport({ listResult: { data: null, error: null } });
  assert.equal((await partial.get("")).status, 422);
  assert.equal((await absent.get("")).status, 500);
});
