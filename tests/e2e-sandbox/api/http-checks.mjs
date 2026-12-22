// Fase 2: checks HTTP contra o sandbox remoto. Rode somente dentro da VPS, depois de SANDBOX READY.
// As variáveis são carregadas pelo shell a partir de /opt/credmais-sandbox/private/*.env; este script nunca as grava.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`precondition: ${name} is required`);
  return value;
};
const APP = required("SANDBOX_BASE_URL").replace(/\/$/, "");
const SUPABASE = required("SANDBOX_API_URL").replace(/\/$/, "");
const ANON = required("SANDBOX_ANON_KEY");
const SERVICE = required("SANDBOX_SERVICE_KEY");
const tag = `api-${Date.now().toString(36)}`;
const checks = [];
let failures = 0;
const check = (name, ok, evidence = "") => {
  checks.push(`${ok ? "OK  " : "FAIL"} ${name}${!ok && evidence ? ` — ${String(evidence).slice(0, 240)}` : ""}`);
  if (!ok) failures++;
};
const parsedBody = async (response) => {
  const text = await response.text();
  try { return text ? JSON.parse(text) : null; } catch { return text; }
};
const request = async (url, options = {}) => {
  const response = await fetch(url, { redirect: "manual", ...options });
  return { response, body: await parsedBody(response) };
};
const app = (path, options = {}) => request(`${APP}${path}`, { ...options, headers: { Origin: APP, ...options.headers } });
const supabase = (method, path, { token = ANON, body, headers = {}, key = ANON } = {}) => request(`${SUPABASE}${path}`, {
  method,
  headers: { apikey: key, Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const service = (method, path, body, headers = {}) => supabase(method, path, { token: SERVICE, key: SERVICE, body, headers });
const rpc = (name, body, options = {}) => supabase("POST", `/rest/v1/rpc/${name}`, { ...options, body });
const apiHeaders = (key, extra = {}) => ({ Authorization: `Bearer ${key}`, "cf-connecting-ip": "127.0.0.1", ...extra });
const partner = (path, options = {}) => app(`/api/v1${path}`, { ...options, headers: apiHeaders(options.key ?? partner.key, options.headers) });

function validCpf(seed = String(Date.now()).replace(/\D/g, "")) {
  const digits = seed.padStart(9, "0").slice(-9).split("").map(Number);
  for (let factor = 10; factor <= 11; factor++) digits.push((digits.reduce((sum, digit, index) => sum + digit * (factor - index), 0) * 10) % 11 % 10);
  return digits.join("");
}
function accountCandidates(value) {
  if (!value || typeof value !== "object") return [];
  if (typeof value.email === "string" && typeof value.password === "string") return [value];
  return Object.values(value).flatMap(accountCandidates);
}
function readAccount(kind) {
  const path = process.env.SANDBOX_ACCOUNTS_FILE ?? "/opt/credmais-sandbox/private/accounts.json";
  const raw = JSON.parse(readFileSync(path, "utf8"));
  const named = raw?.[kind] ?? raw?.[kind === "store" ? "loja" : "admin"];
  const candidates = accountCandidates(named).concat(accountCandidates(raw));
  const selected = candidates.find((item) => new RegExp(kind === "store" ? "loja|store|respons" : "admin|operador", "i").test(`${item.email} ${item.name ?? ""}`)) ?? candidates[0];
  if (!selected) throw new Error(`precondition: ${kind} account not found in accounts.json`);
  return selected;
}
function psql(query) {
  const env = { ...process.env, PGPASSWORD: process.env.POSTGRES_PASSWORD ?? process.env.POSTGRES_PASS ?? "postgres" };
  return execFileSync("psql", ["-h", "127.0.0.1", "-p", "54322", "-U", "postgres", "-d", "postgres", "-At", "-c", query], { env, encoding: "utf8" }).trim();
}
async function smsCode(afterMs) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = psql(`select code from sandbox_ops.sms_outbox where created_at >= to_timestamp(${afterMs / 1000}) order by created_at desc limit 1`);
    if (/^\d{6}$/.test(code)) return code;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("precondition: SMS MFA code was not captured by sandbox_ops.capture_sms");
}
async function loginAccount(kind) {
  const account = readAccount(kind);
  const login = await supabase("POST", "/auth/v1/token?grant_type=password", { body: { email: account.email, password: account.password } });
  if (!login.response.ok || !login.body?.access_token) throw new Error(`login ${kind} failed: HTTP ${login.response.status}`);
  let session = login.body;
  const user = await supabase("GET", "/auth/v1/user", { token: session.access_token });
  const factor = (user.body?.factors ?? []).find((item) => item.status === "verified");
  if (!factor?.id) throw new Error(`precondition: ${kind} account has no verified MFA factor`);
  const challengedAt = Date.now();
  const challenge = await supabase("POST", `/auth/v1/factors/${factor.id}/challenge`, { token: session.access_token, body: factor.factor_type === "phone" ? { factorId: factor.id, channel: "sms" } : { factorId: factor.id } });
  if (!challenge.response.ok || !challenge.body?.id) throw new Error(`MFA challenge ${kind} failed: HTTP ${challenge.response.status}`);
  const code = await smsCode(challengedAt);
  const verified = await supabase("POST", `/auth/v1/factors/${factor.id}/verify`, {
    token: session.access_token, body: { challenge_id: challenge.body.id, code },
  });
  if (!verified.response.ok || !verified.body?.access_token) throw new Error(`MFA verify ${kind} failed: HTTP ${verified.response.status}`);
  session = { ...session, ...verified.body };
  return session;
}
function sessionUserId(session) {
  const payload = session.access_token?.split(".")[1];
  return payload ? JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).sub : null;
}
function cookieFrom(response) {
  const values = response.headers.getSetCookie?.() ?? (response.headers.get("set-cookie") ? [response.headers.get("set-cookie")] : []);
  return values.map((value) => value.split(";", 1)[0]).join("; ");
}

let storeSession, storeId, storeUserId, apiKey, apiKeyId, testProductId, testCustomerId, apiCustomerId, testCpf, portalCpf, portalToken, portalCookie, isolationProductId, isolationStoreId;
try {
  storeSession = await loginAccount("store");
  storeUserId = sessionUserId(storeSession);
  const memberships = await service("GET", `/rest/v1/user_memberships?user_id=eq.${storeUserId}&role=eq.store_admin&active=eq.true&select=store_id&limit=1`);
  storeId = process.env.SANDBOX_STORE_ID ?? memberships.body?.[0]?.store_id;
  if (!storeId) throw new Error("precondition: store admin has no active store");

  const keyRequest = randomUUID();
  const scopes = ["clientes:ler", "clientes:gravar", "produtos:ler", "produtos:gravar", "solicitacoes:ler", "vendas:ler", "antecipacoes:ler"];
  const created = await rpc("create_store_api_key", {
    p_store_id: storeId, p_request_id: keyRequest, p_name: `sandbox HTTP ${tag}`, p_environment: "test", p_scopes: scopes,
  }, { token: storeSession.access_token, headers: { "x-active-store": storeId } });
  apiKey = created.body;
  check("cria chave de parceiro test", created.response.ok && /^cmp_test_[A-Za-z0-9_-]{43}$/.test(apiKey), `HTTP ${created.response.status}`);
  if (!apiKey) throw new Error("API key creation did not return a credential");
  const listed = await rpc("list_store_api_keys", { p_store_id: storeId }, { token: storeSession.access_token, headers: { "x-active-store": storeId } });
  apiKeyId = listed.body?.find((row) => apiKey.startsWith(row.prefix))?.id;
  if (!apiKeyId) throw new Error("created API key was not listed");
  partner.key = apiKey;

  const unauth = await app("/api/v1/catalogo?desde=2020-01-01T00:00:00-03:00");
  check("API sem chave retorna problema 401", unauth.response.status === 401 && unauth.body?.code === "invalid_key" && (unauth.response.headers.get("content-type") ?? "").includes("problem+json"), `HTTP ${unauth.response.status}`);
  const malformed = await app("/api/v1/catalogo?desde=2020-01-01T00:00:00-03:00", { headers: apiHeaders("cmp_test_invalido") });
  check("chave malformada não acessa API", malformed.response.status === 401 && malformed.body?.code === "invalid_key", `HTTP ${malformed.response.status}`);
  const openapi = await app("/api/v1/openapi.json");
  check("OpenAPI público tem formato JSON", openapi.response.status === 200 && Array.isArray(openapi.body?.servers) && openapi.body?.paths?.["/api/v1/produtos"], `HTTP ${openapi.response.status}`);
  const invalidQuery = await partner("/catalogo?desde=invalid&limite=0");
  check("query inválida retorna 400 padronizado", invalidQuery.response.status === 400 && invalidQuery.body?.code === "invalid_query", `HTTP ${invalidQuery.response.status}`);

  testCpf = validCpf();
  const productPayload = { name: `Produto API ${tag}`, sku: `sku-${tag}`, brand: "QA", price_cents: 12345, kind: "product" };
  const productKey = `product-${tag}`;
  const product1 = await partner("/produtos", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": productKey }, body: JSON.stringify(productPayload) });
  check("API cria produto com centavos inteiros", product1.response.status === 200 && /^[0-9a-f-]{36}$/i.test(product1.body?.import_id ?? "") && Number.isInteger(product1.body?.created), `HTTP ${product1.response.status}`);
  const apiProduct = await service("GET", `/rest/v1/store_products?store_id=eq.${storeId}&sku=eq.${encodeURIComponent(productPayload.sku)}&select=id&limit=1`);
  testProductId = apiProduct.body?.[0]?.id;
  const product2 = await partner("/produtos", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": productKey }, body: JSON.stringify(productPayload) });
  check("produto repetido é idempotente", product2.response.status === 200 && product2.response.headers.get("idempotency-replayed") === "true", `HTTP ${product2.response.status}`);
  const productConflict = await partner("/produtos", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": productKey }, body: JSON.stringify({ ...productPayload, price_cents: 12346 }) });
  check("mesma chave com outro produto retorna 409", productConflict.response.status === 409 && productConflict.body?.code === "idempotency_conflict", `HTTP ${productConflict.response.status}`);
  const productLookup = await partner(`/produtos?sku=${encodeURIComponent(productPayload.sku)}`);
  check("produto retorna preço em centavos", productLookup.response.status === 200 && productLookup.body?.price_cents === 12345, `HTTP ${productLookup.response.status}`);
  const products = await partner("/catalogo?desde=2020-01-01T00:00:00-03:00&limite=100");
  check("lista de produtos tem formato paginado", products.response.status === 200 && Array.isArray(products.body?.data) && Object.hasOwn(products.body, "next_cursor"), `HTTP ${products.response.status} ${JSON.stringify(products.body)}`);

  const customerPayload = { full_name: `Cliente API ${tag}`, cpf: testCpf, phone: "15555550100", email: `${tag}@example.com` };
  const noBasis = await partner("/clientes", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": `customer-no-basis-${tag}` }, body: JSON.stringify(customerPayload) });
  check("cliente exige confirmação de base legal", noBasis.response.status === 400 && noBasis.body?.code === "legal_basis_required", `HTTP ${noBasis.response.status}`);
  const customerKey = `customer-${tag}`;
  const customer1 = await partner("/clientes", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": customerKey, "x-legal-basis-confirmed": "true" }, body: JSON.stringify(customerPayload) });
  check("API cria cliente com base legal", customer1.response.status === 200 && /^[0-9a-f-]{36}$/i.test(customer1.body?.import_id ?? ""), `HTTP ${customer1.response.status}`);
  const apiCustomer = await service("GET", `/rest/v1/customers?store_id=eq.${storeId}&cpf=eq.${testCpf}&select=id&limit=1`);
  apiCustomerId = apiCustomer.body?.[0]?.id;
  const customer2 = await partner("/clientes", { method: "POST", headers: { "content-type": "application/json", "idempotency-key": customerKey, "x-legal-basis-confirmed": "true" }, body: JSON.stringify(customerPayload) });
  check("cliente repetido é idempotente", customer2.response.status === 200 && customer2.response.headers.get("idempotency-replayed") === "true", `HTTP ${customer2.response.status}`);
  const customerLookup = await partner(`/clientes/${testCpf}`);
  check("consulta de cliente retorna formato sem CPF", customerLookup.response.status === 200 && typeof customerLookup.body?.id === "string" && typeof customerLookup.body?.full_name === "string" && typeof customerLookup.body?.phone === "string" && typeof customerLookup.body?.updated_at === "string" && !Object.hasOwn(customerLookup.body, "cpf"), `HTTP ${customerLookup.response.status} ${JSON.stringify(customerLookup.body)}`);
  const customers = await partner("/clientes?desde=2020-01-01T00:00:00-03:00&limite=100");
  check("lista de clientes é paginada", customers.response.status === 200 && Array.isArray(customers.body?.data) && Object.hasOwn(customers.body, "next_cursor"), `HTTP ${customers.response.status}`);
  const limitedScope = await partner("/parcelas?desde=2020-01-01T00:00:00-03:00");
  check("escopo ausente não atravessa autorização", limitedScope.response.status === 403 && limitedScope.body?.code === "insufficient_scope", `HTTP ${limitedScope.response.status}`);

  const other = await service("GET", `/rest/v1/stores?select=id&id=neq.${storeId}&limit=1`);
  isolationStoreId = other.body?.[0]?.id;
  if (isolationStoreId) {
    const otherProduct = await service("POST", "/rest/v1/store_products", { store_id: isolationStoreId, created_by: storeUserId, name: `Produto isolamento ${tag}`, price_cents: 23456, entry_cents: 0, installment_count: 1, payment_frequency: "monthly", active: true });
    isolationProductId = otherProduct.body?.[0]?.id;
    const isolation = await partner("/catalogo?desde=2020-01-01T00:00:00-03:00&limite=100");
    check("API não vaza produto de outra loja", isolation.response.status === 200 && !isolation.body.data.some((row) => row.sku === `isolamento-${tag}` || row.name === `Produto isolamento ${tag}`), `HTTP ${isolation.response.status} ${JSON.stringify(isolation.body)}`);
  } else {
    check("precondition loja independente para prova de isolamento", false, "nenhuma segunda loja disponível no sandbox");
  }

  portalCpf = validCpf(String(Number(testCpf) + 1));
  const customerRow = await service("POST", "/rest/v1/customers", { store_id: storeId, created_by: storeUserId, full_name: `Cliente portal ${tag}`, cpf: portalCpf, birth_date: "1990-01-01", phone: `119${String(Date.now()).slice(-8)}`, email: `${tag}-portal@example.com` }, { Prefer: "return=representation" });
  testCustomerId = customerRow.body?.[0]?.id;
  portalToken = randomBytes(32).toString("base64url");
  const started = await rpc("start_customer_login_link", { p_cpf: portalCpf, p_token_hash: createHash("sha256").update(portalToken).digest("hex") }, { token: SERVICE, key: SERVICE });
  check("cria link de cliente no sandbox", started.response.ok && started.body === "ok", `HTTP ${started.response.status}`);
  const invalidLink = await app("/api/cliente/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: "x" }) });
  check("link de cliente inválido retorna 400", invalidLink.response.status === 400 && invalidLink.body?.error === "invalid", `HTTP ${invalidLink.response.status}`);
  const noCustomerSession = await app("/api/cliente/meus-dados");
  check("portal sem sessão retorna 401", noCustomerSession.response.status === 401, `HTTP ${noCustomerSession.response.status}`);
  const portalLogin = await app("/api/cliente/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: portalToken, remember: false }) });
  portalCookie = cookieFrom(portalLogin.response);
  check("link de cliente abre sessão httpOnly", portalLogin.response.status === 200 && portalCookie.includes("__Host-cmp_cliente="), `HTTP ${portalLogin.response.status}`);
  const exportData = await app("/api/cliente/meus-dados", { headers: { cookie: portalCookie } });
  check("portal exporta somente o cliente autenticado", exportData.response.status === 200 && exportData.body?.cpf === portalCpf, `HTTP ${exportData.response.status}`);
  const replayLink = await app("/api/cliente/link", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: portalToken }) });
  check("link de cliente é de uso único", replayLink.response.status === 401, `HTTP ${replayLink.response.status}`);

  const cronRoutes = ["analise-ia", "asaas-webhooks", "boletos", "bureau", "importacoes", "notificacoes", "pausa", "pix-automatico", "repasses", "resumos", "retencao", "saude", "webhooks-lojas"];
  for (const route of cronRoutes) {
    const unauthorized = await app(`/api/cron/${route}`, { method: "POST" });
    check(`cron ${route} rejeita chamada sem token`, unauthorized.response.status === 401, `HTTP ${unauthorized.response.status}`);
  }
  const cronSecret = process.env.CRON_SECRET ?? process.env.SANDBOX_CRON_SECRET;
  if (cronSecret) {
    const health = await app("/api/cron/saude", { method: "POST", headers: { Authorization: `Bearer ${cronSecret}` }, body: "ok " + new Date().toISOString() });
    check("cron saúde aceita token de teste", health.response.status !== 401 && health.response.status !== 403, `HTTP ${health.response.status}`);
  } else check("precondition token de cron carregado", false, "CRON_SECRET/SANDBOX_CRON_SECRET ausente");

  const asaasWebhook = await app("/api/webhooks/asaas", { method: "POST", headers: { "content-type": "application/json", "asaas-access-token": "invalid" }, body: JSON.stringify({ event: "PAYMENT_RECEIVED" }) });
  check("webhook Asaas sem assinatura válida é bloqueado ou não configurado", [401, 503].includes(asaasWebhook.response.status), `HTTP ${asaasWebhook.response.status}`);
  const authSms = await app("/api/webhooks/auth-sms", { method: "POST", headers: { "content-type": "application/json", "webhook-id": "test", "webhook-timestamp": String(Math.floor(Date.now() / 1000)), "webhook-signature": "v1,invalid" }, body: JSON.stringify({}) });
  check("webhook Auth SMS sem assinatura válida retorna 401", authSms.response.status === 401, `HTTP ${authSms.response.status}`);
} catch (error) {
  check("execução da fase HTTP", false, error instanceof Error ? error.message : String(error));
} finally {
  if (portalCookie) await app("/api/cliente/sair", { method: "POST", headers: { cookie: portalCookie } }).catch(() => undefined);
  if (portalCpf) await service("DELETE", `/rest/v1/customer_login_links?cpf=eq.${portalCpf}`).catch(() => undefined);
  if (portalCpf) await service("DELETE", `/rest/v1/customer_sessions?cpf=eq.${portalCpf}`).catch(() => undefined);
  if (testCustomerId) await service("DELETE", `/rest/v1/customers?id=eq.${testCustomerId}`).catch(() => undefined);
  if (apiCustomerId) await service("DELETE", `/rest/v1/customers?id=eq.${apiCustomerId}`).catch(() => undefined);
  if (testProductId) await service("DELETE", `/rest/v1/store_products?id=eq.${testProductId}`).catch(() => undefined);
  if (isolationProductId) await service("DELETE", `/rest/v1/store_products?id=eq.${isolationProductId}`).catch(() => undefined);
  if (apiKeyId && storeSession && storeId) await rpc("revoke_store_api_key", { p_store_id: storeId, p_key_id: apiKeyId }, { token: storeSession.access_token, headers: { "x-active-store": storeId } }).catch(() => undefined);
}
console.log(checks.join("\n"));
console.log(`\n${checks.length - failures}/${checks.length} checks ok`);
process.exitCode = failures ? 1 : 0;
