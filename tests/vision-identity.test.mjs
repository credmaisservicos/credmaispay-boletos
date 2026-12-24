import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import ts from "typescript";
import { loadTs } from "./_ts-module.mjs";
import { storeCan } from "../src/lib/store/permissions.ts";
import { readSource } from "./_source.mjs";

const capture = loadTs("src/lib/identity/capture.ts");
const token = capture.newCaptureToken().token;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

const verdict = (overall, extra = {}) => ({
  ok: true,
  value: { overall, match: { state: overall === "verified" ? "compatible" : "inconclusive", cosine: 0.5 }, quality: { state: "ok", usable_frames: 3, document: { state: "ok", reasons: [] }, frames: [] }, antispoof: { state: "no_signal", scores: [0.9], note: "x" }, engine: "yunet/sface/minifasnet", ms: 5, ...extra },
});

function setup({ claim, claimError = null, info = { state: "open" }, originLimit = "ok", compare = verdict("verified"), auditError = null, finishError = null, finishThrows = false, releaseError = null, leaseError = null, leaseGranted = true, download = JPEG } = {}) {
  const calls = [];
  const warnings = [];
  const admin = {
    rpc: async (name, args) => {
      calls.push({ rpc: name, args });
      if (name === "identity_capture_info") return { data: typeof info === "function" ? info() : info, error: null };
      if (name === "claim_identity_capture") return { data: claim ?? { id: "chk", attempts: 1, application_id: "app", store_id: "st", document_id: "doc", document_path: "st/app/rg.jpg" }, error: claimError };
      if (name === "renew_identity_capture_lease") return { data: leaseGranted, error: leaseError };
      if (name === "finish_identity_capture") {
        if (finishThrows) throw Object.assign(new Error("database unavailable"), { code: "08006" });
        return { data: null, error: finishError };
      }
      if (name === "release_identity_capture") return { data: null, error: releaseError };
      return { data: null, error: null };
    },
    from: (table) => ({ insert: async (row) => { calls.push({ insert: table, row }); return { error: table === "audit_events" ? auditError : null }; } }),
    storage: { from: () => ({
      download: async (path) => { calls.push({ download: path }); return { data: download && { arrayBuffer: async () => download.buffer }, error: null }; },
      upload: async (path) => { calls.push({ upload: path }); return { error: null }; },
      remove: async (paths) => { calls.push({ remove: paths }); return { error: null }; },
    }) },
  };
  const route = loadTs("src/app/api/identidade/[token]/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/http/bounded-body": { readBoundedFormData: async request => { calls.push({ bodyRead: true }); return request.formData(); }, BodyTooLargeError: class extends Error {} },
    "@/lib/logger": { logger: { warn: (...args) => warnings.push(args) } },
    "@/lib/identity/continuation": { identityContractHref: async () => null },
    "@/lib/identity/capture": capture,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/customer/request-origin": { checkCustomerRequestOrigin: async (_admin, _request, scope) => { calls.push({ origin: scope }); return originLimit; } },
    "@/lib/vision/client": { VISION_COMPARE_TIMEOUT_MS: 130_000, visionCompare: async (doc, frames) => { calls.push({ compare: frames.length, docBytes: doc.length }); return typeof compare === "function" ? compare() : compare; } },
  });
  const post = (fields, urlToken = token) => {
    const form = new FormData();
    for (const [key, value] of fields) form.append(key, value);
    return route.POST(new Request("https://app.test/api/identidade/x", { method: "POST", body: form }), { params: Promise.resolve({ token: urlToken }) });
  };
  return { calls, warnings, post };
}
const frame = (bytes = JPEG) => ["frame", new File([bytes], "f.jpg", { type: "image/jpeg" })];
const good = [["consent", "yes"], frame(), frame(), frame()];
const names = (calls) => calls.map((c) => c.rpc ?? (c.insert && `insert:${c.insert}`) ?? (c.upload && "upload") ?? (c.download && "download") ?? (c.compare && "compare") ?? (c.origin && `origin:${c.origin}`) ?? (c.bodyRead && "body"));

