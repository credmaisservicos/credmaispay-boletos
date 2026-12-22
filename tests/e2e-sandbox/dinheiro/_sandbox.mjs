/**
 * Helper compartilhado da suíte E2E de sandbox — área: Dinheiro e Cobrança.
 *
 * Pré-condições de segurança:
 * - Executa SOMENTE na VPS sandbox (`srv2261658`) com marcador `/opt/credmais-sandbox/SANDBOX`.
 * - Nunca toca produção (`credmais-vps`), nunca imprime senhas, tokens ou códigos MFA.
 * - Todos os registros criados carregam uma tag única (`din-<tag>`) e são removidos em `cleanup()`.
 * - Contas seeded (`qa-sandbox-admin@example.com`, `qa-sandbox-loja@example.com`) e a loja
 *   `loja-teste-qa-sandbox` nunca são removidas nem alteradas permanentemente.
 */
import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { hostname } from "node:os";

export const SANDBOX_ROOT = "/opt/credmais-sandbox";
export const SUPABASE_URL = process.env.SUPABASE_INTERNAL_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
export const PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || SUPABASE_URL;
export const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
export const SECRET_KEY = process.env.SUPABASE_SECRET_KEY || "";
export const CRON_SECRET = process.env.CRON_SECRET || "";
export const APP_URL = process.env.SANDBOX_APP_URL || "http://127.0.0.1:3100";

export function assertSandboxEnvironment() {
  assert.equal(hostname(), "srv2261658", "Recusado: só pode rodar na VPS sandbox (srv2261658)");
  assert.ok(existsSync(`${SANDBOX_ROOT}/SANDBOX`), "Recusado: marcador /opt/credmais-sandbox/SANDBOX ausente");
  assert.ok(
    SUPABASE_URL.startsWith("http://127.0.0.1:") || SUPABASE_URL.startsWith("https://qa-api."),
    `Recusado: SUPABASE_URL não parece sandbox (${SUPABASE_URL})`,
  );
  assert.ok(ANON_KEY && SECRET_KEY, "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY e SUPABASE_SECRET_KEY obrigatórios");
}

export const dayBrazil = (offsetDays = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(Date.now() + offsetDays * 86_400_000));

export const monthBrazil = () => dayBrazil(0).slice(0, 7);

export const randomCpf = () => {
  const digits = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10));
  if (new Set(digits).size === 1) digits[8] = (digits[8] + 1) % 10;
  for (const len of [9, 10]) {
    const sum = digits.reduce((acc, d, i) => acc + d * (len + 1 - i), 0);
    digits.push((sum * 10) % 11 % 10);
  }
  return digits.join("");
};

export const randomPhone = () => `119${String(Math.floor(10_000_000 + Math.random() * 89_999_999))}`;

export async function supaCall(method, path, { token, key = ANON_KEY, body, headers = {} } = {}) {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token ?? key}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}

export const service = (method, path, body, headers = { Prefer: "return=representation" }) =>
  supaCall(method, path, { key: SECRET_KEY, token: SECRET_KEY, body, headers });

export const srpc = (name, args = {}) =>
  supaCall("POST", `/rest/v1/rpc/${name}`, { key: SECRET_KEY, token: SECRET_KEY, body: args });

export const rpc = (session, name, args = {}, headers = {}) =>
  supaCall("POST", `/rest/v1/rpc/${name}`, { token: session.access_token, body: args, headers });

