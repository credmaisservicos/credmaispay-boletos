import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import * as documentRef from "../src/lib/security/document-ref.mjs";

const at = "2026-11-27T14:00:00.123456+00:00";
const shared = loadTs("src/lib/queries/payouts.ts", {
  "@/lib/queries/applications": { searchTerm: query => ({ text: query }) },
  "@/lib/security/document-ref.mjs": documentRef,
  "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"),
});
const csv = loadTs("src/lib/csv.ts");
const source = { source: "advance", status: "completed", created_at: "2026-11-15T12:00:00.123456+00:00",
  completed_at: "2026-11-20T13:00:00+00:00", expected_at: "2026-11-19T13:00:00+00:00", is_late: true,
  gross_cents: 10500, commission_cents: 500, amount_cents: 10000, customer_name: "Cliente QA" };
const digest = value => createHash("sha256").update(value).digest("hex");
const filterQuery = "q=Cliente&origem=antecipacao&de=2026-11-20&ate=2026-11-20&base=credito&filtro=atrasadas&unidade=unit-qa";

function setup(count, { changed = false } = {}) {
  const entries = Array.from({ length: count }, (_, index) => {
    const id = String(count - index).padStart(7, "0");
    const row = { ...source, id, protocol: `CP-${id}` };
    return { row, digest: digest(JSON.stringify(row)) };
  });
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push({ name, args });
    if (name === "store_billing_block") return { data: false };
    if (name === "record_data_export") return { data: true };
    assert.equal(name, "store_payout_statement_export");
    if (args.p_manifest) return { data: { at, count, amount_cents: count * 10000,
      digest: changed ? "0".repeat(64) : digest(entries.map(item => item.digest).join("")) } };
    if (args.p_before_id) {
      assert.equal(args.p_before_at, source.created_at);
      assert.equal(args.p_at, at);
    }
    const start = args.p_before_id ? entries.findIndex(item => item.row.id === args.p_before_id) + 1 : 0;
    return { data: { at, rows: entries.slice(start, start + 1000) } };
  } };
  const imports = {
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "store_admin", store_id: "unit-qa" } }) },
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/queries/payouts": shared,
    "@/lib/ui/labels": { PAYOUT_STATUS: { completed: { label: "Concluído" } }, payoutSourceLabel: () => "Antecipação" },
    "@/lib/csv": csv,
  };
  return { calls, run: (format, query = filterQuery) => {
    const segment = format === "ofx" ? "ofx" : "exportar";
    const { GET } = loadTs(`src/app/loja/repasses/${segment}/route.ts`, imports);
    return GET(new Request(`https://loja.example.invalid/loja/repasses/${segment}?${query}`));
  } };
}

test("CSV and OFX both return every filtered credit above their former caps in stable pages", async () => {
  const count = 20_001;
  for (const format of ["csv", "ofx"]) {
    const app = setup(count);
    const response = await app.run(format);
    assert.equal(response.status, 200);
    const body = await response.text();
    if (format === "csv") {
      assert.equal(body.split("\r\n").length - 1, count);
      assert.match(body, /Situação;Previsto para;Atraso/);
      assert.match(body, /CP-0020001/);
      assert.match(body, /CP-0000001/);
    } else {
      assert.equal([...body.matchAll(/<STMTTRN>/g)].length, count);
      assert.match(body, /<DTPOSTED>20261120130000<TRNAMT>100\.00/);
      assert.match(body, /<FITID>0020001/);
      assert.match(body, /<FITID>0000001/);
    }
    const requests = app.calls.filter(call => call.name === "store_payout_statement_export");
    assert.equal(requests.length, 22);
    assert.ok(requests.at(-1).args.p_manifest);
    assert.ok(requests.every(({ args }) => args.p_basis === "credito" && args.p_from === "2026-11-20"
      && args.p_to === "2026-11-20" && args.p_late && args.p_source === "advance" && args.p_query === "Cliente"));
    assert.deepEqual(requests[0].args.p_statuses, format === "ofx" ? ["completed"] : null);
    assert.equal(app.calls.at(-1).args.p_row_count, count);
  }
});

test("changed same-count rows never return an attachment or trigger an export audit", async () => {
  const app = setup(1001, { changed: true });
  const response = await app.run("csv");
  assert.equal(response.status, 503);
  assert.equal(response.headers.has("Content-Disposition"), false);
  assert.equal(app.calls.some(call => call.name === "record_data_export"), false);
});

test("a malformed period does not broaden an OFX export and statuses can narrow its completed credits", async () => {
  const bad = setup(0);
  assert.equal((await bad.run("ofx", "base=credito&de=2026-11-25&ate=2026-11-20")).status, 400);
  assert.deepEqual(bad.calls, []);
  const narrowed = setup(0);
  assert.equal((await narrowed.run("ofx", "filtro=receber")).status, 200);
  assert.deepEqual(narrowed.calls[0].args.p_statuses, []);
});

test("each export resolves a sealed CPF and rejects expired references before reading the ledger", async () => {
  const cpf = "12345678901";
  for (const path of ["/loja/repasses", "/loja/repasses/exportar", "/loja/repasses/ofx"]) {
    const sealed = new URLSearchParams(documentRef.sealQuery(path, `q=${cpf}`));
    assert.equal(sealed.has("q"), false);
    assert.equal(documentRef.openDocument(sealed.get("ref")), cpf);
  }
  const current = documentRef.sealDocument(cpf);
  const expired = documentRef.sealDocument(cpf, { now: Date.now() - 86_400_000 });
  for (const format of ["csv", "ofx"]) {
    const app = setup(1);
    assert.equal((await app.run(format, `ref=${current}`)).status, 200);
    assert.ok(app.calls.some(call => call.args.p_query === cpf));
    const bad = setup(1);
    const response = await bad.run(format, `ref=${expired}&q=Cliente`);
    assert.equal(response.status, 400);
    assert.equal(response.headers.has("Content-Disposition"), false);
    assert.equal(bad.calls.some(call => call.name === "store_payout_statement_export"), false);
  }
});
