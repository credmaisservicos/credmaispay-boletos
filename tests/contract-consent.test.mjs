import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import ts from "typescript";

const require = createRequire(import.meta.url);
function load(path, overrides) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => overrides[name] ?? require(name), module, module.exports);
  return module.exports;
}

function setup({ acceptResult = { data: "accepted" }, throwOnAccept = false } = {}) {
  const calls = [];
  const uploads = [];
  const removals = [];
  const contract = { body: "Contrato de teste.", sha256: "a".repeat(64), version: 3, status: "pending", accepted_at: null };
  const api = load("../src/app/api/cliente/aceite/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/customer/session": { customerToken: async () => "customer-session" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({
      rpc: async (name, args) => { calls.push({ name, args }); if (name === "customer_contract") return { data: contract }; if (throwOnAccept) throw new Error("RPC unavailable"); return acceptResult; },
      storage: { from: () => ({ upload: async (path, bytes, options) => { uploads.push({ path, bytes, options }); return { error: null }; }, remove: async paths => { removals.push(...paths); return { error: null }; } }) },
    }) },
    "@/lib/contracts/pdf": { contractPdfResponse: value => new Response(JSON.stringify(value.body + value.accepted_at + value.accepted_name)), discardContractPdf: remove => remove() },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
  });
  return { calls, uploads, removals, post: (accepted, sha256 = "a".repeat(64)) => api.POST(new Request("https://example.test/api/cliente/aceite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sale_id: "123e4567-e89b-12d3-a456-426614174000", full_name: "Cliente QA", sha256, ...(accepted === undefined ? {} : { accepted }) }) })) };
}

for (const [label, accepted] of [["missing", undefined], ["false", false]]) test(`customer contract API rejects ${label} consent before recording acceptance`, async () => {
  const s = setup();
  const response = await s.post(accepted);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { result: "consent_required" });
  assert.deepEqual(s.calls, []);
});

test("customer contract API records acceptance after explicit consent", async () => {
  const s = setup(true);
  const response = await s.post(true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: "accepted" });
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[0].name, "customer_contract");
  assert.equal(s.calls[1].name, "customer_accept_contract_with_evidence");
  assert.match(s.calls[1].args.p_pdf_sha256, /^[0-9a-f]{64}$/);
  assert.match(s.calls[1].args.p_pdf_path, /^123e4567-e89b-12d3-a456-426614174000\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(s.uploads[0].path, s.calls[1].args.p_pdf_path);
  assert.equal(createHash("sha256").update(s.uploads[0].bytes).digest("hex"), s.calls[1].args.p_pdf_sha256);
  assert.equal(s.uploads[0].options.metadata.sha256, s.calls[1].args.p_pdf_sha256);
  assert.equal(s.calls[1].args.p_accepted_at, new Date(s.calls[1].args.p_accepted_at).toISOString());
});

test("customer contract API removes the uploaded PDF when acceptance RPC fails", async () => {
  const s = setup({ acceptResult: { data: null, error: { message: "database unavailable" } } });
  const response = await s.post(true);
  assert.equal(response.status, 503);
  assert.deepEqual(s.removals, [s.uploads[0].path]);
});

test("customer contract API removes the uploaded PDF when the acceptance RPC throws", async () => {
  const s = setup({ throwOnAccept: true });
  const response = await s.post(true);
  assert.equal(response.status, 503);
  assert.deepEqual(s.removals, [s.uploads[0].path]);
});

test("customer acceptance refuses a changed contract before computing evidence", async () => {
  const s = setup();
  const response = await s.post(true, "b".repeat(64));
  assert.equal(response.status, 409);
  assert.deepEqual(s.calls.map(call => call.name), ["customer_contract"]);
});

test("public portal acceptance hashes the final named PDF and sends its evidence to the server RPC", async () => {
  const calls = [];
  const contract = { sale_id: "123e4567-e89b-12d3-a456-426614174000", body: "Contrato do portal.", sha256: "c".repeat(64), version: 4, status: "pending", accepted_at: null };
  const api = load("../src/app/api/contratos/aceite/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push({ name, args }); return name === "portal_contract" ? { data: contract } : { data: "accepted" }; }, storage: { from: () => ({ upload: async (path, bytes, options) => { calls.push({ name: "upload", path, bytes, options }); return { error: null }; }, remove: async () => ({ error: null }) }) } }) },
    "@/lib/contracts/pdf": { contractPdfResponse: value => new Response(`${value.body}|${value.accepted_at}|${value.accepted_name}`), discardContractPdf: remove => remove() },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
  });
  const response = await api.POST(new Request("https://example.test/api/contratos/aceite", { method: "POST", headers: { "content-type": "application/json", "user-agent": "QA" }, body: JSON.stringify({ token: "A".repeat(43), full_name: "Cliente QA", sha256: contract.sha256, accepted: true }) }));
  const result = await response.json();
  assert.equal(result.result, "accepted");
  assert.deepEqual(calls.map(call => call.name), ["portal_contract", "upload", "portal_accept_contract_with_evidence"]);
  const evidence = calls[2].args;
  assert.equal(evidence.p_pdf_sha256, createHash("sha256").update(`Contrato do portal.|${evidence.p_accepted_at}|Cliente QA`).digest("hex"));
  assert.equal(evidence.p_user_agent, "QA");
  assert.match(evidence.p_pdf_path, /^123e4567-e89b-12d3-a456-426614174000\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(calls[1].path, evidence.p_pdf_path);
  assert.equal(calls[1].options.metadata.sha256, evidence.p_pdf_sha256);
});