async function renderCapturePage(info) {
  const source = readSource(new URL("../src/app/identidade/[token]/page.tsx", import.meta.url));
  const { outputText } = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const module = { exports: {} };
  const overrides = {
    "react/jsx-runtime": jsxRuntime,
    "next/server": { connection: async () => {} },
    "@/lib/identity/capture": capture,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async () => ({ data: info }) }) },
    "@/components/auto-refresh": { AutoRefresh: ({ forSeconds }) => jsxRuntime.jsx("span", { "data-refresh-seconds": forSeconds }) },
    "@/components/retry-button": { RetryButton: ({ label }) => jsxRuntime.jsx("button", { type: "button", children: label }) },
    "@/components/ui": { ErrorNote: ({ children }) => jsxRuntime.jsx("p", { role: "alert", children }) },
    "./capture-form": { CaptureForm: () => jsxRuntime.jsx("input", { type: "checkbox", "aria-label": "Autorizar captura" }) },
  };
  new Function("require", "module", "exports", outputText)(name => overrides[name], module, module.exports);
  return renderToStaticMarkup(await module.exports.default({ params: Promise.resolve({ token }) }));
}

test("página ocupada oferece atualizar o mesmo link e só mostra a captura quando ele reabre", async () => {
  const info = { state: "processing", store_name: "Loja sintética" };
  const pending = await renderCapturePage(info);
  assert.match(pending, /data-refresh-seconds="30"/);
  assert.match(pending, />Atualizar situação<\/button>/);
  assert.doesNotMatch(pending, /Autorizar captura|Peça outro|Loja sintética/);

  info.state = "open";
  assert.match(await renderCapturePage(info), /Autorizar captura/);

  info.state = "closed";
  const closed = await renderCapturePage(info);
  assert.match(closed, /Peça outro/);
  assert.doesNotMatch(closed, /Autorizar captura|Atualizar situação/);
});

