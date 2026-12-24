// Helpers compartilhados para os testes E2E do fluxo completo de venda no sandbox.
// NUNCA executar contra produção. Nunca imprimir senhas, chaves, tokens ou códigos MFA.
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";

const SANDBOX_ROOT = "/opt/credmais-sandbox";

/** Carrega variáveis de ambiente do arquivo privado do sandbox se ainda não estiverem no processo. */
export function loadSandboxEnv() {
  const envFile = `${SANDBOX_ROOT}/private/app.env`;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL && existsSync(envFile)) {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const idx = trimmed.indexOf("=");
      if (idx <= 0) continue;
      const key = trimmed.slice(0, idx).trim();
      let val = trimmed.slice(idx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) process.env[key] = val;
    }
  }
}

/** Confirma que estamos rodando exclusivamente no sandbox, nunca em produção. */
export function assertSandboxGuard() {
  loadSandboxEnv();
  const host = hostname();
  if (host !== "srv2261658" || !existsSync(`${SANDBOX_ROOT}/SANDBOX`)) {
    throw new Error(`Guarda de segurança: este script só pode rodar na VPS sandbox (srv2261658 com ${SANDBOX_ROOT}/SANDBOX). Host atual: ${host}`);
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):54321\/?$/.test(url) && !url.includes("qa-api.credcompras.com")) {
    throw new Error(`Guarda de segurança: NEXT_PUBLIC_SUPABASE_URL fora do sandbox (${url})`);
  }
}

export function getConfig() {
  assertSandboxGuard();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/\/+$/, "");
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  const cronSecret = process.env.CRON_SECRET || secretKey;
  if (!supabaseUrl || !anonKey || !secretKey) {
    throw new Error("Variáveis NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ou SUPABASE_SECRET_KEY ausentes.");
  }
  const defaultLocal = process.env.E2E_BASE_URL || process.env.APP_URL || "http://127.0.0.1:3100";
  const storeBase = (process.env.E2E_STORE_BASE || (process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : defaultLocal)).replace(/\/+$/, "");
  const adminBase = (process.env.E2E_ADMIN_BASE || (process.env.ADMIN_HOST ? `https://${process.env.ADMIN_HOST}` : defaultLocal)).replace(/\/+$/, "");
  const appBase = (process.env.E2E_APP_BASE || defaultLocal).replace(/\/+$/, "");
  const accountsPath = `${SANDBOX_ROOT}/private/accounts.json`;
  const accounts = JSON.parse(readFileSync(accountsPath, "utf8"));
  return {
    supabaseUrl,
    anonKey,
    secretKey,
    cronSecret,
    appBase,
    storeBase,
    adminBase,
    accounts,
    contractIdentityCaptureEnabled: process.env.CONTRACT_IDENTITY_CAPTURE_ENABLED === "1",
    asaasConfigured: Boolean(process.env.ASAAS_API_KEY && process.env.ASAAS_ENV),
  };
}

/** Data no fuso America/Sao_Paulo com deslocamento em dias (YYYY-MM-DD). */
export function dayInBrazil(offsetDays = 0) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
    new Date(Date.now() + offsetDays * 86_400_000),
  );
}

/** Calcula vencimento mensal igual a src/lib/billing/payment-terms.ts:monthlyDueDate. */
export function monthlyDueDate(firstDueOn, offset) {
  const first = new Date(`${firstDueOn}T00:00:00.000Z`);
  const firstDay = first.getUTCDate();
  const monthStart = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + offset, 1));
  const daysInMonth = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), Math.min(firstDay, daysInMonth)))
    .toISOString()
    .slice(0, 10);
}

/** Calcula parcelas exatamente como src/lib/billing/payment-terms.ts e private.apply_decision. */
export function expectedInstallmentTerms({ saleAmountCents, entryCents, count, rateBps }) {
  const surchargePerInstallmentCents = Math.round((saleAmountCents * rateBps) / 10000);
  const principalCents = saleAmountCents - entryCents;
  const totalCents = principalCents + surchargePerInstallmentCents * count;
  const installmentCents = Math.ceil(totalCents / count);
  const base = Math.floor(totalCents / count);
  const remainder = totalCents % count;
  // Distribuição de centavos: primeiras `remainder` parcelas recebem base + 1 (ou conferência da soma).
  const schedule = Array.from({ length: count }, (_, idx) => (idx < remainder ? base + 1 : base));
  return { surchargePerInstallmentCents, principalCents, totalCents, installmentCents, schedule };
}

