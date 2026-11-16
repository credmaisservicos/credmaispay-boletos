import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const capture = loadTs("src/lib/identity/capture.ts");
const token = capture.newCaptureToken().token;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

const verdict = (overall, extra = {}) => ({
  ok: true,
  value: { overall, match: { state: overall === "verified" ? "compatible" : "inconclusive", cosine: 0.5 }, quality: { state: "ok", usable_frames: 3, document: { state: "ok", reasons: [] }, frames: [] }, antispoof: { state: "no_signal", scores: [0.9], note: "x" }, engine: "yunet/sface/minifasnet", ms: 5, ...extra },
});

function setup({ claim, compare = verdict("verified"), auditError = null, finishError = null, download = new Uint8Array([1, 2, 3]) } = {}) {
  const calls = [];
  const admin = {
    rpc: async (name, args) => { calls.push({ rpc: name, args }); return name === "claim_identity_capture" ? { data: claim ?? { id: "chk", application_id: "app", store_id: "st", document_id: "doc", document_path: "st/app/rg.jpg" }, error: null } : { data: null, error: name === "finish_identity_capture" ? finishError : null }; },
    from: (table) => ({ insert: async (row) => { calls.push({ insert: table, row }); return { error: auditError }; } }),
    storage: { from: () => ({ download: async (path) => { calls.push({ download: path }); return { data: download && { arrayBuffer: async () => download.buffer }, error: null }; } }) },
  };
  const route = loadTs("src/app/api/identidade/[token]/route.ts", {
    "next/server": { NextResponse: { json: (body, init) => Response.json(body, init) } },
    "@/lib/http/bounded-body": { readBoundedFormData: (request) => request.formData(), BodyTooLargeError: class extends Error {} },
    "@/lib/logger": { logger: { warn() {} } },
    "@/lib/identity/capture": capture,
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/vision/client": { visionCompare: async (doc, frames) => { calls.push({ compare: frames.length, docBytes: doc.length }); return typeof compare === "function" ? compare() : compare; } },
  });
  const post = (fields, urlToken = token) => {
    const form = new FormData();
    for (const [key, value] of fields) form.append(key, value);
    return route.POST(new Request("https://app.test/api/identidade/x", { method: "POST", body: form }), { params: Promise.resolve({ token: urlToken }) });
  };
  return { calls, post };
}
const frame = (bytes = JPEG) => ["frame", new File([bytes], "f.jpg", { type: "image/jpeg" })];
const good = [["consent", "yes"], frame(), frame(), frame()];
const names = (calls) => calls.map((c) => c.rpc ?? (c.insert && `insert:${c.insert}`) ?? (c.download && "download") ?? (c.compare && "compare"));

test("failed finalization releases the capture for retry", async () => {
  const s = setup({ finishError: { code: "XX000" } });
  const response = await s.post(good);
  assert.equal(response.status, 503);
  assert.deepEqual(names(s.calls).slice(-2), ["finish_identity_capture", "release_identity_capture"]);
});

test("token malformado não toca no banco", async () => {
  const s = setup();
  assert.equal((await s.post(good, "curto")).status, 404);
  assert.deepEqual(s.calls, []);
});

test("token forjado, usado ou vencido: 410, sem baixar documento nem chamar o worker", async () => {
  const s = setup({ claim: { error: "closed" } });
  assert.equal((await s.post(good)).status, 410);
  assert.deepEqual(names(s.calls), ["claim_identity_capture"]);
});

test("sem consentimento a captura não passa (a decisão é do banco) e o worker não é chamado", async () => {
  const s = setup({ claim: { error: "consent_required" } });
  const r = await s.post([["consent", "no"], frame(), frame()]);
  assert.equal(r.status, 400);
  assert.equal(s.calls[0].args.p_consent, false);
  assert.ok(!names(s.calls).includes("compare"));
});

test("caminho feliz: veredito vem do worker, gravado pelo servidor; o cliente não vê o resultado", async () => {
  const s = setup();
  const r = await s.post(good);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.deepEqual(names(s.calls), ["claim_identity_capture", "insert:audit_events", "download", "compare", "finish_identity_capture"]);
  const finish = s.calls.at(-1).args;
  assert.equal(finish.p_status, "verified");
  assert.deepEqual(Object.keys(finish.p_result).sort(), ["antispoof", "engine", "frames", "match", "ms", "quality"]);
  assert.equal(s.calls.find((c) => c.compare).compare, 3);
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

test("worker ocupado ou fora do ar: erro visível, link liberado para nova tentativa, nada gravado como resultado", async () => {
  for (const [reason, code] of [["ocupado", "busy"], ["indisponivel", "unavailable"], ["tempo_esgotado", "unavailable"], ["nao_configurado", "unavailable"]]) {
    const s = setup({ compare: { ok: false, reason } });
    const r = await s.post(good);
    assert.equal(r.status, 503);
    assert.equal((await r.json()).error, code);
    assert.equal(names(s.calls).at(-1), "release_identity_capture");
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
  const cases = [[429, {}, "ocupado"], [504, {}, "tempo_esgotado"], [422, {}, "recusado"], [500, {}, "indisponivel"], [200, { lixo: 1 }, "resposta_invalida"]];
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
    "@/lib/auth/access": { getAccessContext: async () => (membership ? { membership, client: { rpc: async (n, a) => { calls.push({ n, a }); return rpc(n, a); } } } : null) },
    "@/lib/identity/capture": capture,
    "@/lib/operator/permissions": { operatorCan: (role, permission) => role === "admin" || (role === "analyst" && permission === "credit") },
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
  for (const membership of [null, { active: false, role: "store_admin" }, { active: true, role: "operator", operator_role: "finance" }, { active: true, role: "customer" }, { active: true, role: "field_agent" }]) {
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