test("a captura avisa antes de cada foto e libera a câmera antes de enviar", async () => {
  const filename = new URL("../src/app/identidade/[token]/capture-form.tsx", import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const states = [true, false, true, "camera", 0, null, ""];
  const refs = [];
  const steps = [];
  let stateIndex = 0;
  let sendPhotos;
  const jsx = (type, props) => {
    if (type === "button" && props.children === "Tirar e enviar 3 fotos") sendPhotos = props.onClick;
    return { type, props };
  };
  const react = {
    useRef(current) { const ref = { current }; refs.push(ref); return ref; },
    useEffect(mount) { mount(); },
    useState() { const index = stateIndex++; return [states[index], (value) => { states[index] = value; }]; },
  };
  const browser = { speechSynthesis: { cancel() {}, speak(prompt) { steps.push(prompt.text); } } };
  const document = { createElement: () => ({ getContext: () => ({ drawImage: () => steps.push("captura") }), toBlob: (done) => done(new Blob([JPEG], { type: "image/jpeg" })) }) };
  const send = async (_url, { body }) => {
    assert.equal(body.getAll("frame").length, 3);
    steps.push("envio");
    return Response.json({ ok: true });
  };
  new Function("require", "module", "exports", "window", "document", "setTimeout", "fetch", "SpeechSynthesisUtterance", outputText)(
    name => name === "react" ? react : name === "react/jsx-runtime" ? { jsx, jsxs: jsx } : {}, module, module.exports,
    browser, document, (done) => done(), send, class { constructor(text) { this.text = text; } },
  );
  module.exports.CaptureForm({ token });
  refs[0].current = { videoWidth: 640, videoHeight: 480 };
  refs[1].current = { getTracks: () => [{ stop: () => steps.push("câmera desligada") }] };
  await sendPhotos();
  assert.deepEqual(steps, [
    "Vamos tirar três fotos. Olhe para a câmera.", "Foto 1 de 3.", "captura", "Foto 2 de 3.", "captura",
    "Foto 3 de 3.", "captura", "câmera desligada", "Enviando as fotos.", "envio", "Fotos recebidas.",
  ]);
  assert.equal(states[3], "done");
});

test("a captura abre uma única câmera e termina o stream recebido depois de sair da página", async () => {
  const filename = new URL("../src/app/identidade/[token]/capture-form.tsx", import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  let finishCamera;
  let requests = 0;
  let stopped = 0;
  let unmount;
  const mediaDevices = { getUserMedia() { requests++; return new Promise((resolve) => { finishCamera = resolve; }); } };
  const react = { useRef: (current) => ({ current }), useEffect: (mount) => { unmount = mount(); }, useState: (value) => [value, () => {}] };
  new Function("require", "module", "exports", "navigator", "requestAnimationFrame", outputText)(
    (name) => name === "react" ? react : jsxRuntime, module, module.exports, { mediaDevices }, () => {},
  );
  const rendered = module.exports.CaptureForm({ token });
  const open = rendered.props.children.find((child) => child?.props?.children === "Abrir a câmera").props.onClick;
  const pending = open();
  const duplicate = open();
  assert.equal(requests, 1);
  unmount();
  finishCamera({ getTracks: () => [{ stop: () => { stopped++; } }] });
  await Promise.all([pending, duplicate]);
  assert.equal(stopped, 1);
});

test("identity capture checks its origin budget before reading a multipart body", async () => {
  const s = setup({ originLimit: "too_many" });
  const response = await s.post(good);
  assert.equal(response.status, 429);
  assert.deepEqual(names(s.calls), ["origin:identity_capture"]);
});

test("closed or forged capture token is rejected before reading the multipart body", async () => {
  const s = setup({ info: null });
  const response = await s.post(good);
  assert.equal(response.status, 410);
  assert.deepEqual(names(s.calls), ["origin:identity_capture", "identity_capture_info"]);
});

test("envio em andamento bloqueia o corpo e permite tentar de novo após a reabertura", async () => {
  const info = { state: "processing" };
  const s = setup({ info });
  const pending = await s.post(good);
  assert.equal(pending.status, 409);
  assert.deepEqual(await pending.json(), { error: "busy" });
  assert.equal(pending.headers.get("cache-control"), "no-store");
  assert.deepEqual(names(s.calls), ["origin:identity_capture", "identity_capture_info"]);

  info.state = "open";
  const retried = await s.post(good);
  assert.equal(retried.status, 200);
  assert.deepEqual(await retried.json(), { ok: true });
});

test("o POST fica ocupado se outra tentativa assumir o link entre a consulta e a reserva", async () => {
  for (const state of ["processing", "open"]) {
    const states = [{ state: "open" }, { state }];
    const s = setup({ info: () => states.shift(), claim: { error: "closed" } });
    const response = await s.post(good);
    assert.equal(response.status, 409);
    assert.deepEqual(await response.json(), { error: "busy" });
    assert.deepEqual(names(s.calls), ["origin:identity_capture", "identity_capture_info", "body", "claim_identity_capture", "identity_capture_info"]);
  }
});

test("open capture token is checked before bounded multipart parsing and atomic claim", async () => {
  const s = setup();
  await s.post(good);
  const flow = names(s.calls);
  assert.ok(flow.indexOf("identity_capture_info") >= 0 && flow.indexOf("identity_capture_info") < flow.indexOf("body"));
  assert.ok(flow.indexOf("body") < flow.indexOf("claim_identity_capture"));
});

test("identity-link issuing RPC applies the application visibility helper", () => {
  const migration = readFileSync(new URL("../supabase/migrations/202611210218_identity_capture_security_hardening.sql", import.meta.url), "utf8");
  assert.match(migration, /private\.can_see_application\(p_application_id\)/i);
  assert.match(migration, /identity_capture/);
  assert.match(migration, /v_limit[\s\S]*identity_capture[\s\S]*10/);
});

test("failed finalization releases the capture for retry", async () => {
  const s = setup({ finishError: { code: "XX000" } });
  const response = await s.post(good);
  assert.equal(response.status, 503);
  assert.deepEqual(names(s.calls).slice(-2), ["finish_identity_capture", "release_identity_capture"]);
});

test("claim RPC failure is reported as unavailable, not as an expired link", async () => {
  const s = setup({ claimError: { code: "PGRST202" } });
  const response = await s.post(good);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "unavailable");
  assert.ok(!names(s.calls).includes("compare"));
});

test("lease renewal failure releases the current claim for retry", async () => {
  const s = setup({ leaseError: { code: "08006" } });
  assert.equal((await s.post(good)).status, 503);
  assert.deepEqual(names(s.calls).slice(-2), ["renew_identity_capture_lease", "release_identity_capture"]);
  assert.ok(!names(s.calls).includes("compare"));
});

test("network failure during finalization releases the current capture", async () => {
  const s = setup({ finishThrows: true });
  assert.equal((await s.post(good)).status, 503);
  assert.deepEqual(names(s.calls).slice(-2), ["finish_identity_capture", "release_identity_capture"]);
});

test("failed release is logged without capture or request data", async () => {
  const s = setup({ finishError: { code: "XX000" }, releaseError: { code: "08006", message: "secret detail" } });
  assert.equal((await s.post(good)).status, 503);
  assert.deepEqual(s.warnings.at(-1), [{ code: "08006" }, "identity capture release failed"]);
  assert.ok(!JSON.stringify(s.warnings).includes("chk"));
  assert.ok(!JSON.stringify(s.warnings).includes("secret"));
});

test("recovery lease follows Vision's real timeout plus margin", async () => {
  const s = setup();
  await s.post(good);
  assert.equal(s.calls.find((call) => call.rpc === "claim_identity_capture").args.p_lease_ms, 160_000);
  assert.equal(s.calls.find((call) => call.rpc === "renew_identity_capture_lease").args.p_attempt, 1);
  const flow = names(s.calls);
  assert.equal(flow.indexOf("renew_identity_capture_lease") + 1, flow.indexOf("compare"));
});

test("token malformado não toca no banco", async () => {
  const s = setup();
  assert.equal((await s.post(good, "curto")).status, 404);
  assert.deepEqual(s.calls, []);
});

test("link fechado entre a consulta e a reserva continua retornando 410 sem acessar o documento", async () => {
  const states = [{ state: "open" }, { state: "closed" }];
  const s = setup({ info: () => states.shift(), claim: { error: "closed" } });
  const response = await s.post(good);
  assert.equal(response.status, 410);
  assert.deepEqual(await response.json(), { error: "closed" });
  assert.deepEqual(names(s.calls), ["origin:identity_capture", "identity_capture_info", "body", "claim_identity_capture", "identity_capture_info"]);
});

test("sem consentimento a captura não passa (a decisão é do banco) e o worker não é chamado", async () => {
  const s = setup({ claim: { error: "consent_required" } });
  const r = await s.post([["consent", "no"], frame(), frame()]);
  assert.equal(r.status, 400);
  assert.equal(s.calls.find(call => call.rpc === "claim_identity_capture").args.p_consent, false);
  assert.ok(!names(s.calls).includes("compare"));
});

test("caminho feliz: veredito vem do worker, gravado pelo servidor; o cliente não vê o resultado", async () => {
  const s = setup();
  const r = await s.post(good);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(names(s.calls), ["origin:identity_capture", "identity_capture_info", "body", "claim_identity_capture", "insert:audit_events", "download", "upload", "upload", "upload", "upload", "insert:application_identity_artifacts", "renew_identity_capture_lease", "compare", "finish_identity_capture"]);
  const finish = s.calls.at(-1).args;
  assert.equal(finish.p_status, "verified");
  assert.deepEqual(Object.keys(finish.p_result).sort(), ["antispoof", "capture_source", "engine", "frames", "match", "ms", "quality"]);
  assert.equal(finish.p_result.capture_source, "unknown");
  assert.equal(s.calls.find((c) => c.compare).compare, 3);
});

test("capture records a declared camera or file source without changing the comparison", async () => {
  for (const source of ["camera", "upload", "unknown"]) {
    const s = setup({ compare: verdict("inconclusive") });
    const response = await s.post([...good, ["capture_source", source === "unknown" ? "other" : source]]);
    assert.equal(response.status, 200);
    assert.equal(s.calls.at(-1).args.p_result.capture_source, source);
    assert.equal(s.calls.at(-1).args.p_status, "inconclusive");
  }
});

test("o navegador não consegue informar aprovação: campos status/overall do formulário são ignorados", async () => {
  const s = setup({ compare: verdict("inconclusive") });
  await s.post([...good, ["status", "verified"], ["overall", "verified"], ["match", "compatible"]]);
  assert.equal(s.calls.at(-1).args.p_status, "inconclusive");
});

test("rosto diferente e inconclusivo seguem o que o worker devolveu", async () => {
  for (const overall of ["failed", "inconclusive"]) {
    const s = setup({ compare: verdict(overall) });
    await s.post(good);
    assert.equal(s.calls.at(-1).args.p_status, overall);
  }
});

test("quadro que não é imagem (HTML/executável com extensão .jpg) libera a captura e não chega ao worker", async () => {
  for (const bytes of [new TextEncoder().encode("<html><script>"), new Uint8Array([0x4d, 0x5a, 0x90, 0])]) {
    const s = setup();
    assert.equal((await s.post([["consent", "yes"], frame(), frame(bytes)])).status, 400);
    assert.equal(names(s.calls).at(-1), "release_identity_capture");
    assert.ok(!names(s.calls).includes("compare"));
  }
});

test("poucos quadros (uma foto isolada) não bastam", async () => {
  const s = setup();
  assert.equal((await s.post([["consent", "yes"], frame()])).status, 400);
  assert.equal(names(s.calls).at(-1), "release_identity_capture");
});

test("worker indisponível: mantém o link e o orçamento de tentativas, sem gravar resultado", async () => {
  for (const [reason, code] of [["ocupado", "busy"], ["indisponivel", "unavailable"], ["tempo_esgotado", "unavailable"], ["nao_configurado", "unavailable"], ["resposta_invalida", "unavailable"]]) {
    const s = setup({ compare: { ok: false, reason } });
    const r = await s.post(good);
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error, code);
    assert.equal(names(s.calls).at(-1), "release_identity_capture");
    assert.equal(s.calls.at(-1).args.p_refund_attempt, true);
    assert.ok(!names(s.calls).includes("finish_identity_capture"));
  }
});

