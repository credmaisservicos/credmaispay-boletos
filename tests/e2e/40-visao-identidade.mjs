// QA autenticado de OCR + captura/comparação facial (worker de visão), contra o ambiente de homologação (staging) com dados próprios.
// Fixtures: extrato escaneado sintético e retratos de DOMÍNIO PÚBLICO (NASA/Commons) em QA_FIXTURES; nenhum dado de cliente.
// Papéis cobertos: operador admin/analista/financeiro, dono e equipe da loja, dono de outra loja, anônimo. Limpeza: cleanup.sql + cleanup-storage.mjs.
// Uso (dentro do contêiner do app, com as variáveis dele): QA_FIXTURES=/tmp/qa node - < 40-visao-identidade.mjs
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { enrollQaMfa } from "./_operator-mfa.mjs";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const BASE = process.env.QA_BASE ?? process.env.APP_URL, APP_BASE = process.env.APP_URL, CRON = process.env.CRON_SECRET, FIX = process.env.QA_FIXTURES ?? "/tmp/qa";
const tag = Date.now().toString(36);
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h = { Prefer: "return=representation" }) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a });
const srpc = (n, a) => service("POST", `/rest/v1/rpc/${n}`, a);
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (path, s) => (await (await fetch(`${APP_BASE}${path}`, { headers: s ? { cookie: cookie(s) } : {} })).text()).replace(/<!-- -->/g, "");
const PHONE = `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const captureIps = [];
let captureIp = 1;
const cpf = () => { const d = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)); for (const n of [9, 10]) { const s = d.reduce((a, x, i) => a + x * (n + 1 - i), 0); d.push((s * 10) % 11 % 10); } return d.join(""); };
const file = (name) => readFileSync(`${FIX}/${name}`);
// The public-domain portraits are not versioned; without them the vision suite is skipped, not failed.
if (!existsSync(`${FIX}/doc.jpg`)) {
  console.log("PULADO: fixtures de visão ausentes em " + FIX + " (rode com tests/fixtures/vision)");
  process.exit(0);
}
const sha = (t) => createHash("sha256").update(t).digest("hex");
async function upload(path, bytes, type) {
  const r = await fetch(`${URL_}/storage/v1/object/application-documents/${path}`, { method: "POST", headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": type, "x-upsert": "true" }, body: bytes });
  return r.ok;
}
const capture = (token, frames, { consent = "yes", extra = [] } = {}) => {
  const form = new FormData();
  form.set("consent", consent);
  for (const [name, type, bytes] of frames) form.append("frame", new Blob([bytes], { type }), name);
  for (const [k, v] of extra) form.set(k, v);
  const ip = `198.51.100.${captureIp++}`;
  captureIps.push(ip);
  return fetch(`${BASE}/api/identidade/${token}`, { method: "POST", headers: { Origin: new URL(BASE).origin, "cf-connecting-ip": ip }, body: form });
};
const jpg = (n) => ["f.jpg", "image/jpeg", file(n)];

console.log("\n## OCR e captura facial (worker de visão)");
try {
  const admin = await makeUser("vi-admin", { role: "operator", operator_role: "admin" });
  const analyst = await makeUser("vi-an", { role: "operator", operator_role: "analyst" });
  const finance = await makeUser("vi-fin", { role: "operator", operator_role: "finance" });
  const storeA = (await rpc(admin.session, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: `loja-teste-qa-vi-${tag}` })).data;
  const storeB = (await rpc(admin.session, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: `loja-teste-qa-vib-${tag}` })).data;
  const owner = await makeUser("vi-owner"), staff = await makeUser("vi-staff"), other = await makeUser("vi-other");
  await rpc(admin.session, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeA, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(admin.session, "assign_store_membership", { p_user_id: staff.id, p_store_id: storeA, p_role: "store_staff" });
  await rpc(admin.session, "assign_store_membership", { p_user_id: other.id, p_store_id: storeB, p_role: "store_admin" });
  other.session = await enrollQaMfa(call, other.session);

  const mkApp = async (store, creator, label) => {
    const customer = (await service("POST", "/rest/v1/customers", { store_id: store, created_by: creator.id, full_name: `Cliente QA ${label}`, cpf: cpf(), birth_date: "1988-03-10", phone: PHONE, email: `c-${label}-${tag}@teste.invalid`, occupation: "Vendedora", monthly_income_cents: 500000, city: "São Paulo", state: "SP" })).data[0];
    const app = (await service("POST", "/rest/v1/applications", { store_id: store, created_by: creator.id, customer_id: customer.id, request_key: randomUUID(), status: "submitted", submitted_at: "2000-01-01T00:00:00Z", /* primeiro da fila: o cron de staging só toca nestas propostas */ proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 33000, proposed_first_due_on: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), consent_at: new Date().toISOString() })).data[0];
    return app;
  };
  const addDoc = async (app, store, creator, type, name, bytes, mime, month) => {
    const path = `${store}/${app.id}/${randomUUID()}-${name}`;
    const stored = await upload(path, bytes, mime);
    const row = await service("POST", "/rest/v1/application_documents", { store_id: store, application_id: app.id, document_type: type, file_name: name, mime_type: mime, file_size_bytes: bytes.length, object_path: path, statement_month: month ?? null, uploaded_by: creator.id });
    return { stored, doc: row.data?.[0] };
  };
  const appA = await mkApp(storeA, owner, "A"), appB = await mkApp(storeB, other, "B"), appC = await mkApp(storeA, owner, "C");
  globalThis.__ids = { stores: [storeA, storeB], users: [admin.id, analyst.id, finance.id, owner.id, staff.id, other.id], applications: [appA.id, appB.id, appC.id] };
  const idDoc = await addDoc(appA, storeA, owner, "identity", "rg.jpg", file("doc.jpg"), "image/jpeg");
  const scan = await addDoc(appA, storeA, owner, "bank_statement", "extrato.png", file("scan.png"), "image/png", "2026-08-01");
  const noise = await addDoc(appC, storeA, owner, "bank_statement", "ruido.png", file("noise.png"), "image/png", "2026-08-01");
  check("fixtures criados (lojas, 5 papéis, 3 propostas, documentos)", Boolean(storeA && storeB && appA?.id && appB?.id && appC?.id && idDoc.stored && scan.stored && noise.stored && scan.doc?.id && noise.doc?.id), JSON.stringify([storeA, appA?.id, idDoc.stored, scan.stored, scan.doc]).slice(0, 200));

  // ---------------------------------------------------------------- OCR no fluxo real (cron da IA) com idempotência
  const cron = () => fetch(`${BASE}/api/cron/analise-ia`, { method: "POST", headers: { Authorization: `Bearer ${CRON}`, "Content-Type": "application/json" }, body: "{}" });
  const runOf = async (docId) => (await service("GET", `/rest/v1/application_statement_runs?document_id=eq.${docId}&select=*`)).data?.[0];
  const first = await cron();
  const firstBody = await first.json();
  check("cron executa OCR local sem configurar IA paga", first.status === 503 && firstBody.error === "not_configured" && firstBody.statements?.failed === 0, `${first.status} ${JSON.stringify(firstBody)}`);
  const scanRun = await runOf(scan.doc.id), noiseRun = await runOf(noise.doc.id);
  check("extrato escaneado lido por OCR local (origem ocr, sem leitura por imagem)", scanRun?.source === "ocr" && scanRun?.status === "unavailable" && !scanRun?.ocr_error, JSON.stringify(scanRun)?.slice(0, 300));
  const pages = (await service("GET", `/rest/v1/application_document_pages?document_id=eq.${scan.doc.id}&select=page,source,engine,chars,confidence_bp,text_sha256,created_at`)).data ?? [];
  check("evidência por página gravada (página, origem, motor, confiança, hash do texto)", pages.length >= 1 && pages[0].source === "ocr" && /rapidocr/.test(pages[0].engine) && pages[0].confidence_bp > 6000 && /^[0-9a-f]{64}$/.test(pages[0].text_sha256), JSON.stringify(pages).slice(0, 200));
  const lines = (await service("GET", `/rest/v1/application_statement_lines?document_id=eq.${scan.doc.id}&select=amount_cents,direction`)).data ?? [];
  check("sem provedor de IA, OCR não inventa lançamentos nem consome tokens", lines.length === 0 && Number(scanRun?.input_tokens) === 0 && Number(scanRun?.output_tokens) === 0, JSON.stringify({ lines: lines.length, input: scanRun?.input_tokens, output: scanRun?.output_tokens }));
  check("imagem ilegível: cai para a leitura por imagem e o motivo fica visível (ocr_error)", noiseRun?.source === "vision" && ["ilegivel", "tempo_esgotado"].includes(noiseRun?.ocr_error), JSON.stringify(noiseRun)?.slice(0, 300));
  const second = await cron();
  const secondBody = await second.json();
  const scanRun2 = await runOf(scan.doc.id);
  const pages2 = (await service("GET", `/rest/v1/application_document_pages?document_id=eq.${scan.doc.id}&select=created_at`)).data ?? [];
  check("OCR fica idempotente sem IA: páginas não são relidas nem há tokens", second.status === 503 && secondBody.error === "not_configured" && scanRun?.status === "unavailable" && Boolean(scanRun?.finished_at) && Number(scanRun?.input_tokens) === 0 && Number(scanRun?.output_tokens) === 0 && scanRun2?.status === "unavailable" && scanRun2.input_tokens === scanRun.input_tokens && scanRun2.output_tokens === scanRun.output_tokens && scanRun2.attempts === scanRun.attempts && scanRun2.finished_at === scanRun.finished_at && pages2.length === pages.length && pages2.length > 0 && pages2.every((x, i) => x.created_at === pages[i]?.created_at), JSON.stringify({ a: scanRun, b: scanRun2 }).slice(0, 300));


  // ---------------------------------------------------------------- papéis: quem gera o link
  const hashOf = (t) => sha(t), newToken = () => randomBytes(32).toString("base64url");
  const gen = async (who, app, token) => rpc(who, "create_identity_capture", { p_application_id: app.id, p_token_hash: hashOf(token) });
  const denied = async (who, app) => !(await gen(who, app, newToken())).ok;
  check("dono de outra loja não gera link", await denied(other.session, appA));
  check("operador financeiro não gera link", await denied(finance.session, appA));
  check("anônimo não gera link", !(await call("POST", "/rest/v1/rpc/create_identity_capture", { body: { p_application_id: appA.id, p_token_hash: hashOf(newToken()) } })).ok);
  check("proposta sem documento de identidade em imagem recusa o link", !(await gen(analyst.session, appC, newToken())).ok);
  check("dono da loja gera link", (await gen(owner.session, appA, newToken())).ok);
  check("equipe da loja gera link", (await gen(staff.session, appA, newToken())).ok);
  check("hash inválido é recusado", !(await rpc(analyst.session, "create_identity_capture", { p_application_id: appA.id, p_token_hash: "abc" })).ok);

  // ---------------------------------------------------------------- tela do operador e da loja
  let token = newToken();
  check("analista gera o link", (await gen(analyst.session, appA, token)).ok);
  const opPage = await page(`/operador/solicitacoes/${appA.id}`, analyst.session);
  check("ficha do analista mostra identidade com aviso de não ser prova de vida e ação para solicitar link", opPage.includes("Identidade (comparação facial 1:1)") && opPage.includes("não é prova de vida homologada") && opPage.includes("Solicitar conferência facial"), opPage.includes("Não foi possível carregar") ? "tela com erro" : "ação ou aviso ausente");
  const finPage = await page(`/operador/solicitacoes/${appA.id}`, finance.session);
  check("financeiro não vê o botão de gerar link", !finPage.includes("Gerar link de captura") && !finPage.includes("Gerar novo link"));
  const custPage = await page(`/identidade/${token}`);
  check("página do cliente abre com o token e não mostra dados da proposta", custPage.includes("Conferir sua identidade") && custPage.includes("Autorizo a CredMaisPay") && !custPage.includes("Cliente QA") && !custPage.includes("900,00"));
  check("token forjado: página diz que o link não é válido", (await page(`/identidade/${newToken()}`)).includes("não é válido"));
  const head = await fetch(`${BASE}/identidade/${token}`);
  check("página não é indexável nem guardada em cache e libera só a câmera própria", /noindex/.test(head.headers.get("x-robots-tag") ?? "") && /no-store/.test(head.headers.get("cache-control") ?? "") && /camera=\(self\)/.test(head.headers.get("permissions-policy") ?? ""));

  // ---------------------------------------------------------------- captura: validações, rosto igual, reuso, sessão trocada, expirada
  check("token malformado: 404", (await capture("curto", [jpg("same-1.jpg"), jpg("same-2.jpg")])).status === 404);
  check("token forjado: 410", (await capture(newToken(), [jpg("same-1.jpg"), jpg("same-2.jpg")])).status === 410);
  check("sem consentimento: 400 e o link continua válido", (await capture(token, [jpg("same-1.jpg"), jpg("same-2.jpg")], { consent: "no" })).status === 400);
  const html = await capture(token, [jpg("same-1.jpg"), ["x.jpg", "image/jpeg", Buffer.from("<html><script>alert(1)</script></html>")]]);
  check("arquivo não-imagem com extensão .jpg: 400", html.status === 400);
  check("uma única foto não basta: 400", (await capture(token, [jpg("same-1.jpg")])).status === 400);
  const ok = await capture(token, [jpg("same-1.jpg"), jpg("same-2.jpg"), jpg("same-1.jpg")], { extra: [["status", "verified"], ["overall", "verified"]] });
  const okBody = await ok.json();
  check("mesmo rosto: 200 e o cliente não recebe o veredito", ok.status === 200 && JSON.stringify(okBody) === '{"ok":true}', `${ok.status} ${JSON.stringify(okBody)}`);
  const idRows = async (app) => (await service("GET", `/rest/v1/application_identity_checks?application_id=eq.${app.id}&select=status,result,provider_ref,token_hash,consent_at,attempts&order=created_at.desc`)).data ?? [];
  let rows = await idRows(appA);
  check("servidor gravou o veredito: verificado, com os três estados separados e consentimento", rows[0]?.status === "verified" && rows[0].result?.match?.state === "compatible" && rows[0].result?.quality?.state === "ok" && rows[0].result?.antispoof?.state === "no_signal" && rows[0].consent_at, JSON.stringify(rows[0]).slice(0, 400));
  check("resultado guarda só números e estados (sem imagem nem embedding)", !JSON.stringify(rows[0]?.result).match(/base64|embedding|data:image/) && JSON.stringify(rows[0]?.result).length < 3000);
  check("token de uso único: reuso é recusado (410)", (await capture(token, [jpg("same-1.jpg"), jpg("same-2.jpg")])).status === 410);
  const evTypes = (await service("GET", `/rest/v1/audit_events?application_id=eq.${appA.id}&select=event_type`)).data?.map((e) => e.event_type) ?? [];
  check("auditoria: link criado, documento acessado para comparação e veredito", ["identity.capture_created", "document.identity_compare", "identity.checked"].every((t) => evTypes.includes(t)), evTypes.join(","));
  const afterPage = await page(`/operador/solicitacoes/${appA.id}`, analyst.session);
  check("ficha do operador mostra comparação, qualidade e sinal auxiliar separados", /Comparação com o documento: compatível/.test(afterPage) && /Qualidade das fotos: boa/.test(afterPage) && /Sinal de foto ou tela \(auxiliar\): sem sinal/.test(afterPage), afterPage.match(/Comparação com o documento[^<]*/)?.[0]);

  // rosto diferente (novo link substitui; o anterior já está fechado)
  token = newToken(); await gen(analyst.session, appA, token);
  await capture(token, [jpg("other-1.jpg"), jpg("other-1.jpg")]);
  rows = await idRows(appA);
  check("rosto diferente: divergente (failed), sem decidir o crédito", rows[0]?.status === "failed" && rows[0].result?.match?.state === "different", JSON.stringify(rows[0]?.result?.match));
  const appAfter = (await service("GET", `/rest/v1/applications?id=eq.${appA.id}&select=status`)).data?.[0];
  check("o resultado de identidade não altera o status da proposta (decisão humana)", appAfter?.status === "submitted");

  // inconclusivo: sem rosto
  token = newToken(); await gen(analyst.session, appA, token);
  await capture(token, [["n.png", "image/png", file("noise.png")], ["n.png", "image/png", file("noise.png")]]);
  rows = await idRows(appA);
  check("sem rosto nas fotos: inconclusivo (não aprova nem reprova)", rows[0]?.status === "inconclusive" && rows[0].result?.quality?.state === "inconclusive" && rows[0].result?.antispoof?.state === "inconclusive", JSON.stringify(rows[0]?.result).slice(0, 300));

  // um link novo invalida o anterior; sessão expirada
  const t1 = newToken(), t2 = newToken(); await gen(analyst.session, appA, t1); await gen(analyst.session, appA, t2);
  check("novo link invalida o anterior", (await capture(t1, [jpg("same-1.jpg"), jpg("same-2.jpg")])).status === 410);
  await service("PATCH", `/rest/v1/application_identity_checks?token_hash=eq.${hashOf(t2)}`, { expires_at: new Date(Date.now() - 60000).toISOString() }, { Prefer: "return=minimal" });
  check("link expirado: 410 e fica marcado expirado", (await capture(t2, [jpg("same-1.jpg"), jpg("same-2.jpg")])).status === 410 && (await idRows(appA)).some((r) => r.token_hash === hashOf(t2) && r.status === "expired"));

  // proposta trocada: o token de A nunca grava em B; B segue sem registros
  check("token de uma proposta não cria registro em outra", (await idRows(appB)).length === 0);

  // isolamento de leitura entre papéis
  const readAs = async (who) => (await call("GET", `/rest/v1/application_identity_checks?application_id=eq.${appA.id}&select=id`, { token: who.session.access_token })).data;
  check("operador com crédito lê as verificações", (await readAs(analyst)).length > 0);
  check("dono da loja, equipe e outra loja não leem as verificações", (await readAs(owner)).length === 0 && (await readAs(staff)).length === 0 && (await readAs(other)).length === 0);
  const pagesAs = async (who) => (await call("GET", `/rest/v1/application_document_pages?select=document_id`, { token: who.session.access_token })).data;
  check("evidência por página: só o operador lê; loja e outra loja veem zero", (await pagesAs(analyst)).length > 0 && (await pagesAs(owner)).length === 0 && (await pagesAs(other)).length === 0);
  check("ninguém grava o veredito pelo navegador", !(await rpc(analyst.session, "finish_identity_capture", { p_id: randomUUID(), p_status: "verified", p_result: {}, p_provider_ref: "x" })).ok && !(await rpc(owner.session, "claim_identity_capture", { p_token_hash: hashOf(t1), p_consent: true })).ok);
  check("a loja não escreve na tabela de identidade", !(await call("POST", "/rest/v1/application_identity_checks", { token: owner.session.access_token, body: { application_id: appA.id, store_id: storeA, provider: "x", status: "verified", provider_ref: "x", finished_at: new Date().toISOString() } })).ok);

  // biometria não fica em armazenamento: só os documentos enviados existem no bucket da proposta
  const listed = await fetch(`${URL_}/storage/v1/object/list/application-documents`, { method: "POST", headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, "Content-Type": "application/json" }, body: JSON.stringify({ prefix: `${storeA}/${appA.id}`, limit: 100 }) }).then((r) => r.json());
  check("nenhuma selfie/quadro da câmera foi gravado no armazenamento", Array.isArray(listed) && listed.length === 2, `${listed?.length} objetos`);
} catch (error) {
  check("execução", false, error instanceof Error ? `${error.message}\n${error.stack?.split("\n").slice(0, 3).join("\n")}` : String(error));
}
if (SECRET && captureIps.length) {
  const hashes = captureIps.map((ip) => createHmac("sha256", SECRET).update(`customer-login:${ip}`).digest("hex"));
  await service("DELETE", `/rest/v1/customer_login_origin_limits?scope=eq.identity_capture&origin_hash=in.(${hashes.join(",")})`, undefined, { Prefer: "return=minimal" });
}
console.log(`IDS ${JSON.stringify(globalThis.__ids ?? {})}`);
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
process.exitCode = failures ? 1 : 0;
