import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import ts from "typescript";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const reservePdf = async () => ({ status: "ready", release: async () => {} });
function load(path, overrides) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => overrides[name] ?? require(name), module, module.exports);
  return module.exports;
}

const contractIdentity = load("../src/lib/identity/contract-capture.ts", {
  "server-only": {},
  "@/lib/identity/capture": load("../src/lib/identity/capture.ts", {}),
});

function setup({ acceptResult = { data: "accepted" }, throwOnAccept = false, persistAfterThrow = false, contractStatus = "pending", entryResult = "created", leaseStatus = "ready", needsRecentAuth = false } = {}) {
  const calls = [];
  const uploads = [];
  const removals = [];
  const entryIssues = [];
  let persisted = false;
  let acceptedPath = null;
  const contract = { body: "Contrato de teste.", sha256: "a".repeat(64), version: 3, status: contractStatus, accepted_at: contractStatus === "accepted" ? "2026-11-22T12:00:00.000Z" : null, needs_recent_auth: needsRecentAuth };
  const api = load("../src/app/api/cliente/aceite/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/customer/session": { customerToken: async () => "customer-session" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({
      from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: persisted ? { status: "accepted", accepted_pdf_path: acceptedPath } : { status: "pending", accepted_pdf_path: null }, error: null }) }),
      rpc: async (name, args) => { calls.push({ name, args }); if (name === "customer_contract") return { data: contract }; if (persistAfterThrow) { persisted = true; acceptedPath = args.p_pdf_path; } if (throwOnAccept) throw new Error("RPC unavailable"); return acceptResult; },
      storage: { from: () => ({ upload: async (path, bytes, options) => { uploads.push({ path, bytes, options }); return { error: null }; }, remove: async paths => { removals.push(...paths); return { error: null }; } }) },
    }) },
    "@/lib/contracts/pdf": {
      reserveContractPdf: async () => ({ status: leaseStatus, release: async () => {} }),
      contractPdfResponse: value => new Response(JSON.stringify(value.body + value.accepted_at + value.accepted_name)), discardContractPdf: remove => remove(),
      contractRejected: (result) => ["consent_required", "invalid_evidence", "invalid_link", "invalid_session", "no_contract", "already_accepted", "recent_auth_required", "text_changed", "name_mismatch", "not_found", "not_verified"].includes(result), reconcileContractPdfAcceptance: async (_admin, _saleId, path, remove, rejected) => { if (persisted && acceptedPath === path) return true; if (rejected) await remove(); return false; },
    },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
    "@/lib/bank/entry-charge": { issueEntryCharge: async (_admin, saleId) => { entryIssues.push(saleId); return entryResult; } },
  });
  return { calls, uploads, removals, entryIssues, post: (accepted, sha256 = "a".repeat(64)) => api.POST(new Request("https://example.test/api/cliente/aceite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sale_id: "123e4567-e89b-12d3-a456-426614174000", full_name: "Cliente QA", sha256, ...(accepted === undefined ? {} : { accepted }) }) })) };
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
  assert.deepEqual(await response.json(), { result: "accepted", entry_charge: "created" });
  assert.equal(s.calls.length, 2);
  assert.equal(s.calls[0].name, "customer_contract");
  assert.equal(s.calls[1].name, "customer_accept_contract_with_evidence");
  assert.deepEqual(s.entryIssues, ["123e4567-e89b-12d3-a456-426614174000"]);
  assert.match(s.calls[1].args.p_pdf_sha256, /^[0-9a-f]{64}$/);
  assert.match(s.calls[1].args.p_pdf_path, /^123e4567-e89b-12d3-a456-426614174000\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(s.uploads[0].path, s.calls[1].args.p_pdf_path);
  assert.equal(createHash("sha256").update(s.uploads[0].bytes).digest("hex"), s.calls[1].args.p_pdf_sha256);
  assert.equal(s.uploads[0].options.metadata.sha256, s.calls[1].args.p_pdf_sha256);
  assert.equal(s.calls[1].args.p_accepted_at, new Date(s.calls[1].args.p_accepted_at).toISOString());
});

test("customer contract API treats a retry after committed acceptance as success", async () => {
  const s = setup({ contractStatus: "accepted" });
  const response = await s.post(true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: "accepted", entry_charge: "created" });
  assert.deepEqual(s.calls.map(call => call.name), ["customer_contract"]);
  assert.deepEqual(s.uploads, []);
  assert.deepEqual(s.entryIssues, ["123e4567-e89b-12d3-a456-426614174000"]);
});

test("an old customer session must be confirmed before generating a PDF or registering consent", async () => {
  const s = setup({ needsRecentAuth: true });
  const response = await s.post(true);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { result: "recent_auth_required" });
  assert.deepEqual(s.calls.map(call => call.name), ["customer_contract"]);
  assert.deepEqual(s.uploads, []);
  assert.deepEqual(s.entryIssues, []);
});