test("worker recusa as imagens: resultado inconclusivo gravado (sem aprovar)", async () => {
  const s = setup({ compare: { ok: false, reason: "recusado" } });
const response = await s.post(good);
assert.equal(response.status, 422);
assert.equal((await response.json()).error, "inconclusive");
  const finish = s.calls.at(-1);
  assert.equal(finish.rpc, "finish_identity_capture");
  assert.equal(finish.args.p_status, "inconclusive");
});

test("sem auditoria do acesso ao documento não há leitura nem comparação", async () => {
  const s = setup({ auditError: { message: "x" } });
  assert.equal((await s.post(good)).status, 503);
  assert.ok(!names(s.calls).includes("download") && !names(s.calls).includes("compare"));
});

test("documento indisponível no armazenamento libera a captura", async () => {
  const s = setup({ download: null });
  assert.equal((await s.post(good)).status, 503);
  assert.equal(names(s.calls).at(-1), "release_identity_capture");
});

test("token: 256 bits, só o hash vai ao banco e dois tokens nunca coincidem", () => {
  const a = capture.newCaptureToken(), b = capture.newCaptureToken();
  assert.match(a.token, capture.CAPTURE_TOKEN_PATTERN);
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.equal(capture.hashCaptureToken(a.token), a.hash);
  assert.notEqual(a.token, b.token);
  assert.ok(!a.hash.includes(a.token));
});