export function psql(sql) {
  return execFileSync(
    "psql",
    ["-h", "127.0.0.1", "-p", "54322", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-X", "-qAt", "-c", sql],
    { encoding: "utf8", env: { ...process.env, PGPASSWORD: "postgres" } },
  ).trim();
}

function totpCode(secret, nowMs = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const encoded = secret.toUpperCase().replace(/=+$/, "");
  const key = [];
  let val = 0, bits = 0;
  for (const ch of encoded) {
    val = (val << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bits -= 8; key.push((val >> bits) & 255); }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(nowMs / 30_000)));
  const digest = createHmac("sha1", Buffer.from(key)).update(counter).digest();
  const offset = digest.at(-1) & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function enrollAndVerifyTotp(session) {
  const factorRes = await supaCall("POST", "/auth/v1/factors", {
    token: session.access_token,
    body: { factor_type: "totp", friendly_name: "Sandbox Dinheiro QA" },
  });
  const factor = factorRes.data?.data ?? factorRes.data;
  if (!factorRes.ok || !factor?.id || !factor?.totp?.secret) {
    throw new Error(`Falha ao inscrever TOTP (HTTP ${factorRes.status})`);
  }
  const chRes = await supaCall("POST", `/auth/v1/factors/${factor.id}/challenge`, { token: session.access_token, body: {} });
  const challenge = chRes.data?.data ?? chRes.data;
  if (!chRes.ok || !challenge?.id) throw new Error(`Falha no challenge TOTP (HTTP ${chRes.status})`);
  const verRes = await supaCall("POST", `/auth/v1/factors/${factor.id}/verify`, {
    token: session.access_token,
    body: { challenge_id: challenge.id, code: totpCode(factor.totp.secret) },
  });
  const verified = verRes.data?.data ?? verRes.data;
  if (!verRes.ok || !verified?.access_token) throw new Error(`Falha na verificação TOTP (HTTP ${verRes.status})`);
  const claims = JSON.parse(Buffer.from(verified.access_token.split(".")[1], "base64url").toString());
  assert.equal(claims.aal, "aal2", "Sessão após TOTP não atingiu aal2");
  return {
    session: { ...session, ...verified, expires_at: Math.floor(Date.now() / 1000) + Number(verified.expires_in || 3600) },
    factor,
  };
}

/** Re-verifica o fator TOTP para obter MFA fresco (< 300s) sem expor segredos. */
export async function refreshMfa(userObj) {
  if (!userObj.factor) return userObj.session;
  const chRes = await supaCall("POST", `/auth/v1/factors/${userObj.factor.id}/challenge`, { token: userObj.session.access_token, body: {} });
  const challenge = chRes.data?.data ?? chRes.data;
  const verRes = await supaCall("POST", `/auth/v1/factors/${userObj.factor.id}/verify`, {
    token: userObj.session.access_token,
    body: { challenge_id: challenge.id, code: totpCode(userObj.factor.totp.secret) },
  });
  const verified = verRes.data?.data ?? verRes.data;
  if (verRes.ok && verified?.access_token) {
    userObj.session = { ...userObj.session, ...verified, expires_at: Math.floor(Date.now() / 1000) + Number(verified.expires_in || 3600) };
  }
  return userObj.session;
}

/** Autentica conta seeded de /opt/credmais-sandbox/private/accounts.json (operator | store) via MFA SMS capturado. */
export async function loginSeededAccount(kind) {
  const raw = JSON.parse(readFileSync(`${SANDBOX_ROOT}/private/accounts.json`, "utf8"));
  const acc = raw[kind];
  assert.ok(acc?.email && acc?.password && acc?.phone, `Conta seeded '${kind}' ausente em accounts.json`);
  const login = await supaCall("POST", "/auth/v1/token?grant_type=password", {
    body: { email: acc.email, password: acc.password },
  });
  assert.ok(login.ok && login.data?.access_token, `Login seeded '${kind}' falhou (HTTP ${login.status})`);
  const factorsRes = await supaCall("GET", "/auth/v1/user", { token: login.data.access_token });
  const phoneFactor = (factorsRes.data?.factors ?? []).find((f) => f.factor_type === "phone" && f.status === "verified");
  assert.ok(phoneFactor?.id, `Fator phone verificado ausente na conta seeded '${kind}'`);
  const chRes = await supaCall("POST", `/auth/v1/factors/${phoneFactor.id}/challenge`, {
    token: login.data.access_token,
    body: { channel: "sms" },
  });
  const challenge = chRes.data?.data ?? chRes.data;
  assert.ok(chRes.ok && challenge?.id, `Challenge SMS falhou para '${kind}' (HTTP ${chRes.status})`);
  const digits = acc.phone.replace(/^\+/, "");
  const code = psql(`select code from sandbox_ops.sms_outbox where phone='${digits}' order by created_at desc limit 1;`);
  assert.match(code, /^\d{6}$/, `Código MFA não encontrado em sms_outbox para '${kind}'`);
  const verRes = await supaCall("POST", `/auth/v1/factors/${phoneFactor.id}/verify`, {
    token: login.data.access_token,
    body: { challenge_id: challenge.id, code },
  });
  const verified = verRes.data?.data ?? verRes.data;
  assert.ok(verRes.ok && verified?.access_token, `Verify SMS falhou para '${kind}' (HTTP ${verRes.status})`);
  return {
    id: acc.id,
    store_id: acc.store_id ?? null,
    session: { ...login.data, ...verified, expires_at: Math.floor(Date.now() / 1000) + Number(verified.expires_in || 3600) },
  };
}

/** Constrói cookie de sessão compatível com @supabase/ssr. */
export function sessionCookie(session) {
  const name = `sb-${new URL(PUBLIC_SUPABASE_URL).hostname.split(".")[0]}-auth-token`;
  const val = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
  const chunks = val.match(/.{1,3180}/g) ?? [val];
  return chunks.map((chunk, idx) => (chunks.length === 1 ? `${name}=${chunk}` : `${name}.${idx}=${chunk}`)).join("; ");
}

/** Busca uma página ou rota do Next.js app no sandbox com sessão SSR. */
export async function appFetch(path, { method = "GET", session = null, headers = {}, body, redirect = "manual" } = {}) {
  const reqHeaders = {
    ...(session ? { cookie: sessionCookie(session) } : {}),
    ...headers,
  };
  const res = await fetch(`${APP_URL}${path}`, { method, headers: reqHeaders, body, redirect });
  const text = await res.text();
  return { status: res.status, ok: res.ok, location: res.headers.get("location"), contentType: res.headers.get("content-type") || "", text: text.replace(/<!-- -->/g, "") };
}

/** Aceita o termo de responsabilidade de acesso se exigido para o usuário atual. */
export async function acceptAccessTermsIfRequired(session, storeId = null) {
  const headers = storeId ? { "x-active-store": storeId } : {};
  const req = await rpc(session, "store_access_terms_required", {}, headers);
  if (req.ok && req.data === true) {
    const ctx = await rpc(session, "store_access_terms_context", {}, headers);
    if (ctx.ok && ctx.data?.id && ctx.data?.sha256) {
      await rpc(session, "accept_store_access_terms", { p_document_id: ctx.data.id, p_rendered_sha256: ctx.data.sha256 }, headers);
    }
  }
}

export function minimalQaPdf() {
  const stream = "BT /F1 12 Tf 20 100 Td (Sandbox Dinheiro QA) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [i, obj] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets.slice(1)) pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

/** Fluxo completo de baixa manual sem cobrança Asaas (mesma sequência do app). */
export async function performManualWriteoff(session, kind, id, fields) {
  const reserved = await service("POST", "/rest/v1/rpc/reserve_manual_writeoff_for_confirmation", {
    p_kind: kind,
    p_id: id,
    p_paid_on: fields.p_paid_on,
    p_received_cents: fields.p_received_cents ?? null,
  });
  const claim = reserved.data?.reservation_id;
  if (!reserved.ok || typeof claim !== "string") return { step: "reserve", ...reserved };
  const release = () => service("POST", "/rest/v1/rpc/release_sale_payment_creation", { p_reservation_id: claim });
  if ((reserved.data.charge_ids ?? []).length || (reserved.data.authorizations ?? []).length) {
    await release();
    return { step: "external_charges", ok: false, status: 409, data: reserved.data };
  }
  const auth = await rpc(session, "authorize_manual_payment_writeoff", {
    p_reservation_id: claim,
    p_paid_on: fields.p_paid_on,
    p_received_cents: fields.p_received_cents ?? null,
    p_note: fields.p_note ?? null,
    p_request_id: fields.p_request_id ?? null,
  });
  if (!auth.ok || auth.data !== "authorized") {
    await release();
    return { step: "authorize", ...auth };
  }
  const inv = await service("POST", "/rest/v1/rpc/invalidate_manual_payment_pix", { p_reservation_id: claim });
  if (!inv.ok) {
    await release();
    return { step: "invalidate", ...inv };
  }
  const proc = kind === "entry" ? "mark_entry_paid" : kind === "agreement_installment" ? "mark_agreement_installment_paid" : "mark_installment_paid";
  const result = await rpc(session, proc, { ...fields, p_reservation_id: claim });
  if (!result.ok) await release();
  return { step: "mark", ...result };
}

/** Cria contexto isolado de teste com rastreamento de recursos para limpeza garantida. */
export function createHarness(suiteName) {
  assertSandboxEnvironment();
  const tag = `din-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
  const createdUsers = [];
  const createdStores = [];
  const createdExpenses = [];
  const createdWebhookEventIds = [];
  const uploadedPdfPaths = [];
  const checks = [];

  function record(id, { module, role, description, expected, actual, ok, severity = "BROKEN", evidence = "", fileRef = "" }) {
    checks.push({ id, module, role, description, expected, actual, ok: Boolean(ok), severity: ok ? "PASS" : severity, evidence, fileRef });
    const mark = ok ? "PASS" : severity.padEnd(10);
    console.log(`[${mark}] ${id} | ${module} (${role}) — ${description}${ok ? "" : `\n       esperado: ${expected}\n       obtido:   ${actual}${evidence ? `\n       evidência: ${evidence}` : ""}${fileRef ? `\n       código:   ${fileRef}` : ""}`}`);
  }

  async function createTestUser(label, membership = null, { requireMfa = true } = {}) {
    const email = `qa-${tag}-${label}@example.com`;
    const password = randomBytes(20).toString("base64url");
    const created = await service("POST", "/auth/v1/admin/users", { email, password, email_confirm: true });
    assert.ok(created.ok && created.data?.id, `Falha ao criar usuário ${label}: HTTP ${created.status}`);
    const userId = created.data.id;
    createdUsers.push(userId);
    if (membership) {
      const mem = await service("POST", "/rest/v1/user_memberships", { user_id: userId, active: true, ...membership }, { Prefer: "return=minimal" });
      assert.ok(mem.ok, `Falha ao criar membership de ${label}: HTTP ${mem.status}`);
    }
    const login = await supaCall("POST", "/auth/v1/token?grant_type=password", { body: { email, password } });
    assert.ok(login.ok && login.data?.access_token, `Falha no login de ${label}: HTTP ${login.status}`);
    let session = login.data;
    let factor = null;
    if (requireMfa && (membership?.role === "operator" || membership?.role === "store_admin")) {
      ({ session, factor } = await enrollAndVerifyTotp(session));
    }
    await acceptAccessTermsIfRequired(session, membership?.store_id ?? null);
    return { id: userId, email, session, factor };
  }

  async function createTestStore(adminSession, label, { nonQaSlug = false } = {}) {
    const slug = nonQaSlug ? `e2e-fechamento-${tag}-${label}` : `loja-teste-qa-${tag}-${label}`;
    const res = await rpc(adminSession, "create_store", { p_name: `Loja Dinheiro ${label} ${tag}`, p_slug: slug });
    assert.ok(res.ok && typeof res.data === "string", `Falha ao criar loja ${label}: ${JSON.stringify(res.data)}`);
    createdStores.push(res.data);
    return { id: res.data, slug, name: `Loja Dinheiro ${label} ${tag}` };
  }

  /** Cria venda completa com contrato aceito e evidência PDF válida. */
  async function createCompleteSale({
    adminSession,
    storeUser,
    storeId,
    saleAmountCents = 100_000,
    entryCents = 20_000,
    installmentCount = 4,
    addonRateBps = 0,
    firstDueOn = dayBrazil(30),
    payoutModel = "advance",
    acceptContract = true,
  }) {
    const customerRes = await service("POST", "/rest/v1/customers", {
      store_id: storeId,
      created_by: storeUser.id,
      full_name: `Cliente QA ${tag}`,
      cpf: randomCpf(),
      birth_date: "1990-05-10",
      phone: randomPhone(),
      email: `cli-${tag}-${randomBytes(2).toString("hex")}@example.invalid`,
    });
    assert.ok(customerRes.ok && customerRes.data?.[0]?.id, `Falha ao criar cliente: ${JSON.stringify(customerRes.data)}`);
    const customer = customerRes.data[0];

    const financedCents = saleAmountCents - entryCents;
    const installmentCents = Math.round(financedCents / installmentCount);
    const appRes = await service("POST", "/rest/v1/applications", {
      store_id: storeId,
      created_by: storeUser.id,
      customer_id: customer.id,
      request_key: randomUUID(),
      status: "submitted",
      proposed_sale_amount_cents: saleAmountCents,
      proposed_entry_cents: entryCents,
      proposed_installment_count: installmentCount,
      proposed_installment_cents: installmentCents,
      proposed_payment_frequency: "monthly",
      proposed_first_due_on: firstDueOn,
      consent_at: new Date().toISOString(),
      submitted_at: new Date().toISOString(),
    });
    assert.ok(appRes.ok && appRes.data?.[0]?.id, `Falha ao criar solicitação: ${JSON.stringify(appRes.data)}`);
    const application = appRes.data[0];

    assert.ok((await rpc(adminSession, "start_application_review", { p_application_id: application.id })).ok, "start_application_review falhou");
    const review = await rpc(adminSession, "review_application", {
      p_application_id: application.id,
      p_action: "approved",
      p_reason: null,
      p_approved_sale_amount_cents: saleAmountCents,
      p_approved_entry_cents: entryCents,
      p_approved_installment_count: installmentCount,
      p_approved_addon_rate_bps: addonRateBps,
      p_valid_until: dayBrazil(7),
    });
    assert.ok(review.ok, `review_application falhou: ${JSON.stringify(review.data)}`);

    // Garante modelo de contrato publicado apenas se não existir ativo.
    const existingTpl = await service("GET", "/rest/v1/contract_templates?select=id&limit=1");
    if (!existingTpl.data?.length) {
      await rpc(adminSession, "save_contract_template", {
        p_body: "MODELO {{cliente}} CPF {{cpf}} valor {{valor_venda}} em {{parcelas}}x. Vencimentos: {{vencimentos}}. Total a prazo {{total_a_prazo}}. Multa {{multa}}, juros {{juros}}, CET {{cet_anual}}. Credora {{credora}} ({{documento_credora}}).",
      });
    }

    const saleRes = await rpc(storeUser.session, "complete_sale", { p_application_id: application.id, p_first_due_on: firstDueOn }, { "x-active-store": storeId });
    assert.ok(saleRes.ok && typeof saleRes.data === "string", `complete_sale falhou: ${JSON.stringify(saleRes.data)}`);
    const saleId = saleRes.data;

    if (payoutModel !== "advance") {
      await service("PATCH", `/rest/v1/sales?id=eq.${saleId}`, { payout_model: payoutModel }, { Prefer: "return=minimal" });
    }

    if (acceptContract) {
      const contract = (await service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleId}&select=body_sha256`)).data?.[0];
      const portalToken = (await rpc(storeUser.session, "create_portal_link", { p_sale_id: saleId }, { "x-active-store": storeId })).data;
      const pdfBytes = minimalQaPdf();
      const pdfSha256 = createHash("sha256").update(pdfBytes).digest("hex");
      const pdfPath = `${saleId}/${randomUUID()}.pdf`;
      const up = await fetch(`${SUPABASE_URL}/storage/v1/object/sale-contracts/${pdfPath}`, {
        method: "POST",
        headers: {
          apikey: SECRET_KEY,
          Authorization: `Bearer ${SECRET_KEY}`,
          "Content-Type": "application/pdf",
          "cache-control": "max-age=3600",
          "x-upsert": "false",
          "x-metadata": Buffer.from(JSON.stringify({ sha256: pdfSha256 })).toString("base64"),
        },
        body: pdfBytes,
      });
      assert.ok(up.ok, `Upload de PDF do contrato falhou (HTTP ${up.status})`);
      uploadedPdfPaths.push(pdfPath);
      const acc = await srpc("portal_accept_contract_with_evidence", {
        p_token: portalToken,
        p_full_name: customer.full_name,
        p_sha256: contract?.body_sha256,
        p_accepted: true,
        p_accepted_at: new Date().toISOString(),
        p_pdf_sha256: pdfSha256,
        p_pdf_path: pdfPath,
        p_ip: "127.0.0.1",
        p_user_agent: "Sandbox Dinheiro QA",
      });
      assert.ok(acc.ok && acc.data === "accepted", `Aceite do contrato falhou: ${JSON.stringify(acc.data)}`);
    }

    const sale = (await service("GET", `/rest/v1/sales?id=eq.${saleId}&select=*`)).data?.[0];
    const installments = (await service("GET", `/rest/v1/installments?sale_id=eq.${saleId}&select=*&order=installment_number`)).data ?? [];
    return { customer, application, sale, installments };
  }

  async function cleanup() {
    for (const path of uploadedPdfPaths) {
      await service("DELETE", "/storage/v1/object/sale-contracts", { prefixes: [path] }).catch(() => undefined);
    }
    if (!createdStores.length && !createdUsers.length && !createdExpenses.length && !createdWebhookEventIds.length) return;
    const storeList = createdStores.map((id) => `'${id}'::uuid`).join(",") || "null::uuid";
    const userList = createdUsers.map((id) => `'${id}'::uuid`).join(",") || "null::uuid";
    const expList = createdExpenses.map((id) => `'${id}'::uuid`).join(",") || "null::uuid";
    const evtList = createdWebhookEventIds.map((id) => `'${id.replace(/'/g, "''")}'`).join(",") || "'__none__'";

    // Limpeza cirúrgica somente dos registros criados por este harness (usa replica só na transação local para contornar retention_guard de dados sintéticos).
    const sql = `
      begin;
      do $$
      declare r record; v_pass int; v_blocked int;
      begin
        set local session_replication_role = replica;
        create temp table _din_stores on commit drop as select id from public.stores where id in (${storeList});
        create temp table _din_users on commit drop as select id from auth.users where id in (${userList});
        delete from public.operator_expenses where id in (${expList}) or created_by in (select id from _din_users);
        delete from public.reconciliation_reviews where reviewed_by in (select id from _din_users) or ref in (
          select id::text from public.provider_webhook_events where event_id in (${evtList})
        );
        delete from public.provider_webhook_events where event_id in (${evtList});
        delete from public.audit_events where actor_id in (select id from _din_users) or store_id in (select id from _din_stores);
        delete from private.dual_approvals where store_id in (select id from _din_stores) or requested_by in (select id from _din_users);
        delete from private.store_access_terms_acceptances where user_id in (select id from _din_users) or store_id in (select id from _din_stores);
        delete from public.user_notifications where user_id in (select id from _din_users);
        delete from public.operator_saved_filters where user_id in (select id from _din_users);
        delete from public.sale_contracts where sale_id in (select id from public.sales where store_id in (select id from _din_stores));
        for v_pass in 1..10 loop
          v_blocked := 0;
          for r in
            select format('%I.%I', c.table_schema, c.table_name) as tbl, 'store_id'::name as col
            from information_schema.columns c
            join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
            where c.column_name='store_id' and c.table_schema in ('public','private') and c.table_name<>'stores'
            union
            select k.conrelid::regclass::text, a.attname
            from pg_constraint k join pg_attribute a on a.attrelid=k.conrelid and a.attnum=k.conkey[1]
            where k.contype='f' and k.confrelid='public.stores'::regclass and cardinality(k.conkey)=1 and k.conrelid<>'public.stores'::regclass
          loop
            begin
              execute format('delete from %s where %I in (select id from _din_stores)', r.tbl, r.col);
            exception when others then v_blocked := v_blocked + 1;
            end;
          end loop;
          exit when v_blocked = 0;
        end loop;
        delete from public.user_memberships where user_id in (select id from _din_users);
        delete from public.stores where id in (select id from _din_stores);
        delete from auth.users where id in (select id from _din_users);
      end $$;
      commit;
    `;
    try { psql(sql); } catch (err) {
      console.error(`[CLEANUP WARN] ${suiteName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function summary() {
    const failed = checks.filter((c) => !c.ok);
    console.log(`\n=== ${suiteName}: ${checks.length - failed.length}/${checks.length} PASS (${failed.length} achados/falhas) ===`);
    return { suite: suiteName, total: checks.length, passed: checks.length - failed.length, failed: failed.length, checks };
  }

  return {
    tag,
    record,
    createTestUser,
    createTestStore,
    createCompleteSale,
    trackExpense: (id) => createdExpenses.push(id),
    trackWebhookEvent: (eventId) => createdWebhookEventIds.push(eventId),
    cleanup,
    summary,
  };
}
