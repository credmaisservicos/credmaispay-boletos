import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as directory from "../src/lib/operator/store-directory.mjs";
import { loadTs } from "./_ts-module.mjs";

const matrixId = "20000000-0000-4000-8000-000000000001";
const outsideId = "20000000-0000-4000-8000-000000000002";
const matrix = { id: matrixId, name: "Matriz fictícia", active: true, parent_store_id: null, segment: "otica" };
const date = "2026-01-01T00:00:00Z";
const invite = (number, fields = {}) => ({
  id: `30000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
  label: `Convite QA ${number}`, target_email: "convite@example.invalid", segment: "otica",
  parent_store_id: matrixId, created_at: date, expires_at: "2999-01-01T00:00:00Z", used_at: null, revoked_at: null,
  ...fields,
});

function fixture({ rows = [], inviteFailure = false } = {}) {
  const queries = [];
  const tables = { store_signup_invites: rows, stores: [matrix] };
  class Query {
    constructor(table) {
      this.table = table;
      this.filters = [];
      this.orders = [];
    }
    filter(column, predicate) { this.filters.push(row => predicate(row[column])); return this; }
    select(_columns, options = {}) { this.options = options; return this; }
    eq(column, value) { return this.filter(column, actual => actual === value); }
    neq(column, value) { return this.filter(column, actual => actual !== value); }
    is(column, value) { return this.eq(column, value); }
    not(column, operation, value) { assert.equal(operation, "is"); return this.neq(column, value); }
    gt(column, value) { return this.filter(column, actual => actual > value); }
    order(column, { ascending = true } = {}) { this.orders.push([column, ascending]); return this; }
    limit(n) { this.bounds = [0, n - 1]; return this; }
    range(from, to) { this.bounds = [from, to]; return this; }
    then(resolve) {
      queries.push(this);
      if (this.table === "store_signup_invites" && inviteFailure) return resolve({ data: null, count: null, error: { message: "unavailable" } });
      const filtered = (tables[this.table] ?? []).filter(row => this.filters.every(matches => matches(row)));
      filtered.sort((a, b) => {
        for (const [column, ascending] of this.orders) {
          const compared = String(a[column]).localeCompare(String(b[column]));
          if (compared) return ascending ? compared : -compared;
        }
        return 0;
      });
      const data = this.bounds ? filtered.slice(this.bounds[0], this.bounds[1] + 1) : filtered;
      return resolve({ data: this.options.head ? null : data, count: this.options.count ? filtered.length : null, error: null });
    }
    async maybeSingle() { const { data } = await this; return { data: data[0] ?? null }; }
  }
  const client = {
    from: table => new Query(table),
    rpc: name => {
      assert.equal(name, "store_payout_account");
      return { maybeSingle: async () => ({ data: { payout_method: "pix", payout_destination: "chave-fictícia", payout_pix_key_type: "CNPJ" } }) };
    },
  };
  const link = { default: "a" };
  const empty = () => null;
  const { default: Page } = loadTs("src/app/operador/lojas/cadastros/page.tsx", {
    "react/jsx-runtime": jsxRuntime, "next/link": link, "lucide-react": { Link2: empty },
    "@/components/operator/count-up": { CountUp: ({ value }) => value },
    "@/app/actions/store-signup": { revokeStoreSignupInvite: async () => {} },
    "@/components/operator/signup-invite-form": { SignupInviteForm: empty },
    "@/components/ui": { ErrorNote: ({ children }) => jsxRuntime.jsx("p", { role: "alert", children }) },
    "@/components/list-pagination": loadTs("src/components/list-pagination.tsx", { "react/jsx-runtime": jsxRuntime, "next/link": link }),
    "@/lib/operator/context": { requireOperatorPermission: async permission => { assert.equal(permission, "admin"); return { client }; } },
    "@/lib/queries/batch": loadTs("src/lib/queries/batch.ts"),
    "@/lib/operator/store-directory.mjs": directory,
    "@/lib/store/registration": { STORE_SEGMENTS: { otica: "Ótica" } },
    "@/lib/ui/labels": { formatDateTime: value => value },
    "./signup-data": { SIGNUP_CHECKS: [], SIGNUP_COLUMNS: "id", SIGNUP_STATUS: {}, originLabel: () => "" },
    "./operator-signup-invite": { OperatorSignupInvite: () => null },
  });
  return { queries, render: async params => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) })) };
}

test("open invites show the true count and allow reaching the 101st invite", async () => {
  const rows = Array.from({ length: 101 }, (_, index) => invite(index + 1));
  rows.push(invite(102, { used_at: date }), invite(103, { revoked_at: date }), invite(104, { expires_at: date }));
  const { render, queries } = fixture({ rows });
  const html = await render({ ver: "links", pagina: "3" });
  assert.match(html, /Links enviados \(101\)/);
  assert.match(html, />Convite QA 1<\/strong>/);
  assert.doesNotMatch(html, />Convite QA (2|102|103|104)<\/strong>/);
  assert.match(html, /P\u00c3\u00a1gina 3 de 3/);
  const lookup = queries.find(query => query.table === "store_signup_invites");
  assert.deepEqual(lookup.bounds, [100, 149]);
  assert.deepEqual(lookup.orders, [["created_at", false], ["id", false]]);
});

test("paging the matrix invitations keeps its scope and safe return link", async () => {
  const rows = Array.from({ length: 51 }, (_, index) => invite(index + 1));
  rows.push(invite(52, { label: "Convite de outra matriz", parent_store_id: outsideId }));
  const { render, queries } = fixture({ rows });
  const html = await render({ ver: "links", matriz: matrixId, voltar: "filtro=atencao&pagina=3", pagina: "2" });
  assert.match(html, /Convites abertos da matriz/);
  assert.match(html, />Convite QA 1<\/strong>/);
  assert.doesNotMatch(html, /Convite de outra matriz/);
  assert.match(html, /P\u00c3\u00a1gina 2 de 2/);
  assert.ok(html.includes(`ver=links&amp;matriz=${matrixId}&amp;voltar=filtro%3Datencao%26pagina%3D3#convites-abertos`));
  assert.deepEqual(queries.find(query => query.table === "store_signup_requests").bounds, [0, 49]);
});

test("other tabs only fetch the invitation count and invite failures stay explicit", async () => {
  const { render, queries } = fixture({ rows: [invite(1)] });
  const pending = await render({});
  assert.match(pending, /Links enviados \(1\)/);
  const lookup = queries.find(query => query.table === "store_signup_invites");
  assert.deepEqual(lookup.options, { count: "exact", head: true });
  assert.equal(lookup.bounds, undefined);
  const failed = await fixture({ inviteFailure: true }).render({ ver: "links" });
  assert.match(failed, /Não foi possível consultar os convites abertos/);
  assert.doesNotMatch(failed, /Links enviados \(0\)|Nenhum link aguardando cadastro/);
});