// ---------------------------------------------------------------- client do worker
const zod = createRequire(import.meta.url)("zod");
const clientWith = (env, fetchImpl) => loadTs("src/lib/vision/client.ts", { zod, fetch: fetchImpl }, env);

const ENV = { VISION_URL: "http://vision:8080/", VISION_TOKEN: "t" };
const ocrBody = { pages: [{ page: 1, text: "x".repeat(300), chars: 300, confidence: 0.9, unreadable: 0, source: "ocr" }], total_pages: 1, truncated: false, timed_out: false, engine: "e", ms: 3 };

test("cliente: sem URL/token é 'nao_configurado' (nunca resultado simulado) e nem chama a rede", async () => {
  let called = false;
  const c = clientWith({}, async () => { called = true; });
  assert.deepEqual(await c.visionOcr(new Uint8Array([1])), { ok: false, reason: "nao_configurado" });
  assert.equal(called, false);
  assert.equal(c.visionConfigured(), false);
});

test("cliente: traduz 429/504/4xx/5xx/JSON inválido/rede e envia o token", async () => {
  const cases = [[401, {}, "indisponivel"], [404, {}, "indisponivel"], [411, {}, "indisponivel"], [429, {}, "ocupado"], [504, {}, "tempo_esgotado"], [422, {}, "recusado"], [500, {}, "indisponivel"], [200, { lixo: 1 }, "resposta_invalida"]];
  for (const [status, body, reason] of cases) {
    let seen;
    const c = clientWith(ENV, async (url, init) => { seen = { url, auth: init.headers.Authorization }; return new Response(JSON.stringify(body), { status }); });
    assert.deepEqual(await c.visionOcr(new Uint8Array([1])), { ok: false, reason });
    assert.equal(seen.url, "http://vision:8080/v1/ocr");
    assert.equal(seen.auth, "Bearer t");
  }
  const down = clientWith(ENV, async () => { throw new TypeError("fetch failed"); });
  assert.deepEqual(await down.visionOcr(new Uint8Array([1])), { ok: false, reason: "indisponivel" });
  const slow = clientWith(ENV, async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); });
  assert.deepEqual(await slow.visionOcr(new Uint8Array([1])), { ok: false, reason: "tempo_esgotado" });
});

