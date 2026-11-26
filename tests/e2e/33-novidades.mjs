// Features of 2026-11-12: application chat files, "Testar envio" limit, undo of list settings, store logo on the
// public form, paged forms on /rua and sealed CPF searches. QA data only (cleanup.sql); this suite removes what
// cleanup.sql does not: the chat files (bucket application-chat), the logo object and the overdue reminder setting.
import { randomBytes, randomUUID } from "node:crypto";
import { freshCpf } from "./_ids.mjs";
import { enrollQaMfa } from "./_operator-mfa.mjs";
const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SECRET = process.env.SUPABASE_SECRET_KEY;
const STORE_HOST = `https://${process.env.STORE_HOST}`, ADMIN_HOST = `https://${process.env.ADMIN_HOST}`;
const tag = Date.now().toString(36);
const startedAt = new Date().toISOString();
const results = []; let failures = 0;
const check = (n, ok, d = "") => { results.push(`${ok ? "OK  " : "FAIL"} ${n}${d && !ok ? ` — ${d}` : ""}`); if (!ok) failures++; };
async function call(method, path, { token, key = ANON, body, headers = {} } = {}) {
  const raw = body instanceof Uint8Array;
  const r = await fetch(`${URL_}${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${token ?? key}`, ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}), ...headers }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const t = await r.text(); let data = null; try { data = t ? JSON.parse(t) : null; } catch { data = t; }
  return { status: r.status, ok: r.ok, data };
}
const service = (m, p, b, h) => call(m, p, { key: SECRET, token: SECRET, body: b, headers: h });
const rpc = (s, n, a) => call("POST", `/rest/v1/rpc/${n}`, { token: s.access_token, body: a ?? {} });
const day = (o = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + o * 86400000));
async function makeUser(label, membership) {
  const email = `qa-${label}-${tag}@example.com`, password = randomBytes(18).toString("base64url");
  const c = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
  if (membership) await service("POST", "/rest/v1/user_memberships", { user_id: c.data.id, active: true, ...membership }, { Prefer: "return=minimal" });
  const { data: session } = await call("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
  return { id: c.data.id, session: ["operator", "store_admin"].includes(membership?.role) ? await enrollQaMfa(call, session) : session };
}
const cookie = (s) => { const n = `sb-${new URL(URL_).hostname.split(".")[0]}-auth-token`; const v = `base64-${Buffer.from(JSON.stringify(s)).toString("base64url")}`; return v.match(/.{1,3180}/g).map((x, i, a) => a.length === 1 ? `${n}=${x}` : `${n}.${i}=${x}`).join("; "); };
const page = async (host, path, s) => {
  let r;
  const url = new URL(path, host);
  try { r = await fetch(url, { headers: s ? { cookie: cookie(s) } : {}, redirect: "manual" }); }
  catch (error) { throw new Error(`page fetch ${url.host}${url.pathname} failed`, { cause: error }); }
  return { status: r.status, location: r.headers.get("location") ?? "", text: (await r.text()).replace(/<!-- -->/g, "") };
};
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64"));
const pdf = new TextEncoder().encode("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const months = [1, 2, 3].map((b) => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - b); return d.toISOString().slice(0, 8) + "01"; });
// Same multipart form as the chat "Anexar arquivo" form (application id in the query and in the body).
const attach = async (host, s, appId, bytes, type, name) => {
  const form = new FormData(); form.set("application_id", appId); form.set("file", new Blob([bytes], { type }), name);
  const r = await fetch(`${host}/api/solicitacoes/anexo?application_id=${appId}`, { method: "POST", body: form, headers: { Origin: host, cookie: cookie(s) }, redirect: "manual" });
  await r.text();
  return { status: r.status, location: r.headers.get("location") ?? "" };
};
const attachments = async (appId) => (await service("GET", `/rest/v1/application_message_attachments?application_id=eq.${appId}&select=id,object_path,mime_type,uploaded_by&order=created_at`)).data ?? [];

console.log("\n## Novidades de 12/11");
let storeId = null, logoPath = null, originalOverdue = null, adminSession = null;
try {
  const admin = await makeUser("admin33", { role: "operator", operator_role: "admin" });
  const analyst = await makeUser("analista33", { role: "operator", operator_role: "analyst" });
  const A = admin.session, AN = analyst.session; adminSession = A;
  const slug = `loja-teste-qa-${tag}`, slugB = `loja-teste-qa-b-${tag}`;
  storeId = (await rpc(A, "create_store", { p_name: `Loja Teste QA ${tag}`, p_slug: slug })).data;
  const storeB = (await rpc(A, "create_store", { p_name: `Loja Teste QA B ${tag}`, p_slug: slugB })).data;
  const owner = await makeUser("dono33"), ownerB = await makeUser("donob33");
  await rpc(A, "assign_store_membership", { p_user_id: owner.id, p_store_id: storeId, p_role: "store_admin" });
  owner.session = await enrollQaMfa(call, owner.session);
  await rpc(A, "assign_store_membership", { p_user_id: ownerB.id, p_store_id: storeB, p_role: "store_admin" });
  ownerB.session = await enrollQaMfa(call, ownerB.session);
  const S = owner.session, SB = ownerB.session;

  // 1. Chat files. The chat shows only after the application is sent (not a draft).
  const cpf = freshCpf();
  const customer = (await call("POST", "/rest/v1/customers", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, full_name: "Cliente Novidades QA", cpf, birth_date: "1990-05-10", phone: "11999990000", email: `qa-${cpf}@teste.invalid` } })).data[0];
  const app = (await call("POST", "/rest/v1/applications", { token: S.access_token, headers: { Prefer: "return=representation" }, body: { store_id: storeId, created_by: owner.id, customer_id: customer.id, request_key: randomUUID(), proposed_sale_amount_cents: 90000, proposed_entry_cents: 0, proposed_installment_count: 3, proposed_installment_cents: 32700, proposed_payment_frequency: "monthly", proposed_first_due_on: day(30), consent_at: new Date().toISOString() } })).data[0];
  // One upload at a time: the retention guard refuses concurrent uploads for the same CPF (40001).
  const docs = [];
  for (const [type, month] of [["identity", null], ["address", null], ...months.map((m) => ["bank_statement", m]), ["payslip", null]]) {
    const path = `${storeId}/${app.id}/${randomUUID()}.png`;
    const r = await call("POST", `/storage/v1/object/application-documents/${path}`, { token: S.access_token, body: png, headers: { "Content-Type": "image/png" } });
    if (!r.ok) throw new Error(`upload ${r.status} ${JSON.stringify(r.data)}`);
    docs.push({ document_type: type, file_name: `${type}.png`, mime_type: "image/png", file_size_bytes: png.length, object_path: path, statement_month: month });
  }
  check("solicitação enviada", (await rpc(S, "submit_application", { p_application_id: app.id, p_documents: docs })).ok);

  const back = `/loja/solicitacoes/${app.id}?anexo=1#conversa`;
  const sentPng = await attach(STORE_HOST, S, app.id, png, "image/png", "foto.png");
  check("loja envia imagem na conversa", sentPng.status === 303 && sentPng.location.endsWith(back), `${sentPng.status} ${sentPng.location}`);
  const sentPdf = await attach(STORE_HOST, S, app.id, pdf, "application/pdf", "comprovante.pdf");
  check("loja envia PDF na conversa", sentPdf.status === 303 && sentPdf.location.endsWith(back), `${sentPdf.status} ${sentPdf.location}`);
  const sentOp = await attach(ADMIN_HOST, A, app.id, png, "image/png", "retorno.png");
  check("operador envia arquivo na conversa", sentOp.status === 303 && sentOp.location.endsWith(`/operador/solicitacoes/${app.id}?anexo=1#conversa`), `${sentOp.status} ${sentOp.location}`);
  const fake = await attach(STORE_HOST, S, app.id, new TextEncoder().encode("isto não é uma imagem"), "image/png", "falso.png");
  check("texto com extensão .png recusado", fake.status === 303 && fake.location.includes("anexo=tipo"), `${fake.status} ${fake.location}`);
  check("outra loja não anexa na solicitação", (await attach(STORE_HOST, SB, app.id, png, "image/png", "x.png")).status === 404);
  const files = await attachments(app.id);
  check("três arquivos registrados (o falso não)", files.length === 3, JSON.stringify(files.map((f) => f.mime_type)));
  check("caminho sem CPF, na pasta da loja e da solicitação", files.length > 0 && files.every((f) => new RegExp(`^${storeId}/${app.id}/[0-9a-f-]{36}\\.(png|pdf)$`).test(f.object_path) && !f.object_path.includes(cpf)), files.map((f) => f.object_path).join(", "));
  const [filePng, filePdf, fileOp] = files;

  const storePage = await page(STORE_HOST, `/loja/solicitacoes/${app.id}`, S);
  check("conversa da loja mostra os anexos", storePage.status === 200 && files.every((f) => storePage.text.includes(`/api/solicitacoes/anexo/${f.id}`)) && storePage.text.includes("Abrir PDF") && storePage.text.includes("Abrir imagem"), `HTTP ${storePage.status}`);
  // The operator file opens on the analysis tab; the chat lives in the "conversa" tab.
  const opPage = await page(ADMIN_HOST, `/operador/solicitacoes/${app.id}?aba=conversa`, A);
  check("conversa do operador mostra os anexos", opPage.status === 200 && files.every((f) => opPage.text.includes(`/api/solicitacoes/anexo/${f.id}`)), `HTTP ${opPage.status}`);

  const open = (host, id, s) => page(host, `/api/solicitacoes/anexo/${id}`, s);
  const signed = (r) => r.status === 302 && /\/storage\/v1\/object\/sign\/application-chat\//.test(r.location) && r.location.includes("token=");
  const byStore = await open(STORE_HOST, filePdf?.id, S);
  check("loja abre o arquivo por URL assinada", signed(byStore), `${byStore.status} ${byStore.location.slice(0, 80)}`);
  const signedUrl = signed(byStore) ? new URL(byStore.location, URL_) : null;
  check("URL assinada usa o host público do Supabase", signedUrl?.origin === new URL(URL_).origin, signedUrl?.origin ?? "URL ausente");
  const storageBase = process.env.SUPABASE_INTERNAL_URL ?? URL_;
  const downloadUrl = signedUrl ? new URL(`${signedUrl.pathname}${signedUrl.search}`, storageBase) : null;
  let download = null, downloadError = "";
  if (downloadUrl) {
    try { download = await fetch(downloadUrl); }
    catch (error) { downloadError = `${downloadUrl.origin}: ${error.cause?.code ?? error.message}`; }
  }
  check("URL assinada entrega o PDF", download?.ok && Buffer.from(await download.arrayBuffer()).subarray(0, 4).toString() === "%PDF", download ? `HTTP ${download.status}` : downloadError || "URL assinada ausente");
  const byOperator = await open(ADMIN_HOST, fileOp?.id, A);
  check("operador abre o arquivo por URL assinada", signed(byOperator), `${byOperator.status} ${byOperator.location.slice(0, 80)}`);
  const byOther = await open(STORE_HOST, filePng?.id, SB);
  check("outra loja não abre o arquivo", [403, 404].includes(byOther.status) && !byOther.location.includes("application-chat"), `${byOther.status}`);
  const byAnon = await open(STORE_HOST, filePng?.id, null);
  check("sem sessão não abre o arquivo", byAnon.status !== 302 && byAnon.status !== 200 && !byAnon.location.includes("application-chat"), `${byAnon.status} ${byAnon.location}`);
  const audit = (await service("GET", `/rest/v1/audit_events?event_type=eq.application_chat_attachment.accessed&application_id=eq.${app.id}&select=actor_id,details`)).data ?? [];
  check("acesso da loja auditado", audit.some((e) => e.actor_id === owner.id && e.details?.attachment_id === filePdf?.id), JSON.stringify(audit));
  check("acesso do operador auditado", audit.some((e) => e.actor_id === admin.id && e.details?.attachment_id === fileOp?.id));
  check("acesso negado não auditado", !audit.some((e) => e.actor_id === ownerB.id));

  // 2. "Testar envio": only the database limit is exercised (5 per hour); no message leaves the system.
  const mensagens = await page(ADMIN_HOST, "/operador/mensagens", A);
  check("botão Testar envio para o admin", mensagens.status === 200 && mensagens.text.includes("Testar envio"), `HTTP ${mensagens.status}`);
  check("analista não vê Testar envio", !(await page(ADMIN_HOST, "/operador/mensagens", AN)).text.includes("Testar envio"));
  check("analista não prepara teste", (await rpc(AN, "begin_message_template_test", { p_key: "email_reminder" })).status >= 400);
  check("loja não prepara teste", (await rpc(S, "begin_message_template_test", { p_key: "email_reminder" })).status >= 400);
  check("modelo inválido recusado", !(await rpc(A, "begin_message_template_test", { p_key: "sms_x" })).ok);
  const tests = [];
  for (let i = 0; i < 5; i++) tests.push(await rpc(A, "begin_message_template_test", { p_key: "email_reminder" }));
  check("cinco testes na hora aceitos", tests.every((r) => r.ok), JSON.stringify(tests.map((r) => r.status)));
  check("destino é o próprio admin", String(tests[0]?.data?.email ?? "").startsWith("qa-admin33-"), JSON.stringify(tests[0]?.data));
  const sixth = await rpc(A, "begin_message_template_test", { p_key: "email_reminder" });
  check("sexto teste na hora recusado", !sixth.ok && sixth.data?.code === "54000", JSON.stringify(sixth.data));

  // 3. Undo of a list setting (overdue reminder days).
  const settings = (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=late_fee_bps,late_interest_monthly_bps,reminder_days_before,overdue_reminder_days")).data?.[0];
  originalOverdue = settings.overdue_reminder_days ?? [];
  const changed = JSON.stringify(originalOverdue) === JSON.stringify([2, 59]) ? [3, 58] : [2, 59];
  const policy = (days) => rpc(A, "set_collection_policy", { p_late_fee_bps: settings.late_fee_bps, p_late_interest_monthly_bps: settings.late_interest_monthly_bps, p_reminder_days_before: settings.reminder_days_before, p_overdue_reminder_days: days });
  check("admin muda a régua de atraso", (await policy(changed)).ok);
  const current = async () => (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=overdue_reminder_days")).data?.[0]?.overdue_reminder_days;
  const event = (await service("GET", `/rest/v1/security_events?event_type=eq.settings.changed&actor_id=eq.${admin.id}&details=cs.${encodeURIComponent(JSON.stringify({ overdue_reminder_days: { para: changed } }))}&order=created_at.desc&limit=1&select=id,details`)).data?.[0];
  check("mudança registrada no histórico", Boolean(event?.id) && JSON.stringify(event.details.overdue_reminder_days.de) === JSON.stringify(originalOverdue), JSON.stringify(event));
  const revert = () => rpc(A, "revert_platform_settings", { p_event: event?.id, p_keys: ["overdue_reminder_days"] });
  check("analista não desfaz", !(await rpc(AN, "revert_platform_settings", { p_event: event?.id, p_keys: ["overdue_reminder_days"] })).ok);
  check("chave fora da lista recusada", !(await rpc(A, "revert_platform_settings", { p_event: event?.id, p_keys: ["require_operator_mfa"] })).ok);
  const reverted = await revert();
  check("admin desfaz a mudança da lista", reverted.ok && JSON.stringify(await current()) === JSON.stringify(originalOverdue), JSON.stringify(reverted.data));
  const again = await revert();
  check("desfazer de novo recusado", !again.ok && again.data?.code === "55000", JSON.stringify(again.data));

  // 4. Store logo on the public form.
  logoPath = `${storeId}/logo-${Date.now()}.png`;
  check("logo enviado ao bucket", (await call("POST", `/storage/v1/object/store-logos/${logoPath}`, { key: SECRET, token: SECRET, body: png, headers: { "Content-Type": "image/png" } })).ok);
  await service("PATCH", `/rest/v1/stores?id=eq.${storeId}`, { logo_path: logoPath }, { Prefer: "return=minimal" });
  const withLogo = await page(STORE_HOST, `/ficha/${slug}`, null);
  const img = withLogo.text.match(/<img[^>]*class="capp-store-logo"[^>]*>/)?.[0] ?? "";
  check("ficha pública mostra o logo da loja", withLogo.status === 200 && img.includes(`/storage/v1/object/public/store-logos/${logoPath}`), `HTTP ${withLogo.status} ${img}`);
  const noLogo = await page(STORE_HOST, `/ficha/${slugB}`, null);
  check("sem logo mostra as iniciais", noLogo.status === 200 && /<span class="capp-store-logo" aria-hidden="true">LT<\/span>/.test(noLogo.text) && !/<img[^>]*capp-store-logo/.test(noLogo.text), `HTTP ${noLogo.status}`);

  // 5. Forms of the street team in pages of 25.
  const coord = await makeUser("rua-coord33");
  check("admin cadastra coordenador de rua", (await rpc(A, "set_field_agent", { p_user_id: coord.id, p_kind: "coordinator", p_full_name: `Coord QA ${tag}`, p_rate_bps: 200, p_phone: null, p_override_bps: 0, p_active: true, p_coordinator_id: null })).ok);
  const name = (i) => `Ficha QA ${tag} n${String(i).padStart(2, "0")}`;
  const rows = Array.from({ length: 26 }, (_, i) => ({ store_id: storeId, field_agent_id: coord.id, full_name: name(i + 1), cpf: freshCpf(), phone: `119${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, consent_at: new Date(Date.now() - (26 - i) * 1000).toISOString(), created_at: new Date(Date.now() - (26 - i) * 1000).toISOString() }));
  check("26 fichas criadas", (await service("POST", "/rest/v1/pre_applications", rows, { Prefer: "return=minimal" })).ok);
  const paged = await rpc(coord.session, "field_forms_page", { p_limit: 25 });
  check("RPC devolve 25 + 1 para saber se há mais", Array.isArray(paged.data) && paged.data.length === 26, JSON.stringify(paged.data).slice(0, 120));
  check("loja não usa a lista da equipe de rua", !(await rpc(S, "field_forms_page", { p_limit: 25 })).ok);
  const count = (text) => Array.from({ length: 26 }, (_, i) => name(i + 1)).filter((n) => text.includes(n)).length;
  const first = await page(STORE_HOST, "/rua", coord.session);
  check("primeira página mostra 25 e Carregar mais", first.status === 200 && count(first.text) === 25 && first.text.includes("Carregar mais fichas") && first.text.includes("/rua?fichas=50"), `HTTP ${first.status} ${count(first.text)}`);
  check("a mais antiga fica para depois", !first.text.includes(name(1)));
  const more = await page(STORE_HOST, "/rua?fichas=50", coord.session);
  check("?fichas=50 mostra as 26 sem Carregar mais", more.status === 200 && count(more.text) === 26 && !more.text.includes("Carregar mais fichas"), `HTTP ${more.status} ${count(more.text)}`);

  // 6. Searches with a full CPF answer with a redirect to a sealed reference.
  const sealedSearch = async (host, path, s, label) => {
    const r = await page(host, path, s);
    check(`${label}: 307 sem o CPF`, r.status === 307 && r.location.includes("ref=") && !r.location.includes(cpf), `${r.status} ${r.location}`);
    if (r.status !== 307) return;
    const next = await page(host, r.location, s);
    check(`${label}: endereço selado abre`, next.status === 200 && !next.text.includes("Não foi possível carregar esta tela"), `HTTP ${next.status}`);
  };
  await sealedSearch(ADMIN_HOST, `/operador/consultas?documento=${cpf}`, A, "consultas do operador");
  await sealedSearch(STORE_HOST, `/loja/busca?q=${cpf}`, S, "busca da loja");
  await sealedSearch(ADMIN_HOST, `/operador/fila?q=${cpf}`, A, "fila do operador");
  await sealedSearch(ADMIN_HOST, `/operador/solicitacoes?q=${cpf}`, A, "solicitações do operador");
  await sealedSearch(STORE_HOST, `/loja/solicitacoes?q=${cpf}`, S, "solicitações da loja");
  await sealedSearch(STORE_HOST, `/loja/fichas?q=${cpf}`, S, "fichas da loja");
  const plain = await page(STORE_HOST, "/loja/busca?q=Cliente", S);
  check("busca por nome continua sem redirecionar", plain.status === 200, `HTTP ${plain.status}`);
} catch (error) {
  const cause = error?.cause?.code ?? error?.cause?.message;
  const stack = error instanceof Error ? error.stack?.split("\n").slice(0, 4).join(" | ") : "";
  check("execução", false, `${error instanceof Error ? error.message : String(error)}${cause ? ` (${cause})` : ""}${stack ? `: ${stack}` : ""}`);
} finally {
  if (originalOverdue !== null) {
    const now = (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=overdue_reminder_days")).data?.[0]?.overdue_reminder_days;
    if (JSON.stringify(now) !== JSON.stringify(originalOverdue)) await service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", { overdue_reminder_days: originalOverdue }, { Prefer: "return=minimal" });
  }
  if (logoPath) await service("DELETE", "/storage/v1/object/store-logos", { prefixes: [logoPath] });
  if (storeId) {
    // cleanup-storage.mjs does not cover the application-chat bucket.
    const paths = ((await service("GET", `/rest/v1/application_message_attachments?store_id=eq.${storeId}&select=object_path`)).data ?? []).map((row) => row.object_path);
    if (paths.length) await service("DELETE", "/storage/v1/object/application-chat", { prefixes: paths });
  }
  // Alerts this run sent to real operators (settings changes have no store).
  if (adminSession) await service("DELETE", `/rest/v1/user_notifications?created_at=gte.${encodeURIComponent(startedAt)}&store_id=is.null&event_type=eq.sensitive.action&details->>action=eq.settings.changed`);
}
console.log(results.join("\n")); console.log(`\n${results.length - failures}/${results.length} ok`);