/** Gera um CPF válido aleatório para dados de teste isolados. */
export function freshCpf() {
  while (true) {
    const digits = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
    if (new Set(digits).size === 1) continue;
    for (const n of [9, 10]) {
      const sum = digits.reduce((acc, d, i) => acc + d * (n + 1 - i), 0);
      digits.push(((sum * 10) % 11) % 10);
    }
    if (new Set(digits).size > 1) return digits.join("");
  }
}

export function formatCpf(cpf) {
  return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function customerLoginCodeHash(cronSecret, cpf, code) {
  return createHmac("sha256", cronSecret).update(`cliente:${cpf}:${code}`).digest("hex");
}

/** Meses anteriores no formato YYYY-MM-01 para os 3 extratos bancários obrigatórios. */
export function lastThreeStatementMonths() {
  return [1, 2, 3].map((monthsAgo) => {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - monthsAgo);
    return `${d.toISOString().slice(0, 7)}-01`;
  });
}

/** Cria imagens PNG válidas sintéticas (1x1) com cores distintas para gerar hashes SHA-256 diferentes. */
export function makePngBytes(variant = 0) {
  // Uma imagem para o documento e dois conjuntos de três fotos sem repetição.
  const samples = [
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGMwMjL6DwACxgGWozsS0AAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4xsDwHwAEnAHm6+EMdgAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgeMbwHwADtgHmMVwkbQAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYHj2HwAC0AHmcg7lXAAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGN4vUDuPwAGzAKp8Zrf+AAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGOQW/D6PwAFMgKpdAv1UgAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNYIPf6PwAFtAKpguiIJAAAAABJRU5ErkJggg==",
  ];
  return Uint8Array.from(Buffer.from(samples[variant % samples.length], "base64"));
}

/** Executa SQL somente-leitura no Postgres local do sandbox (127.0.0.1:54322). */
export function psqlQuery(sql) {
  return execFileSync(
    "psql",
    ["-h", "127.0.0.1", "-p", "54322", "-U", "postgres", "-d", "postgres", "-X", "-qAt", "-c", sql],
    { encoding: "utf8", env: { ...process.env, PGPASSWORD: process.env.SANDBOX_PGPASSWORD || "postgres" } },
  ).trim();
}