test("cliente: resposta válida do OCR passa pelo esquema", async () => {
  const c = clientWith(ENV, async () => new Response(JSON.stringify(ocrBody)));
  const r = await c.visionOcr(new Uint8Array([1]));
  assert.equal(r.ok, true);
  assert.equal(c.ocrUsable(r.value), true);
});

test("cliente: o worker não pode declarar 'verified' fora do vocabulário nem estados inventados", async () => {
  const bad = { overall: "aprovado", match: { state: "compatible", cosine: 1 }, quality: { state: "ok", usable_frames: 3, document: { state: "ok", reasons: [] }, frames: [] }, antispoof: { state: "no_signal", scores: [], note: "" }, engine: "e", ms: 1 };
  const c = clientWith(ENV, async () => new Response(JSON.stringify(bad)));
  assert.deepEqual(await c.visionCompare(new Uint8Array([1]), [new Uint8Array([1]), new Uint8Array([2])]), { ok: false, reason: "resposta_invalida" });
});

test("versão dos limiares recebida do worker fica gravada no resultado", async () => {
  const compare = verdict("verified", { thresholds_version: "uniface-auraface-minifasnet-v1" });
  const client = clientWith(ENV, async () => Response.json(compare.value));
  const s = setup({ compare: () => client.visionCompare(JPEG, [JPEG, JPEG]) });
  assert.equal((await s.post(good)).status, 200);
  const finish = s.calls.find(({ rpc }) => rpc === "finish_identity_capture");
  assert.equal(finish.args.p_result.thresholds_version, "uniface-auraface-minifasnet-v1");
});

test("histórico do analista mantém a divergência anterior após um resultado compatível", () => {
  const file = new URL("../src/components/operator/identity-history.tsx", import.meta.url);
  const js = ts.transpileModule(readFileSync(file, "utf8"), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)((name) => name === "react/jsx-runtime" ? jsxRuntime : name === "lucide-react" ? { ScanFace: () => null } : { formatDateTime: (date) => date }, module, module.exports);
  const { IdentityHistory } = module.exports;
  const html = renderToStaticMarkup(IdentityHistory({ checks: [
    { id: "b", status: "verified", created_at: "2026-11-26", attempts: 1, unavailable_attempts: 0, result: {} },
    { id: "a", status: "failed", created_at: "2026-11-25", attempts: 2, unavailable_attempts: 1, result: { match: { state: "different", cosine: 0.12 }, quality: { state: "ok" }, antispoof: { state: "no_signal" } } },
  ] }));
  assert.match(html, /Rosto compatível/);
  assert.match(html, /Rosto divergente/);
  assert.match(html, /2 tentativas/);
  assert.match(html, /1 indisponibilidade/);
  assert.match(html, /similaridade 0.12/);
});

