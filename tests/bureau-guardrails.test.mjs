import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8"); // raw: compiled

class MockBureauError extends Error {
  constructor(code, status = 0) { super(code); this.code = code; this.status = status; }
}

function loadSubmitter({ row, claim, claimError = null, providerError = null, attachError = null, finishError = null, markError = null }) {
  const calls = [];
  const admin = {
    from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: row, error: null }) }),
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "claim_bureau_consultation_submission") return { data: await claim(), error: claimError };
      if (name === "attach_consultation_provider") return { data: null, error: attachError };
      if (name === "finish_consultation") return { data: null, error: finishError };
      if (name === "mark_bureau_submission_uncertain") return { data: true, error: markError };
      return { data: null, error: null };
    },
  };
  const modules = {
    "server-only": {},
    "@/lib/bureau/ecredpro": {
      BureauError: MockBureauError,
      bureauConfigured: () => true,
      createBureauConsultation: async () => {
        calls.push({ name: "provider" });
        if (providerError) throw providerError;
        return { id: "provider-1", sandbox: false };
      },
      getBureauConsultation: async () => null,
      listBureauItems: async () => [],
    },
    "@/lib/bureau/items": { bureauStorePrice: (price) => price },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/preview/client": { isPreviewMode: async () => false },
  };
  const source = read("src/lib/bureau/run.ts");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const loaded = { exports: {} };
  const localRequire = (name) => {
    if (!(name in modules)) throw new Error(`Unexpected import in bureau runner test: ${name}`);
    return modules[name];
  };
  new Function("exports", "require", "module", "__filename", "__dirname", outputText)(loaded.exports, localRequire, loaded, "run.ts", process.cwd());
  return { submitConsultation: loaded.exports.submitConsultation, refreshConsultation: loaded.exports.refreshConsultation, calls, admin, BureauError: MockBureauError };
}

const pending = (values = {}) => ({
  id: "11111111-1111-4111-8111-111111111111", document: "52998224725", cep: null, provider_request_started_at: null,
  items: ["cpf_receita"], status: "processando", provider_id: null, reused_from: null, ...values,
});

test("parallel submits send one provider request only after the database grants the claim", async () => {
  let claimed = false;
  const runner = loadSubmitter({ row: pending(), claim: async () => {
    if (claimed) return false;
    claimed = true;
    return true;
  } });
  const results = await Promise.all([
    runner.submitConsultation(pending().id),
    runner.submitConsultation(pending().id),
  ]);
  assert.deepEqual(results, [{ ok: true }, { ok: true }]);
  assert.equal(runner.calls.filter((call) => call.name === "claim_bureau_consultation_submission").length, 2);
  assert.equal(runner.calls.filter((call) => call.name === "provider").length, 1);
  assert.ok(runner.calls.findIndex((call) => call.name === "claim_bureau_consultation_submission") < runner.calls.findIndex((call) => call.name === "provider"));
});

test("a cached result skips both the claim and the provider", async () => {
  const runner = loadSubmitter({ row: pending({ status: "concluido", reused_from: "22222222-2222-4222-8222-222222222222" }), claim: async () => true });
  assert.deepEqual(await runner.submitConsultation(pending().id), { ok: true });
  assert.equal(runner.calls.length, 0);
});

test("claim failure fails closed before contacting the provider", async () => {
  const runner = loadSubmitter({ row: pending(), claim: async () => null, claimError: { message: "database unavailable" } });
  assert.deepEqual(await runner.submitConsultation(pending().id), { ok: false, code: "claim_failed" });
  assert.equal(runner.calls.filter((call) => call.name === "provider").length, 0);
});