test("customer consent reuses an acceptance that committed between lookup and PDF reservation", async () => {
  const s = setup({ leaseStatus: "accepted" });
  assert.equal((await (await s.post(true)).json()).result, "accepted");
  assert.equal(s.uploads.length, 0);
  assert.deepEqual(s.calls.map(call => call.name), ["customer_contract"]);
});

test("customer consent does not generate a second PDF while an acceptance is processing", async () => {
  const s = setup({ leaseStatus: "processing" });
  const response = await s.post(true);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).result, "processing");
  assert.equal(s.uploads.length, 0);
});

for (const entryResult of ["failed", "uncertain", "not_configured"]) test(`customer contract keeps acceptance and reports an entry marked ${entryResult}`, async () => {
  const s = setup({ entryResult });
  const response = await s.post(true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: "accepted", entry_charge: entryResult });
  assert.deepEqual(s.removals, []);
});

test("customer contract API keeps the uploaded PDF when the acceptance RPC fails, since the write may still commit", async () => {
  const s = setup({ acceptResult: { data: null, error: { message: "database unavailable" } } });
  const response = await s.post(true);
  assert.equal(response.status, 503);
  assert.deepEqual(s.removals, []);
});

test("customer contract API preserves the original PDF when acceptance committed but its response was lost", async () => {
  const s = setup({ throwOnAccept: true, persistAfterThrow: true });
  const response = await s.post(true);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: "accepted", entry_charge: "created" });
  assert.deepEqual(s.removals, []);
  assert.deepEqual(s.entryIssues, ["123e4567-e89b-12d3-a456-426614174000"]);
  assert.equal(s.uploads[0].path, s.calls[1].args.p_pdf_path);
});

test("customer acceptance refuses a changed contract before computing evidence", async () => {
  const s = setup();
  const response = await s.post(true, "b".repeat(64));
  assert.equal(response.status, 409);
  assert.deepEqual(s.calls.map(call => call.name), ["customer_contract"]);
});

test("public portal acceptance hashes the final named PDF and sends its evidence to the server RPC", async () => {
  const calls = [];
  const entryIssues = [];
  const contract = { sale_id: "123e4567-e89b-12d3-a456-426614174000", body: "Contrato do portal.", sha256: "c".repeat(64), version: 4, status: "pending", accepted_at: null };
  const api = load("../src/app/api/contratos/aceite/route.ts", {
    "@/lib/identity/contract-capture": contractIdentity,
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push({ name, args }); return name === "portal_contract" ? { data: contract } : { data: "accepted" }; }, storage: { from: () => ({ upload: async (path, bytes, options) => { calls.push({ name: "upload", path, bytes, options }); return { error: null }; }, remove: async () => ({ error: null }) }) } }) },
    "@/lib/contracts/pdf": { reserveContractPdf: reservePdf, contractPdfResponse: value => new Response(`${value.body}|${value.accepted_at}|${value.accepted_name}`), discardContractPdf: remove => remove(), contractRejected: (result) => ["consent_required", "invalid_evidence", "invalid_link", "invalid_session", "no_contract", "already_accepted", "recent_auth_required", "text_changed", "name_mismatch", "not_found", "not_verified"].includes(result), reconcileContractPdfAcceptance: async (_admin, _saleId, _path, remove, rejected) => { if (rejected) await remove(); return false; } },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
    "@/lib/bank/entry-charge": { issueEntryCharge: async (_admin, saleId) => { entryIssues.push(saleId); return "created"; } },
  });
  const response = await api.POST(new Request("https://example.test/api/contratos/aceite", { method: "POST", headers: { "content-type": "application/json", "user-agent": "QA" }, body: JSON.stringify({ token: "A".repeat(43), full_name: "Cliente QA", sha256: contract.sha256, accepted: true }) }));
  const result = await response.json();
  assert.equal(result.result, "accepted");
  assert.deepEqual(entryIssues, [contract.sale_id]);
  assert.deepEqual(calls.map(call => call.name), ["portal_contract", "upload", "portal_accept_contract_with_evidence"]);
  const evidence = calls[2].args;
  assert.equal(evidence.p_pdf_sha256, createHash("sha256").update(`Contrato do portal.|${evidence.p_accepted_at}|Cliente QA`).digest("hex"));
  assert.equal(evidence.p_user_agent, "QA");
  assert.match(evidence.p_pdf_path, /^123e4567-e89b-12d3-a456-426614174000\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(calls[1].path, evidence.p_pdf_path);
  assert.equal(calls[1].options.metadata.sha256, evidence.p_pdf_sha256);
});