test("OCR só substitui a IA paga quando é completo e confiável", () => {
  const { ocrUsable } = clientWith(ENV, async () => null);
  const page = (chars, confidence, unreadable = 0) => ({ page: 1, text: "", chars, confidence, unreadable, source: "ocr" });
  const base = { total_pages: 1, truncated: false, timed_out: false, engine: "e", ms: 1 };
  assert.equal(ocrUsable({ ...base, pages: [page(500, 0.9)] }), true);
  assert.equal(ocrUsable({ ...base, pages: [page(500, 0.4)] }), false, "baixa confiança");
  assert.equal(ocrUsable({ ...base, pages: [page(20, 0.95)] }), false, "pouco texto (ilegível)");
  assert.equal(ocrUsable({ ...base, pages: [page(500, 0.95, 1)] }), false, "caixa detectada e não lida: pode ser linha perdida");
  assert.equal(ocrUsable({ ...base, pages: [] }), false);
  assert.equal(ocrUsable({ ...base, timed_out: true, pages: [page(500, 0.9)] }), false, "tempo esgotado");
});

// ---------------------------------------------------------------- ação que gera o link (papéis)
function linkAction({ membership, rpc = async () => ({ data: "2026-11-14T12:30:00Z", error: null }) }) {
  const calls = [];
  const mod = loadTs("src/app/actions/identity.ts", {
    zod,
    "@/lib/auth/access": { getAccessContext: async () => (membership ? { membership: { store_id: "test-store", ...membership }, client: { rpc: async (n, a) => { calls.push({ n, a }); return rpc(n, a); } } } : null) },
    "@/lib/identity/capture": capture,
    "@/lib/operator/permissions": { operatorCan: (role, permission) => role === "admin" || (role === "analyst" && permission === "credit") },
    "@/lib/store/permissions": { storeCan },
  }, { APP_URL: "https://app.test/", STORE_HOST: "" });
  const form = new FormData();
  form.set("application_id", "6f1c1c7e-7a2e-4d0e-9c5a-2f6f0c3b9a11");
  return { calls, run: (data = form) => mod.createIdentityLink({}, data) };
}

test("link: operador com crédito e dono/equipe da loja geram; token vai só em hash para o banco e na URL uma vez", async () => {
  for (const membership of [{ active: true, role: "operator", operator_role: "analyst" }, { active: true, role: "store_admin" }, { active: true, role: "store_staff" }]) {
    const s = linkAction({ membership });
    const r = await s.run();
    assert.match(r.url, /^https:\/\/app\.test\/identidade\/[A-Za-z0-9_-]{43}$/);
    const sent = s.calls[0].a.p_token_hash;
    assert.match(sent, /^[0-9a-f]{64}$/);
    assert.ok(!r.url.includes(sent));
    assert.equal(capture.hashCaptureToken(r.url.split("/").pop()), sent);
  }
});

test("link: sem sessão, operador sem crédito, cliente/rua ou UUID inválido não chegam ao banco", async () => {
  for (const membership of [null, { active: false, role: "store_admin" }, { active: true, role: "operator", operator_role: "finance" }, { active: true, role: "customer" }, { active: true, role: "field_agent" }, { active: true, role: "store_staff", staff_permissions: { documentos_ler: false } }]) {
    const s = linkAction({ membership });
    const r = await s.run();
    assert.ok(!r.url && r.message);
    assert.deepEqual(s.calls, []);
  }
  const s = linkAction({ membership: { active: true, role: "store_admin" } });
  const bad = new FormData(); bad.set("application_id", "nao-e-uuid");
  assert.ok((await s.run(bad)).message);
  assert.deepEqual(s.calls, []);
});

test("link: o banco decide a unidade e o estado; falhas voltam como mensagem sem URL", async () => {
  for (const [code, text] of [["55000", /documento de identidade/], ["42501", /Não foi possível/], ["P0002", /Não foi possível/]]) {
    const s = linkAction({ membership: { active: true, role: "store_admin" }, rpc: async () => ({ data: null, error: { code } }) });
    const r = await s.run();
    assert.ok(!r.url);
    assert.match(r.message, text);
  }
});