test("operator application pull requires the nonce and every rendered form sends one", () => {
  const action = read("src/app/actions/bureau.ts");
  const form = read("src/components/bureau/operator-pull-form.tsx");
  const card = read("src/components/operator/bureau-card.tsx");
  const pullAction = action.slice(action.indexOf("export async function pullOperatorConsultation"), action.indexOf("export async function runOperatorFreeConsultation"));
  assert.match(pullAction, /if\s*\(!requestNonce\.success\)\s*redirect/);
  assert.doesNotMatch(pullAction, /requestNonce\.success\s*\?/);
  assert.match(pullAction, /context\.client\.rpc\("start_operator_consultation"[\s\S]{0,260}p_request_nonce:\s*requestNonce\.data/);
  assert.match(form, /name="request_nonce"\s+value=\{requestNonce\}/);
  assert.match(card, /randomUUID\(\)/);
  assert.match(card, /name="request_nonce"\s+value=\{deepRequestNonce\}/);
});

test("provider attach failure preserves the known provider id and never refunds an ambiguous request", async () => {
  const runner = loadSubmitter({ row: pending(), claim: async () => true, attachError: { code: "database unavailable" } });
  assert.deepEqual(await runner.submitConsultation(pending().id), { ok: false, code: "submission_uncertain" });
  assert.equal(runner.calls.some((call) => call.name === "finish_consultation"), false);
  const marker = runner.calls.find((call) => call.name === "mark_bureau_submission_uncertain");
  assert.equal(marker?.args.p_id, pending().id);
  assert.equal(marker?.args.p_provider_id, "provider-1");
  assert.equal(runner.calls.filter((call) => call.name === "provider").length, 1);
});

test("network failure preserves the charge for reconciliation instead of refunding an unknown provider outcome", async () => {
  const runner = loadSubmitter({ row: pending(), claim: async () => true, providerError: new Error("network timeout") });
  assert.deepEqual(await runner.submitConsultation(pending().id), { ok: false, code: "submission_uncertain" });
  assert.equal(runner.calls.some((call) => call.name === "finish_consultation"), false);
  assert.equal(runner.calls.find((call) => call.name === "mark_bureau_submission_uncertain")?.args.p_provider_id, null);
});

test("a definitive provider rejection still refunds through the normal failed-consultation path", async () => {
  const runner = loadSubmitter({ row: pending(), claim: async () => true, providerError: new MockBureauError("http_401", 401) });
  assert.deepEqual(await runner.submitConsultation(pending().id), { ok: false, code: "http_401" });
  assert.equal(runner.calls.find((call) => call.name === "finish_consultation")?.args.p_status, "erro");
});

test("cron recovery keeps a request without provider id open for reconciliation, without refund", async () => {
  const row = pending({
    created_at: new Date().toISOString(),
    provider_request_started_at: new Date(Date.now() - 121_000).toISOString(),
  });
  const runner = loadSubmitter({ row, claim: async () => false });
  assert.equal(await runner.refreshConsultation(runner.admin, row), "processando");
  assert.equal(runner.calls.some((call) => call.name === "finish_consultation"), false);
  assert.equal(runner.calls.some((call) => call.name === "mark_bureau_submission_uncertain"), true);
});

test("bureau result pages, embedded cards and PDF route audit before reading or returning results", () => {
  const page = read("src/app/operador/consultas/[id]/page.tsx");
  const route = read("src/app/api/consultas/[id]/pdf/route.ts");
  const storePage = read("src/app/loja/consultas/[id]/page.tsx");
  const card = read("src/components/operator/bureau-card.tsx");
  assert.ok(page.indexOf('"get_bureau_consultation_result"') >= 0 && page.indexOf('"get_bureau_consultation_result"') < page.indexOf('from("bureau_consultations")'));
  assert.ok(route.indexOf('"audit_bureau_consultation_access_v2"') >= 0 && route.indexOf('"audit_bureau_consultation_access_v2"') < route.indexOf('from("bureau_consultations")'));
  assert.match(route, /p_access_type:\s*"pdf_download"/);
  assert.ok(storePage.indexOf('"get_bureau_consultation_result"') >= 0 && storePage.indexOf('"get_bureau_consultation_result"') < storePage.indexOf('from("bureau_consultations")'));
  assert.ok(card.includes('"get_bureau_consultation_result"'));
  assert.doesNotMatch(card, /select\([^\n]*results/);
  assert.doesNotMatch(page, /select\([^\n]*results/);
  assert.doesNotMatch(storePage, /select\([^\n]*results/);
  assert.match(route, /if\s*\(auditError\)[\s\S]{0,220}status:\s*auditError\.code[\s\S]{0,80}\? 404 : 503/);
});

test("ambiguous bureau submissions retain the debit and expose an admin reconciliation path", () => {
  const migration = read("supabase/migrations/202611230262_bureau_submission_reconciliation.sql");
  const page = read("src/app/operador/consultas/[id]/page.tsx");
  const action = read("src/app/actions/bureau.ts");
  assert.match(migration, /error_code = 'provider_submission_uncertain'[\s\S]{0,220}status = 'processando'/);
  assert.match(migration, /resolve_bureau_submission_uncertain[\s\S]{0,600}private\.operator_can\('admin'\)/);
  assert.match(migration, /confirmed_not_submitted[\s\S]{0,420}private\.store_credit_move/);
  assert.match(action, /operatorContext\("admin"\)[\s\S]*?resolve_bureau_submission_uncertain/);
  assert.match(page, /provider_submission_uncertain[\s\S]*?resolveBureauSubmission/);
});

test("bureau results are unavailable to direct PostgREST selects and delivered only by the audited RPC", () => {
  const migration = read("supabase/migrations/202611230262_bureau_submission_reconciliation.sql");
  assert.match(migration, /revoke select on public\.bureau_consultations from authenticated/i);
  assert.match(migration, /grant select\s*\([\s\S]*?provider_request_started_at[\s\S]*?\) on public\.bureau_consultations to authenticated/i);
  assert.match(migration, /create function public\.get_bureau_consultation_result[\s\S]*?audit_bureau_consultation_access_v2[\s\S]*?select results, status/i);
});