test("public portal treats a retry after committed acceptance as success", async () => {
  const calls = [];
  const saleId = "123e4567-e89b-12d3-a456-426614174000";
  const entryIssues = [];
  const contract = { sale_id: saleId, body: "Contrato do portal.", sha256: "c".repeat(64), version: 4, status: "accepted", accepted_at: "2026-11-22T12:00:00.000Z" };
  const api = load("../src/app/api/contratos/aceite/route.ts", {
    "@/lib/identity/contract-capture": contractIdentity,
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async name => { calls.push(name); return { data: contract }; }, storage: { from: () => ({ upload: async () => { throw new Error("already accepted must not upload a second PDF"); } }) } }) },
    "@/lib/contracts/pdf": { contractPdfResponse: () => { throw new Error("already accepted must not regenerate the PDF"); }, contractRejected: (result) => ["consent_required", "invalid_evidence", "invalid_link", "invalid_session", "no_contract", "already_accepted", "recent_auth_required", "text_changed", "name_mismatch", "not_found", "not_verified"].includes(result), reconcileContractPdfAcceptance: async () => false },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
    "@/lib/bank/entry-charge": { issueEntryCharge: async (_admin, id) => { entryIssues.push(id); return "created"; } },
  });
  const response = await api.POST(new Request("https://example.test/api/contratos/aceite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "A".repeat(43), full_name: "Cliente QA", sha256: contract.sha256, accepted: true }) }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { result: "accepted", entry_charge: "created" });
  assert.deepEqual(calls, ["portal_contract"]);
  assert.deepEqual(entryIssues, [saleId]);
});

test("public portal keeps the uploaded PDF when its acceptance RPC fails", async () => {
  const calls = [];
  const removals = [];
  const contract = { sale_id: "123e4567-e89b-12d3-a456-426614174000", body: "Contrato do portal.", sha256: "c".repeat(64), version: 4, status: "pending", accepted_at: null };
  const api = load("../src/app/api/contratos/aceite/route.ts", {
    "@/lib/identity/contract-capture": contractIdentity,
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push({ name, args }); return name === "portal_contract" ? { data: contract } : { data: null, error: { message: "database unavailable" } }; }, storage: { from: () => ({ upload: async (path, bytes) => { calls.push({ name: "upload", path, bytes }); return { error: null }; }, remove: async paths => { removals.push(...paths); return { error: null }; } }) } }) },
    "@/lib/contracts/pdf": { reserveContractPdf: reservePdf, contractPdfResponse: value => new Response(value.body), discardContractPdf: remove => remove(), contractRejected: (result) => ["consent_required", "invalid_evidence", "invalid_link", "invalid_session", "no_contract", "already_accepted", "recent_auth_required", "text_changed", "name_mismatch", "not_found", "not_verified"].includes(result), reconcileContractPdfAcceptance: async (_admin, _saleId, _path, remove, rejected) => { if (rejected) await remove(); return false; } },
    "@/lib/http/bounded-body": { BodyTooLargeError: class extends Error {}, readBoundedJson: request => request.json() },
    "@/lib/bank/entry-charge": { issueEntryCharge: async () => "created" },
  });
  const response = await api.POST(new Request("https://example.test/api/contratos/aceite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "A".repeat(43), full_name: "Cliente QA", sha256: contract.sha256, accepted: true }) }));
  assert.equal(response.status, 503);
  assert.ok(calls.some(call => call.name === "upload"));
  assert.deepEqual(removals, []);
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

test("ambiguous contract acceptance keeps evidence unless read-back confirms it is unused", async () => {
  const { reconcileContractPdfAcceptance } = load("../src/lib/contracts/pdf.ts", {
    "server-only": {}, "@/lib/supabase/admin": { createSupabaseAdminClient: () => null },
    "@/lib/pdf": { textPdf: () => new Uint8Array() }, "@/lib/logger": { logger: { warn: () => {} } },
  });
  let row = { status: "accepted", accepted_pdf_path: "sale/pdf.pdf" }, error = null, removed = 0;
  const admin = { from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: row, error }) }) };
  const remove = async () => { removed++; return { error: null }; };
  assert.equal(await reconcileContractPdfAcceptance(admin, "sale", "sale/pdf.pdf", remove), true);
  assert.equal(removed, 0);
  row = { status: "pending", accepted_pdf_path: null };
  // After an RPC error the write may still commit: a pending read-back keeps the PDF.
  assert.equal(await reconcileContractPdfAcceptance(admin, "sale", "sale/pdf.pdf", remove), false);
  assert.equal(removed, 0);
  // Only an explicit business rejection with the PDF unused removes it.
  assert.equal(await reconcileContractPdfAcceptance(admin, "sale", "sale/pdf.pdf", remove, true), false);
  assert.equal(removed, 1);
  error = { code: "XX000" };
  assert.equal(await reconcileContractPdfAcceptance(admin, "sale", "sale/pdf.pdf", remove, true), null);
  assert.equal(removed, 1);
});