test("public portal removes the uploaded PDF when its acceptance RPC fails", async () => {
  const calls = [];
  const removals = [];
  const contract = { sale_id: "123e4567-e89b-12d3-a456-426614174000", body: "Contrato do portal.", sha256: "c".repeat(64), version: 4, status: "pending", accepted_at: null };
  const api = load("../src/app/api/contratos/aceite/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push({ name, args }); return name === "portal_contract" ? { data: contract } : { data: null, error: { message: "database unavailable" } }; }, storage: { from: () => ({ upload: async (path, bytes) => { calls.push({ name: "upload", path, bytes }); return { error: null }; }, remove: async paths => { removals.push(...paths); return { error: null }; } }) } }) },
    "@/lib/contracts/pdf": { contractPdfResponse: value => new Response(value.body), discardContractPdf: remove => remove() },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
  });
  const response = await api.POST(new Request("https://example.test/api/contratos/aceite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "A".repeat(43), full_name: "Cliente QA", sha256: contract.sha256, accepted: true }) }));
  assert.equal(response.status, 503);
  assert.deepEqual(removals, [calls.find(call => call.name === "upload").path]);
});

test("contract PDF cleanup contains storage errors and logs without exposing file details", async () => {
  const warnings = [];
  const { discardContractPdf } = load("../src/lib/contracts/pdf.ts", {
    "server-only": {},
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => null },
    "@/lib/pdf": { textPdf: () => new Uint8Array() },
    "@/lib/logger": { logger: { warn: (...args) => warnings.push(args) } },
  });
  await discardContractPdf(async () => { throw new Error("storage connection failed"); });
  assert.deepEqual(warnings, [[{}, "Could not remove unused contract PDF"]]);
});

test("store counter removes the uploaded PDF when its acceptance RPC fails", async () => {
  const removals = [];
  const contract = { body: "Contrato da loja.", body_sha256: "a".repeat(64), template_version: 3, status: "pending" };
  const client = {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: contract, error: null }) }) }) }),
    rpc: async () => ({ data: null, error: { message: "database unavailable" } }),
  };
  const admin = { storage: { from: () => ({ upload: async () => ({ error: null }), remove: async paths => { removals.push(...paths); return { error: null }; } }) } };
  const { counterAcceptContract } = load("../src/app/actions/store-tools.ts", {
    "next/cache": { revalidatePath: () => {} },
    "next/headers": { headers: async () => new Headers({ "user-agent": "QA" }) },
    "next/navigation": { redirect: () => {}, unstable_rethrow: () => {} },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "store_admin", store_id: "store" }, client }) },
    "@/lib/ui/money": { parseMoneyCents: () => 0 },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/store/performance-filters": { performanceHref: () => "", readPerformanceFilters: () => ({}) },
    "@/lib/store/permissions": { storeCan: () => true },
    "@/lib/store/form-state": { storeFormValues: () => ({}) },
    "@/lib/security/document-ref.mjs": { sealDocument: () => "" },
    "@/lib/bureau/store-filters": { bureauHistoryHref: () => "", readBureauHistoryFilters: () => ({}) },
    "@/lib/contracts/pdf": { contractPdfResponse: () => new Response("pdf", { headers: { "X-Contract-PDF-SHA256": "b".repeat(64) } }), discardContractPdf: remove => remove() },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
  });
  const form = new FormData();
  form.set("sale_id", "123e4567-e89b-12d3-a456-426614174000");
  form.set("agree", "yes");
  form.set("full_name", "Cliente QA");
  form.set("sha256", contract.body_sha256);
  const result = await counterAcceptContract({}, form);
  assert.match(result.message, /registrar o aceite/);
  assert.match(removals[0], /^123e4567-e89b-12d3-a456-426614174000\/[0-9a-f-]{36}\.pdf$/);
});

test("sale transaction requires the deferred contract snapshot", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611160201_require_sale_contract.sql", import.meta.url), "utf8");
  assert.match(sql, /create constraint trigger sales_zz_require_contract[\s\S]*deferrable initially deferred/i);
  assert.match(sql, /select 1 from public\.sale_contracts[\s\S]*where sale_id = new\.id and status <> 'cancelled'/i);
  assert.match(sql, /raise exception 'sale contract required'/i);
});

test("contract PDF evidence is stored separately from the text digest and old direct acceptance is revoked", () => {
  const sql = readFileSync(new URL("../supabase/migrations/202611160208_contract_pdf_sha256.sql", import.meta.url), "utf8");
  assert.match(sql, /add column accepted_pdf_sha256 text/);
  assert.match(sql, /add column accepted_pdf_path text/);
  assert.match(sql, /add constraint sale_contracts_pdf_evidence_pair check/i);
  assert.match(sql, /values \('sale-contracts', 'sale-contracts', false/);
  assert.equal((sql.match(/user_metadata->>'sha256' = p_pdf_sha256/g) ?? []).length, 3);
  assert.match(sql, /accepted_pdf_sha256 = p_pdf_sha256/);
  assert.match(sql, /revoke all on function public\.portal_accept_contract\(text, text, text, boolean\) from public, anon, authenticated, service_role/i);
  assert.match(sql, /grant execute on function public\.portal_accept_contract_with_evidence[\s\S]*to service_role/i);
  assert.match(sql, /grant execute on function public\.store_counter_accept_contract_with_evidence[\s\S]*to authenticated/i);
});

test("database migration versions are unique", () => {
  const names = readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter(name => name.endsWith(".sql"));
  const versions = names.map(name => /^(\d{12})_/.exec(name)?.[1]).filter(Boolean);
  const duplicates = versions.filter((version, index) => versions.indexOf(version) !== index);
  assert.deepEqual([...new Set(duplicates)], []);
});