/** Cria cliente HTTP para Supabase REST/Auth/Storage e páginas Next.js do sandbox. */
export function createSandboxClient(cfg) {
  async function supa(method, path, { token, key = cfg.anonKey, body, headers = {} } = {}) {
    const raw = body instanceof Uint8Array;
    const res = await fetch(`${cfg.supabaseUrl}${path}`, {
      method,
      headers: {
        apikey: key,
        Authorization: `Bearer ${token ?? key}`,
        ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, ok: res.ok, data, headers: res.headers };
  }

  const service = (method, path, body, headers = {}) =>
    supa(method, path, { key: cfg.secretKey, token: cfg.secretKey, body, headers });

  const rpc = (session, name, args = {}, extraHeaders = {}) =>
    supa("POST", `/rest/v1/rpc/${name}`, { token: session.access_token, body: args, headers: extraHeaders });

  const srpc = (name, args = {}) =>
    service("POST", `/rest/v1/rpc/${name}`, args);

  const anonRpc = (name, args = {}) =>
    supa("POST", `/rest/v1/rpc/${name}`, { body: args });

  const restGet = (session, query, extraHeaders = {}) =>
    supa("GET", `/rest/v1/${query}`, { token: session.access_token, headers: extraHeaders });

  const restUpsert = (session, table, body, extraHeaders = {}) =>
    supa("POST", `/rest/v1/${table}`, {
      token: session.access_token,
      body,
      headers: { Prefer: "resolution=merge-duplicates,return=representation", ...extraHeaders },
    });

  /** Autentica conta seed (operator ou store) com senha + MFA SMS real via sandbox_ops.sms_outbox. */
  async function signInSeed(accountKey) {
    const acc = cfg.accounts[accountKey];
    if (!acc?.email || !acc?.password || !acc?.phone) {
      throw new Error(`Conta seed '${accountKey}' incompleta em accounts.json.`);
    }
    const login = await supa("POST", "/auth/v1/token?grant_type=password", {
      body: { email: acc.email, password: acc.password },
    });
    if (!login.ok || !login.data?.access_token) {
      throw new Error(`Login por senha falhou para '${accountKey}' (HTTP ${login.status}).`);
    }
    let session = login.data;

    // Lista fatores MFA e faz challenge + verify real com o código capturado em sandbox_ops.sms_outbox.
    const userRes = await supa("GET", "/auth/v1/user", { token: session.access_token });
    const phoneFactor = (userRes.data?.factors ?? []).find((f) => f.factor_type === "phone" && f.status === "verified");
    if (!phoneFactor) {
      throw new Error(`Fator MFA por telefone não encontrado para '${accountKey}'.`);
    }
    const ch = await supa("POST", `/auth/v1/factors/${phoneFactor.id}/challenge`, {
      token: session.access_token,
      body: { channel: "sms" },
    });
    if (!ch.ok || !ch.data?.id) {
      throw new Error(`Challenge MFA falhou para '${accountKey}' (HTTP ${ch.status}).`);
    }
    const digits = acc.phone.replace(/^\+/, "");
    const code = psqlQuery(
      `select code from sandbox_ops.sms_outbox where phone='${digits}' order by created_at desc limit 1`,
    );
    if (!/^\d{6}$/.test(code)) {
      throw new Error(`Código MFA não encontrado em sandbox_ops.sms_outbox para '${accountKey}'.`);
    }
    const ver = await supa("POST", `/auth/v1/factors/${phoneFactor.id}/verify`, {
      token: session.access_token,
      body: { challenge_id: ch.data.id, code },
    });
    if (!ver.ok || !ver.data?.access_token) {
      throw new Error(`Verificação MFA falhou para '${accountKey}' (HTTP ${ver.status}).`);
    }
    session = ver.data;
    const payload = JSON.parse(Buffer.from(session.access_token.split(".")[1], "base64url").toString("utf8"));
    if (payload.aal !== "aal2") {
      throw new Error(`Sessão de '${accountKey}' não atingiu aal2 (aal=${payload.aal}).`);
    }
    return {
      id: acc.id,
      storeId: acc.store_id ?? null,
      session,
    };
  }

  /** Monta cookie de sessão Supabase SSR exatamente como usado pelo Next.js. */
  function authCookie(session, activeStoreId = null) {
    const projectRef = new URL(cfg.supabaseUrl).hostname.split(".")[0];
    const name = `sb-${projectRef}-auth-token`;
    const encoded = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
    const chunks = encoded.match(/.{1,3180}/g) ?? [encoded];
    const parts = chunks.map((chunk, i) => (chunks.length === 1 ? `${name}=${chunk}` : `${name}.${i}=${chunk}`));
    if (activeStoreId) parts.push(`active_store=${activeStoreId}`);
    return parts.join("; ");
  }

  /** Faz GET numa página HTML do Next.js (sem seguir redirect silenciosamente se redirectManual=true). */
  async function getPage(base, path, { session = null, cookie = "", activeStoreId = null, redirectManual = false } = {}) {
    const headers = {};
    const cookieParts = [];
    if (session) cookieParts.push(authCookie(session, activeStoreId));
    if (cookie) cookieParts.push(cookie);
    if (cookieParts.length) headers.cookie = cookieParts.join("; ");
    const res = await fetch(`${base}${path}`, {
      headers,
      redirect: redirectManual ? "manual" : "follow",
    });
    const rawHtml = await res.text();
    const text = rawHtml.replace(/<!-- -->/g, "").replace(/\u00a0/g, " ");
    return {
      status: res.status,
      ok: res.ok,
      url: res.url,
      location: res.headers.get("location"),
      headers: res.headers,
      text,
      broken: text.includes("Não foi possível carregar esta tela") || text.includes("Application error"),
      redirected: res.redirected || [301, 302, 303, 307, 308].includes(res.status),
    };
  }

  /** Extrai pares nome=valor dos headers Set-Cookie de uma resposta fetch. */
  function extractCookies(res) {
    const raw = typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")] : []);
    const map = {};
    for (const line of raw) {
      const pair = line.split(";")[0]?.trim();
      if (!pair) continue;
      const eq = pair.indexOf("=");
      if (eq > 0) map[pair.slice(0, eq)] = pair.slice(eq + 1);
    }
    return map;
  }

  /** Faz upload de documento de crédito para o bucket application-documents como loja. */
  async function uploadAppDoc(storeSession, storeId, appId, docType, { mime = "image/png", bytes = makePngBytes(0), statementMonth = null } = {}) {
    const ext = mime === "image/jpeg" ? "jpg" : mime === "application/pdf" ? "pdf" : "png";
    const path = `${storeId}/${appId}/${randomUUID()}.${ext}`;
    const res = await supa("POST", `/storage/v1/object/application-documents/${path}`, {
      token: storeSession.access_token,
      body: bytes,
      headers: { "Content-Type": mime },
    });
    if (!res.ok) {
      throw new Error(`Upload falhou para ${docType} (HTTP ${res.status}): ${JSON.stringify(res.data).slice(0, 160)}`);
    }
    return {
      document_type: docType,
      file_name: `${docType}.${ext}`,
      mime_type: mime,
      file_size_bytes: bytes.length,
      object_path: path,
      statement_month: statementMonth,
    };
  }

  /** Faz upload do conjunto completo de 6 documentos obrigatórios (sequencial para respeitar guarda 40001). */
  async function uploadFullDocumentSet(storeSession, storeId, appId) {
    const months = lastThreeStatementMonths();
    const docs = [];
    docs.push(await uploadAppDoc(storeSession, storeId, appId, "identity", { mime: "image/png", bytes: makePngBytes(0) }));
    docs.push(await uploadAppDoc(storeSession, storeId, appId, "address", { mime: "image/png", bytes: makePngBytes(1) }));
    for (let i = 0; i < months.length; i++) {
      docs.push(await uploadAppDoc(storeSession, storeId, appId, "bank_statement", {
        mime: "image/png",
        bytes: makePngBytes(i + 2),
        statementMonth: months[i],
      }));
    }
    docs.push(await uploadAppDoc(storeSession, storeId, appId, "payslip", { mime: "image/png", bytes: makePngBytes(3) }));
    return docs;
  }

  /** Cria cliente + rascunho atômico via save_store_application_draft + envia 6 docs via submit_application. */
  async function createAndSubmitApplication(storeSession, storeId, {
    fullName = "Maria Teste Fluxo QA",
    cpf = freshCpf(),
    saleAmountCents = 150000,
    entryCents = 30000,
    installmentCount = 6,
    paymentFrequency = "monthly",
    firstDueOn = dayInBrazil(30),
    description = "Produto Teste Fluxo QA",
    rateBps = null,
  } = {}) {
    let effectiveRate = rateBps;
    if (effectiveRate === null) {
      const { data: settings } = await restGet(
        storeSession,
        "platform_settings?singleton=eq.true&select=default_addon_rate_bps,default_weekly_rate_bps,default_fortnightly_rate_bps",
      );
      const row = settings?.[0];
      effectiveRate = paymentFrequency === "weekly"
        ? (row?.default_weekly_rate_bps ?? 999)
        : paymentFrequency === "fortnightly"
          ? (row?.default_fortnightly_rate_bps ?? 899)
          : (row?.default_addon_rate_bps ?? 1299);
    }
    const terms = expectedInstallmentTerms({
      saleAmountCents,
      entryCents,
      count: installmentCount,
      rateBps: effectiveRate,
    });
    const requestKey = randomUUID();
    const draftRes = await rpc(storeSession, "save_store_application_draft", {
      p_request_key: requestKey,
      p_customer: {
        full_name: fullName,
        cpf,
        birth_date: "1992-06-15",
        phone: "11988887777",
        email: `qa-fluxo-${cpf.slice(-4)}@teste.invalid`,
        postal_code: "01001000",
        address_line: "Praca da Se",
        address_number: "100",
        address_complement: "Sala 2",
        neighborhood: "Se",
        city: "Sao Paulo",
        state: "SP",
        occupation: "Analista",
        monthly_income_cents: 600000,
      },
      p_application: {
        buyer_company: null,
        product_id: null,
        variant_id: null,
        proposed_sale_amount_cents: saleAmountCents,
        proposed_cash_price_cents: null,
        proposed_entry_cents: entryCents,
        proposed_installment_count: installmentCount,
        proposed_installment_cents: terms.installmentCents,
        proposed_payment_frequency: paymentFrequency,
        proposed_first_due_on: firstDueOn,
        sale_description: description,
        customer_waiting: false,
      },
      p_expenses: [{ category: "moradia", monthly_cents: 120000 }],
    }, { "x-active-store": storeId });

    if (!draftRes.ok || typeof draftRes.data !== "string") {
      return { ok: false, stage: "draft", res: draftRes, cpf, requestKey, terms };
    }
    const applicationId = draftRes.data;
    const docs = await uploadFullDocumentSet(storeSession, storeId, applicationId);
    const submitRes = await rpc(
      storeSession,
      "submit_application",
      { p_application_id: applicationId, p_documents: docs },
      { "x-active-store": storeId },
    );
    return {
      ok: submitRes.ok,
      stage: submitRes.ok ? "submitted" : "submit",
      res: submitRes,
      applicationId,
      cpf,
      fullName,
      requestKey,
      terms,
      docs,
    };
  }

  return {
    supa,
    service,
    rpc,
    srpc,
    anonRpc,
    restGet,
    restUpsert,
    signInSeed,
    authCookie,
    getPage,
    extractCookies,
    uploadAppDoc,
    uploadFullDocumentSet,
    createAndSubmitApplication,
  };
}

/** Reporter estruturado com categorias do tester-spec.md: BROKEN, WRONG DATA, MISSING, UNCLEAR, BLOCKED. */
export function createReporter(suiteName) {
  const items = [];
  let section = "";

  function group(title) {
    section = title;
    console.log(`\n=== ${suiteName} :: ${title} ===`);
  }

  function check(name, ok, details = "", meta = {}) {
    const entry = {
      suite: suiteName,
      section,
      name,
      status: ok ? "OK" : (meta.category || "BROKEN"),
      role: meta.role || "",
      expected: meta.expected || "",
      actual: meta.actual || details,
      fileLine: meta.fileLine || "",
    };
    items.push(entry);
    const prefix = ok ? "OK     " : `${entry.status.padEnd(7)}`;
    const suffix = ok ? "" : ` — ${details}${entry.fileLine ? ` [${entry.fileLine}]` : ""}`;
    console.log(`${prefix} | ${name}${suffix}`);
    return ok;
  }

  function blocked(name, reason, meta = {}) {
    const entry = {
      suite: suiteName,
      section,
      name,
      status: "BLOCKED",
      role: meta.role || "",
      expected: meta.expected || "Integração externa não configurada no sandbox",
      actual: reason,
      fileLine: meta.fileLine || "",
    };
    items.push(entry);
    console.log(`BLOCKED | ${name} — ${reason}${entry.fileLine ? ` [${entry.fileLine}]` : ""}`);
  }

  function summary() {
    const okCount = items.filter((i) => i.status === "OK").length;
    const blockedCount = items.filter((i) => i.status === "BLOCKED").length;
    const failItems = items.filter((i) => i.status !== "OK" && i.status !== "BLOCKED");
    console.log(`\n--- RESUMO ${suiteName}: ${okCount} OK | ${failItems.length} FALHAS | ${blockedCount} BLOCKED (total ${items.length}) ---`);
    if (failItems.length > 0) {
      console.log("Falhas detectadas:");
      for (const f of failItems) {
        console.log(`  - [${f.status}] (${f.section}${f.role ? ` / ${f.role}` : ""}) ${f.name}: ${f.actual}${f.fileLine ? ` (${f.fileLine})` : ""}`);
      }
    }
    return { suite: suiteName, okCount, failCount: failItems.length, blockedCount, items };
  }

  return { group, check, blocked, summary, items };
}