test("only explicit acceptance rejections allow discarding the uploaded PDF", async () => {
  const { contractRejected } = load("../src/lib/contracts/pdf.ts", {
    "server-only": {}, "@/lib/supabase/admin": { createSupabaseAdminClient: () => null },
    "@/lib/pdf": { textPdf: () => new Uint8Array() }, "@/lib/logger": { logger: { warn: () => {} } },
  });
  for (const result of ["text_changed", "name_mismatch", "already_accepted", "recent_auth_required"]) assert.equal(contractRejected(result), true, result);
  for (const result of ["accepted", "unknown_result", null, undefined, { result: "text_changed" }]) assert.equal(contractRejected(result), false, String(result));
});

test("store counter keeps the uploaded PDF when its acceptance RPC fails", async () => {
  const removals = [];
  const contract = { body: "Contrato da loja.", body_sha256: "a".repeat(64), template_version: 3, status: "pending" };
  const client = {
    rpc: (name) => name === "read_audited_sale_contract"
      ? { maybeSingle: async () => ({ data: contract, error: null }) }
      : Promise.resolve({ data: null, error: { message: "database unavailable" } }),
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
    "@/lib/contracts/pdf": { reserveContractPdf: reservePdf, contractPdfResponse: value => {
      assert.equal(value.status, "accepted");
      return new Response("pdf", { headers: { "X-Contract-PDF-SHA256": "b".repeat(64) } });
    }, contractRejected: (result) => ["consent_required", "invalid_evidence", "invalid_link", "invalid_session", "no_contract", "already_accepted", "recent_auth_required", "text_changed", "name_mismatch", "not_found", "not_verified"].includes(result), reconcileContractPdfAcceptance: async (_admin, _saleId, _path, remove, rejected) => { if (rejected) await remove(); return false; } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/bank/sale-cancellation": { cancelSaleCharges: async () => true },
    "@/lib/bank/entry-charge": { issueEntryCharge: async () => "created" },
  });
  const form = new FormData();
  form.set("sale_id", "123e4567-e89b-12d3-a456-426614174000");
  form.set("agree", "yes");
  form.set("full_name", "Cliente QA");
  form.set("sha256", contract.body_sha256);
  const result = await counterAcceptContract({}, form);
  assert.match(result.message, /registrar o aceite/);
  assert.deepEqual(removals, []);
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

test("acceptance routes reject null, array and non-string bodies before reading them", () => {
  const customer = readSource(new URL("../src/app/api/cliente/aceite/route.ts", import.meta.url));
  const portal = readSource(new URL("../src/app/api/contratos/aceite/route.ts", import.meta.url));
  for (const source of [customer, portal]) assert.ok(source.indexOf("Array.isArray(body)") < source.indexOf("body.accepted !== true"));
  assert.match(customer, /typeof body\.sale_id !== "string"/);
  assert.match(portal, /typeof body\.token !== "string" \|\| typeof body\.sha256 !== "string" \|\| typeof body\.full_name !== "string"/);
});
