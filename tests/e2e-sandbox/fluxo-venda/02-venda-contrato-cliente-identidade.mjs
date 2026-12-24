// Suíte 02 — Fluxo de Venda: Conclusão da Venda, Parcelas, Link do Portal, Login do Cliente e Aceite de Contrato com Identidade
//
// Escopo coberto:
//   2A. Conclusão da venda (complete_sale): venda com entrada (6x R$ 1.500 / entrada R$ 300) e venda sem entrada com divisão inexata (3x R$ 1.000 = 33334 + 33333 + 33333)
//   2B. Link do portal do cliente (/c/[token]): exibição antes do aceite, bloqueio de pagamento antes do aceite, PDF, revogação
//   2C. Login do cliente no app (/cliente): fronteira BLOCKED em /api/cliente/codigo e /api/cliente/link (sem WhatsApp/e-mail no sandbox) + verificação real de código via POST /api/cliente/entrar + sessão httpOnly + telas autenticadas
//   2D. Aceite de contrato COM identidade via portal (/api/identidade/contrato/[token] → revisão manual em /operador/identidade → /api/contratos/aceite):
//       recusa sem identidade (409 identity_required), validações de captura, recusa de aprovação sem abrir artefatos (review_incomplete),
//       abertura auditada de artefatos, aprovação, recusa de nome errado, aceite final com PDF salvo no Storage e identity_verification_id gravado
//   2E. Aceite de contrato no app do cliente (/api/cliente/aceite + /api/cliente/aceite/identidade) + fronteira de entrada Pix (Asaas not_configured)
//       + teste de borda de captura expirada (state='expired' em /api/cliente/aceite/identidade)
//
// Uso no sandbox (Fase 2):
//   node --env-file=/opt/credmais-sandbox/private/app.env tests/e2e-sandbox/fluxo-venda/02-venda-contrato-cliente-identidade.mjs

import { randomBytes, randomUUID } from "node:crypto";
import {
  createReporter,
  createSandboxClient,
  customerLoginCodeHash,
  dayInBrazil,
  formatCpf,
  getConfig,
  makePngBytes,
  monthlyDueDate,
  psqlQuery,
  sha256,
} from "./_helpers.mjs";

const cfg = getConfig();
const sb = createSandboxClient(cfg);
const rep = createReporter("02-venda-contrato-cliente-identidade");

let originalIdentityRequired = null;
const loginCpfsToClean = [];

try {
  rep.group("Pré-condição: autenticação real (operador + loja com MFA aal2) e leitura de configuração");
  const operator = await sb.signInSeed("operator");
  const store = await sb.signInSeed("store");
  const OP = operator.session;
  const ST = store.session;
  const storeId = store.storeId;
  const storeHeaders = { "x-active-store": storeId };

  const settings = (await sb.service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=contract_identity_required")).data?.[0];
  if (typeof settings?.contract_identity_required !== "boolean") throw new Error("Configuração de identidade indisponível no sandbox.");
  originalIdentityRequired = settings.contract_identity_required;
  rep.check(
    "configuração carregada (contract_identity_required e CONTRACT_IDENTITY_CAPTURE_ENABLED)",
    typeof originalIdentityRequired === "boolean",
    `db.contract_identity_required=${originalIdentityRequired} env.CONTRACT_IDENTITY_CAPTURE_ENABLED=${cfg.contractIdentityCaptureEnabled}`,
    { role: "operator" },
  );

  // Confere se existe modelo de contrato ativo (requisito de complete_sale)
  const tplCheck = (await sb.service("GET", "/rest/v1/contract_templates?select=version&order=version.desc&limit=1")).data;
  rep.check(
    "existe modelo de contrato ativo na tabela contract_templates",
    Array.isArray(tplCheck) && tplCheck.length > 0,
    `templates=${JSON.stringify(tplCheck)}`,
    { role: "operator", category: "MISSING", fileLine: "src/app/actions/contracts.ts:16" },
  );

  // ---------------------------------------------------------------------------
  // 2A. Conclusão de 2 vendas:
  //   - Venda A: com entrada R$ 300,00 (30000), venda R$ 1.500,00 (150000), 6x mensal, 1000 bps -> total parcelas 210000 (6x 35000)
  //   - Venda B: sem entrada (0), venda R$ 1.000,00 (100000), 3x mensal, 0 bps -> total parcelas 100000 (33334 + 33333 + 33333)
  //     Para testar identidade obrigatória no contrato de ponta a ponta, ativamos temporariamente contract_identity_required=true
  //     (restaurado no bloco finally!).
  // ---------------------------------------------------------------------------
  rep.group("2A. Conclusão da venda (complete_sale), parcelas exatas em centavos e entrada");

  const appA = await sb.createAndSubmitApplication(ST, storeId, {
    fullName: "Carla Entrada Fluxo QA",
    saleAmountCents: 150000,
    entryCents: 30000,
    installmentCount: 6,
    firstDueOn: dayInBrazil(30),
    description: "Geladeira Fluxo QA",
  });
  rep.check("proposta A (com entrada) enviada", appA.ok, JSON.stringify(appA.res?.data), { role: "store" });
  await sb.rpc(OP, "start_application_review", { p_application_id: appA.applicationId });
  const decA = await sb.rpc(OP, "review_application", {
    p_application_id: appA.applicationId,
    p_action: "approved",
    p_reason: "Aprovacao QA venda A",
    p_approved_sale_amount_cents: 150000,
    p_approved_entry_cents: 30000,
    p_approved_installment_count: 6,
    p_approved_addon_rate_bps: 1000,
    p_valid_until: dayInBrazil(7),
    p_requested_documents: [],
  });
  rep.check("proposta A aprovada", decA.ok, JSON.stringify(decA.data), { role: "operator" });

  // Ativa identidade obrigatória no banco apenas se CONTRACT_IDENTITY_CAPTURE_ENABLED=1 no ambiente,
  // ou testa mesmo assim para verificar comportamento caso a env esteja desligada.
  await sb.service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", { contract_identity_required: true });

  const firstDueA = dayInBrazil(30);
  const saleARes = await sb.rpc(ST, "complete_sale", { p_application_id: appA.applicationId, p_first_due_on: firstDueA }, storeHeaders);
  const saleAId = saleARes.data;
  rep.check(
    "loja conclui Venda A (com entrada)",
    saleARes.ok && typeof saleAId === "string",
    `HTTP ${saleARes.status} ${JSON.stringify(saleARes.data)}`,
    { role: "store", fileLine: "src/app/actions/applications.ts:466" },
  );

  const saleARow = (await sb.service("GET", `/rest/v1/sales?id=eq.${saleAId}&select=id,status,sale_amount_cents,entry_cents,entry_status,installment_count,installment_cents,payment_frequency`)).data?.[0];
  const instA = (await sb.service("GET", `/rest/v1/installments?sale_id=eq.${saleAId}&select=id,installment_number,due_on,amount_cents,status&order=installment_number`)).data ?? [];
  const sumA = instA.reduce((acc, row) => acc + Number(row.amount_cents), 0);
  const expectedDatesA = Array.from({ length: 6 }, (_, i) => monthlyDueDate(firstDueA, i));
  rep.check(
    "Venda A ativa: entry_cents=30000, entry_status='pending', 6 parcelas somando exatos 210000 centavos com vencimentos mensais corretos",
    saleARow?.status === "active"
      && Number(saleARow.sale_amount_cents) === 150000
      && Number(saleARow.entry_cents) === 30000
      && saleARow.entry_status === "pending"
      && instA.length === 6
      && sumA === 210000
      && instA.every((row, i) => row.installment_number === i + 1 && Number(row.amount_cents) === 35000 && row.due_on === expectedDatesA[i] && row.status === "scheduled"),
    `sale=${JSON.stringify(saleARow)} sum=${sumA} inst=${JSON.stringify(instA.map((r) => [r.installment_number, r.amount_cents, r.due_on, r.status]))}`,
    { role: "store", category: "WRONG DATA", fileLine: "supabase/migrations/202610310003_payment_frequencies.sql:149" },
  );

  // Venda B: sem entrada, divisão inexata (100000 / 3 = 33334 + 33333 + 33333)
  const appB = await sb.createAndSubmitApplication(ST, storeId, {
    fullName: "Diego Identidade Fluxo QA",
    saleAmountCents: 100000,
    entryCents: 0,
    installmentCount: 3,
    firstDueOn: dayInBrazil(25),
    description: "Celular Fluxo QA",
  });
  await sb.rpc(OP, "start_application_review", { p_application_id: appB.applicationId });
  await sb.rpc(OP, "review_application", {
    p_application_id: appB.applicationId,
    p_action: "approved",
    p_reason: "Aprovacao QA venda B taxa zero para testar resto de centavos",
    p_approved_sale_amount_cents: 100000,
    p_approved_entry_cents: 0,
    p_approved_installment_count: 3,
    p_approved_addon_rate_bps: 0,
    p_valid_until: dayInBrazil(7),
    p_requested_documents: [],
  });
  const firstDueB = dayInBrazil(25);
  const saleBRes = await sb.rpc(ST, "complete_sale", { p_application_id: appB.applicationId, p_first_due_on: firstDueB }, storeHeaders);
  const saleBId = saleBRes.data;
  const saleBRow = (await sb.service("GET", `/rest/v1/sales?id=eq.${saleBId}&select=id,status,sale_amount_cents,entry_cents,entry_status,installment_count`)).data?.[0];
  const instB = (await sb.service("GET", `/rest/v1/installments?sale_id=eq.${saleBId}&select=installment_number,amount_cents,due_on,status&order=installment_number`)).data ?? [];
  const sumB = instB.reduce((acc, row) => acc + Number(row.amount_cents), 0);
  rep.check(
    "Venda B sem entrada: entry_status='not_required', 3 parcelas sem perda de centavos (soma exata = 100000)",
    saleBRes.ok
      && saleBRow?.status === "active"
      && Number(saleBRow.entry_cents) === 0
      && saleBRow.entry_status === "not_required"
      && instB.length === 3
      && sumB === 100000
      && instB.every((r) => [33333, 33334].includes(Number(r.amount_cents))),
    `sale=${JSON.stringify(saleBRow)} amounts=${JSON.stringify(instB.map((r) => r.amount_cents))} sum=${sumB}`,
    { role: "store", category: "WRONG DATA", fileLine: "supabase/migrations/202610310003_payment_frequencies.sql:149" },
  );

  // Contrato gerado com identity_required=true e texto renderizado
  const contractB = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleBId}&select=status,body,body_sha256,template_version,identity_required`)).data?.[0];
  rep.check(
    "contrato da Venda B criado com status='pending', identity_required=true, nome, CPF e R$ 1.000,00",
    contractB?.status === "pending"
      && contractB.identity_required === true
      && /^[0-9a-f]{64}$/.test(contractB.body_sha256 ?? "")
      && contractB.body.includes("Diego Identidade Fluxo QA")
      && contractB.body.includes(formatCpf(appB.cpf))
      && contractB.body.includes("R$ 1.000,00"),
    `status=${contractB?.status} identity_required=${contractB?.identity_required} hasName=${contractB?.body?.includes("Diego Identidade Fluxo QA")}`,
    { role: "store", category: "WRONG DATA", fileLine: "supabase/migrations/202611300532_owner_operating_settings.sql:7" },
  );

  // ---------------------------------------------------------------------------
  // 2B. Link do portal do cliente (/c/[token])
  // ---------------------------------------------------------------------------
  rep.group("2B. Link do portal do cliente (/c/[token]) — abertura, PDF, revogação");
  const linkBRes = await sb.rpc(ST, "create_portal_link", { p_sale_id: saleBId }, storeHeaders);
  const linkB = linkBRes.data;
  rep.check(
    "loja gera link do portal para Venda B (43 chars base64url)",
    linkBRes.ok && typeof linkB === "string" && /^[A-Za-z0-9_-]{43}$/.test(linkB),
    `HTTP ${linkBRes.status} len=${typeof linkB === "string" ? linkB.length : "null"}`,
    { role: "store", fileLine: "src/app/actions/ux-wave.ts:96" },
  );

  const portalViewPending = (await sb.anonRpc("portal_view", { p_token: linkB })).data;
  rep.check(
    "portal_view antes do aceite bloqueia pagamentos (contract_payment_allowed=false)",
    Boolean(portalViewPending) && portalViewPending.contract_payment_allowed === false && portalViewPending.sale_status === "active",
    `allowed=${portalViewPending?.contract_payment_allowed} status=${portalViewPending?.sale_status}`,
    { role: "customer", fileLine: "src/app/c/[token]/page.tsx:114" },
  );

  const portalHtml = await sb.getPage(cfg.storeBase, `/c/${linkB}`);
  rep.check(
    "página /c/[token] abre (HTTP 200), traz noindex/no-store e exibe etapa de contrato/identidade",
    portalHtml.status === 200
      && !portalHtml.broken
      && (portalHtml.headers.get("x-robots-tag") ?? "").includes("noindex")
      && (portalHtml.headers.get("cache-control") ?? "").includes("no-store")
      && portalHtml.text.includes("Termo de aceite da compra"),
    `HTTP ${portalHtml.status} broken=${portalHtml.broken} robots=${portalHtml.headers.get("x-robots-tag")} cache=${portalHtml.headers.get("cache-control")}`,
    { role: "customer", fileLine: "src/app/c/[token]/page.tsx:135" },
  );

  const portalPdf = await fetch(`${cfg.storeBase}/c/${linkB}/contrato`);
  rep.check(
    "download do PDF do contrato em /c/[token]/contrato retorna application/pdf",
    portalPdf.status === 200 && (portalPdf.headers.get("content-type") ?? "").includes("application/pdf"),
    `HTTP ${portalPdf.status} ct=${portalPdf.headers.get("content-type")}`,
    { role: "customer", fileLine: "src/app/c/[token]/contrato/route.ts" },
  );

  // Testar revogação + reemissão de link
  const revokeRes = await sb.rpc(ST, "revoke_portal_links", { p_sale_id: saleBId }, storeHeaders);
  const viewAfterRevoke = (await sb.anonRpc("portal_view", { p_token: linkB })).data;
  rep.check(
    "após revogar link, portal_view retorna null",
    revokeRes.ok && viewAfterRevoke === null,
    `revoke=${revokeRes.status} view=${JSON.stringify(viewAfterRevoke)}`,
    { role: "store", fileLine: "src/app/actions/portal.ts:77" },
  );

  // Gera novo link ativo para seguir o aceite com identidade
  const linkB2 = (await sb.rpc(ST, "create_portal_link", { p_sale_id: saleBId }, storeHeaders)).data;

  // ---------------------------------------------------------------------------
  // 2C. Login do cliente no app (/cliente) com código
  // ---------------------------------------------------------------------------
  rep.group("2C. App do cliente (/cliente): fronteira de envio + login real por código");
  loginCpfsToClean.push(appA.cpf);
  const clientIp = `198.51.100.${50 + Math.floor(Math.random() * 150)}`;
  const clientOrigin = new URL(cfg.storeBase).origin;

  const badCpfLogin = await fetch(`${cfg.storeBase}/api/cliente/codigo`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin, "cf-connecting-ip": clientIp },
    body: JSON.stringify({ cpf: "11111111111" }),
  });
  const badCpfBody = await badCpfLogin.json().catch(() => null);
  rep.check(
    "POST /api/cliente/codigo recusa CPF inválido (HTTP 400 invalid_cpf)",
    badCpfLogin.status === 400 && badCpfBody?.error === "invalid_cpf",
    `HTTP ${badCpfLogin.status} ${JSON.stringify(badCpfBody)}`,
    { role: "customer", fileLine: "src/app/api/cliente/codigo/route.ts:28" },
  );

  const reqCodeRes = await fetch(`${cfg.storeBase}/api/cliente/codigo`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin, "cf-connecting-ip": clientIp },
    body: JSON.stringify({ cpf: appA.cpf }),
  });
  const reqCodeBody = await reqCodeRes.json().catch(() => null);
  if (reqCodeRes.status === 503 && reqCodeBody?.error === "delivery_unavailable") {
    rep.blocked(
      "POST /api/cliente/codigo para na fronteira de envio (WhatsApp e Resend não configurados no sandbox)",
      `HTTP 503 ${JSON.stringify(reqCodeBody)}`,
      { role: "customer", fileLine: "src/app/api/cliente/codigo/route.ts:32" },
    );
  } else {
    rep.check(
      "POST /api/cliente/codigo responde de forma coerente com a disponibilidade de canais",
      reqCodeRes.status === 200 && reqCodeBody?.ok === true,
      `HTTP ${reqCodeRes.status} ${JSON.stringify(reqCodeBody)}`,
      { role: "customer", fileLine: "src/app/api/cliente/codigo/route.ts:31" },
    );
  }

  const reqLinkRes = await fetch(`${cfg.storeBase}/api/cliente/link`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin, "cf-connecting-ip": clientIp },
    body: JSON.stringify({ cpf: appA.cpf }),
  });
  const reqLinkBody = await reqLinkRes.json().catch(() => null);
  if (reqLinkRes.status === 503 && reqLinkBody?.error === "delivery_unavailable") {
    rep.blocked(
      "POST /api/cliente/link para na fronteira do WhatsApp não configurado no sandbox",
      `HTTP 503 ${JSON.stringify(reqLinkBody)}`,
      { role: "customer", fileLine: "src/app/api/cliente/link/route.ts:51" },
    );
  } else {
    rep.check(
      "POST /api/cliente/link responde de forma coerente",
      reqLinkRes.status === 200 && reqLinkBody?.ok === true,
      `HTTP ${reqLinkRes.status} ${JSON.stringify(reqLinkBody)}`,
      { role: "customer", fileLine: "src/app/api/cliente/link/route.ts:51" },
    );
  }

  // Semeia o código no banco via RPC start_customer_login (mesmo passo que /api/cliente/codigo executa antes do provedor)
  // para testar o endpoint HTTP real POST /api/cliente/entrar!
  const loginCode = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000));
  const wrongCode = loginCode === "999999" ? "888888" : "999999";
  const startLoginRpc = await sb.srpc("start_customer_login", {
    p_cpf: appA.cpf,
    p_code_hash: customerLoginCodeHash(cfg.cronSecret, appA.cpf, loginCode),
  });
  rep.check(
    "start_customer_login registra hash do código de 6 dígitos",
    startLoginRpc.ok && startLoginRpc.data === "ok",
    `HTTP ${startLoginRpc.status} ${JSON.stringify(startLoginRpc.data)}`,
    { role: "customer", fileLine: "src/app/api/cliente/codigo/route.ts:35" },
  );

  const wrongEnter = await fetch(`${cfg.storeBase}/api/cliente/entrar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin, "cf-connecting-ip": clientIp },
    body: JSON.stringify({ cpf: appA.cpf, code: wrongCode }),
  });
  const wrongEnterBody = await wrongEnter.json().catch(() => null);
  rep.check(
    "POST /api/cliente/entrar recusa código errado (HTTP 401 wrong_code)",
    wrongEnter.status === 401 && wrongEnterBody?.error === "wrong_code",
    `HTTP ${wrongEnter.status} ${JSON.stringify(wrongEnterBody)}`,
    { role: "customer", fileLine: "src/app/api/cliente/entrar/route.ts:44" },
  );

  const okEnter = await fetch(`${cfg.storeBase}/api/cliente/entrar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin, "cf-connecting-ip": clientIp },
    body: JSON.stringify({ cpf: appA.cpf, code: loginCode, remember: false }),
  });
  const okEnterBody = await okEnter.json().catch(() => null);
  const enterCookies = sb.extractCookies(okEnter);
  const customerSessionToken = enterCookies["__Host-cmp_cliente"] || enterCookies["cmp_cliente"];
  rep.check(
    "POST /api/cliente/entrar aceita código certo (HTTP 200) e emite cookie __Host-cmp_cliente",
    okEnter.status === 200 && okEnterBody?.ok === true && /^[A-Za-z0-9_-]{43}$/.test(customerSessionToken ?? ""),
    `HTTP ${okEnter.status} body=${JSON.stringify(okEnterBody)} cookieKeys=${JSON.stringify(Object.keys(enterCookies))}`,
    { role: "customer", fileLine: "src/lib/customer/session.ts:31" },
  );

  const customerCookieHeader = `__Host-cmp_cliente=${customerSessionToken}`;
  const clienteInicio = await sb.getPage(cfg.storeBase, "/cliente/inicio", { cookie: customerCookieHeader, redirectManual: true });
  const clienteCompraA = await sb.getPage(cfg.storeBase, `/cliente/compras/${saleAId}`, { cookie: customerCookieHeader, redirectManual: true });
  rep.check(
    "app do cliente autenticado abre /cliente/inicio e /cliente/compras/[saleId] exibindo saldo e contrato pendente",
    clienteInicio.status === 200 && !clienteInicio.broken
      && clienteCompraA.status === 200 && !clienteCompraA.broken
      && clienteCompraA.text.includes("Contrato pendente")
      && clienteCompraA.text.includes("Geladeira Fluxo QA"),
    `inicio=${clienteInicio.status} compra=${clienteCompraA.status} hasPending=${clienteCompraA.text.includes("Contrato pendente")}`,
    { role: "customer", fileLine: "src/app/cliente/(app)/compras/[saleId]/page.tsx:145" },
  );

  // ---------------------------------------------------------------------------
  // 2D. Aceite de contrato COM identidade via portal (/c/[token])
  // ---------------------------------------------------------------------------
  rep.group("2D. Aceite de contrato COM identidade no portal (/c/[token] + /operador/identidade)");

  // 1) Tentar aceitar sem consentimento -> 400 consent_required
  const noConsentAccept = await fetch(`${cfg.storeBase}/api/contratos/aceite`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin },
    body: JSON.stringify({ token: linkB2, full_name: "Diego Identidade Fluxo QA", sha256: contractB.body_sha256, accepted: false }),
  });
  const noConsentBody = await noConsentAccept.json().catch(() => null);
  rep.check(
    "POST /api/contratos/aceite exige consentimento explícito (400 consent_required)",
    noConsentAccept.status === 400 && noConsentBody?.result === "consent_required",
    `HTTP ${noConsentAccept.status} ${JSON.stringify(noConsentBody)}`,
    { role: "customer", fileLine: "src/app/api/contratos/aceite/route.ts:14" },
  );

  // 2) Tentar aceitar com identity_required=true SEM identidade capturada -> 409 identity_required
  const noIdAccept = await fetch(`${cfg.storeBase}/api/contratos/aceite`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin },
    body: JSON.stringify({ token: linkB2, full_name: "Diego Identidade Fluxo QA", sha256: contractB.body_sha256, accepted: true }),
  });
  const noIdBody = await noIdAccept.json().catch(() => null);
  rep.check(
    "POST /api/contratos/aceite bloqueia aceite sem identidade quando identity_required=true (409 identity_required)",
    noIdAccept.status === 409 && noIdBody?.result === "identity_required",
    `HTTP ${noIdAccept.status} ${JSON.stringify(noIdBody)}`,
    { role: "customer", fileLine: "src/app/api/contratos/aceite/route.ts:29" },
  );

  // 3) Captura de identidade via POST /api/identidade/contrato/[token]
  if (!cfg.contractIdentityCaptureEnabled) {
    rep.blocked(
      "POST /api/identidade/contrato/[token] bloqueado porque CONTRACT_IDENTITY_CAPTURE_ENABLED != 1 no sandbox",
      "CONTRACT_IDENTITY_CAPTURE_ENABLED=0 no ambiente sandbox (retorna 404 closed)",
      { role: "customer", fileLine: "src/app/api/identidade/contrato/[token]/route.ts:27" },
    );
    // Mesmo com CONTRACT_IDENTITY_CAPTURE_ENABLED=0 na rota HTTP pública, testamos toda a camada de banco + revisão do operador:
    // upload em contract-identity -> submit_contract_identity_capture -> list_contract_identity_reviews -> /operador/identidade
    // -> bloqueio review_incomplete -> abertura auditada em /api/operador/identidade/[id]/[artifact] -> review_contract_identity('approved')
    // -> portal_accept_contract_with_identity (via /api/contratos/aceite com cookie de challenge).
    const capId = randomUUID();
    const challenge = randomBytes(32).toString("base64url");
    const docBytes = makePngBytes(0);
    const frameBytes = [makePngBytes(1), makePngBytes(2), makePngBytes(3)];
    const uploads = [
      { name: "document", bytes: docBytes },
      { name: "frame-0", bytes: frameBytes[0] },
      { name: "frame-1", bytes: frameBytes[1] },
      { name: "frame-2", bytes: frameBytes[2] },
    ];
    let uploadsOk = true;
    for (const u of uploads) {
      const upRes = await sb.supa("POST", `/storage/v1/object/contract-identity/${capId}/${u.name}`, {
        key: cfg.secretKey,
        token: cfg.secretKey,
        body: u.bytes,
        headers: {
          "Content-Type": "image/png",
          "x-metadata": JSON.stringify({ sha256: sha256(u.bytes) }),
        },
      });
      if (!upRes.ok) uploadsOk = false;
    }
    // Atualiza user_metadata no storage.objects (como o SDK supabase-js faz ao enviar metadata) caso o header x-metadata não seja gravado pelo REST cru
    for (const u of uploads) {
      psqlQuery(`update storage.objects set user_metadata = jsonb_build_object('sha256', '${sha256(u.bytes)}') where bucket_id='contract-identity' and name='${capId}/${u.name}'`);
    }
    const subIdRpc = await sb.srpc("submit_contract_identity_capture", {
      p_token: linkB2,
      p_identity_challenge: challenge,
      p_id: capId,
      p_body_sha256: contractB.body_sha256,
      p_document_type: "rg",
      p_document_sha256: sha256(docBytes),
      p_document_back_sha256: null,
      p_frame_sha256: frameBytes.map((b) => sha256(b)),
      p_consent_version: 3,
    });
    rep.check(
      "RPC submit_contract_identity_capture grava evidência pendente de revisão ('submitted')",
      uploadsOk && subIdRpc.ok && subIdRpc.data === "submitted",
      `uploadsOk=${uploadsOk} HTTP ${subIdRpc.status} data=${JSON.stringify(subIdRpc.data)}`,
      { role: "customer", fileLine: "supabase/migrations/202611300533_contract_identity_auto_review.sql:3" },
    );

    const reviewsRes = await sb.rpc(OP, "list_contract_identity_reviews", {});
    const reviewItem = (reviewsRes.data ?? []).find((r) => r.id === capId);
    rep.check(
      "captura aparece na fila list_contract_identity_reviews() do operador com valid_until",
      reviewsRes.ok && Boolean(reviewItem?.id) && Boolean(reviewItem?.valid_until),
      `HTTP ${reviewsRes.status} item=${JSON.stringify(reviewItem)}`,
      { role: "operator", fileLine: "supabase/migrations/202612220553_contract_identity_status_visibility.sql:94" },
    );

    const opIdPage = await sb.getPage(cfg.adminBase, "/operador/identidade", { session: OP });
    rep.check(
      "tela /operador/identidade abre (HTTP 200) e lista o cliente aguardando conferência",
      opIdPage.status === 200 && !opIdPage.broken && opIdPage.text.includes("Diego Identidade Fluxo QA"),
      `HTTP ${opIdPage.status} broken=${opIdPage.broken}`,
      { role: "operator", fileLine: "src/app/operador/identidade/page.tsx:35" },
    );

    const prematureApprove = await sb.rpc(OP, "review_contract_identity", {
      p_id: capId,
      p_decision: "approved",
      p_reason: "Tentativa sem abrir fotos QA",
    });
    rep.check(
      "review_contract_identity recusa aprovação antes de abrir artefatos ('review_incomplete')",
      prematureApprove.ok && prematureApprove.data === "review_incomplete",
      `HTTP ${prematureApprove.status} data=${JSON.stringify(prematureApprove.data)}`,
      { role: "operator", fileLine: "supabase/migrations/202611260352_contract_identity_review.sql:197" },
    );

    const opCookie = sb.authCookie(OP);
    const openedStatuses = [];
    for (const art of ["document", "frame-0", "frame-1", "frame-2"]) {
      const res = await fetch(`${cfg.adminBase}/api/operador/identidade/${capId}/${art}`, { headers: { cookie: opCookie } });
      openedStatuses.push(`${art}:${res.status}`);
    }
    rep.check(
      "operador abre os 4 artefatos em /api/operador/identidade/[id]/[artifact] (HTTP 200)",
      openedStatuses.every((s) => s.endsWith(":200")),
      openedStatuses.join(", "),
      { role: "operator", fileLine: "src/app/api/operador/identidade/[id]/[artifact]/route.ts" },
    );

    const approveId = await sb.rpc(OP, "review_contract_identity", {
      p_id: capId,
      p_decision: "approved",
      p_reason: "Documento e rosto conferidos no teste QA",
    });
    rep.check(
      "operador aprova identidade após revisar artefatos ('approved')",
      approveId.ok && approveId.data === "approved",
      `HTTP ${approveId.status} data=${JSON.stringify(approveId.data)}`,
      { role: "operator", fileLine: "supabase/migrations/202611260352_contract_identity_review.sql:205" },
    );

    // Cookie de challenge no modo next dev (NODE_ENV != production -> sem prefixo __Host-)
    const cookieName = `cmp-identity-${sha256(linkB2).slice(0, 24)}`;
    const idCookieHeader = `${cookieName}=${challenge}; __Host-${cookieName}=${challenge}`;

    const wrongNameAccept = await fetch(`${cfg.storeBase}/api/contratos/aceite`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: clientOrigin, cookie: idCookieHeader },
      body: JSON.stringify({ token: linkB2, full_name: "Outro Nome Errado", sha256: contractB.body_sha256, accepted: true }),
    });
    const wrongNameBody = await wrongNameAccept.json().catch(() => null);
    rep.check(
      "POST /api/contratos/aceite recusa nome divergente ('name_mismatch')",
      wrongNameBody?.result === "name_mismatch",
      `HTTP ${wrongNameAccept.status} ${JSON.stringify(wrongNameBody)}`,
      { role: "customer", fileLine: "src/app/api/contratos/aceite/route.ts:66" },
    );

    const acceptOk = await fetch(`${cfg.storeBase}/api/contratos/aceite`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: clientOrigin, cookie: idCookieHeader },
      body: JSON.stringify({ token: linkB2, full_name: "Diego Identidade Fluxo QA", sha256: contractB.body_sha256, accepted: true }),
    });
    const acceptOkBody = await acceptOk.json().catch(() => null);
    rep.check(
      "POST /api/contratos/aceite conclui aceite com identidade aprovada (result='accepted')",
      acceptOk.status === 200 && acceptOkBody?.result === "accepted",
      `HTTP ${acceptOk.status} ${JSON.stringify(acceptOkBody)}`,
      { role: "customer", fileLine: "src/app/api/contratos/aceite/route.ts:67" },
    );

    const contractBAfter = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleBId}&select=status,accepted_at,accepted_name,accepted_pdf_sha256,accepted_pdf_path,accepted_channel,identity_verification_id`)).data?.[0];
    rep.check(
      "evidência persistida com identidade: status='accepted', PDF SHA-256 + path, canal='portal_link', identity_verification_id gravado",
      contractBAfter?.status === "accepted"
        && Boolean(contractBAfter.accepted_at)
        && /^[0-9a-f]{64}$/.test(contractBAfter.accepted_pdf_sha256 ?? "")
        && Boolean(contractBAfter.accepted_pdf_path)
        && contractBAfter.accepted_channel === "portal_link"
        && contractBAfter.identity_verification_id === capId,
      JSON.stringify(contractBAfter),
      { role: "customer", category: "WRONG DATA", fileLine: "supabase/migrations/202611260351_contract_identity_context.sql:34" },
    );

    const portalAfterAccept = await sb.getPage(cfg.storeBase, `/c/${linkB2}`);
    rep.check(
      "portal /c/[token] após aceite mostra 'Contrato assinado' e seção 'Parcelas'",
      portalAfterAccept.status === 200 && portalAfterAccept.text.includes("Contrato assinado") && portalAfterAccept.text.includes("Parcelas"),
      `HTTP ${portalAfterAccept.status}`,
      { role: "customer", fileLine: "src/app/c/[token]/page.tsx:169" },
    );
  } else {
    const idIp = `198.51.100.${200 + Math.floor(Math.random() * 40)}`;
    const postPortalId = async ({ origin = clientOrigin, consent = "yes", docBytes = makePngBytes(0), frames = [makePngBytes(1), makePngBytes(2), makePngBytes(3)] } = {}) => {
      const form = new FormData();
      form.set("consent", consent);
      form.set("document_type", "rg");
      form.set("body_sha256", contractB.body_sha256);
      form.append("document", new Blob([docBytes], { type: "image/png" }), "rg.png");
      frames.forEach((bytes, idx) => form.append("frame", new Blob([bytes], { type: "image/png" }), `frame-${idx}.png`));
      const headers = { "cf-connecting-ip": idIp };
      if (origin) headers.Origin = origin;
      const r = await fetch(`${cfg.storeBase}/api/identidade/contrato/${linkB2}`, { method: "POST", headers, body: form });
      const data = await r.json().catch(() => null);
      return { status: r.status, data, cookies: sb.extractCookies(r) };
    };

    const badOrigin = await postPortalId({ origin: "https://evil.example" });
    rep.check(
      "captura de identidade no portal recusa Origin estrangeiro (HTTP 403)",
      badOrigin.status === 403,
      `HTTP ${badOrigin.status} ${JSON.stringify(badOrigin.data)}`,
      { role: "customer", fileLine: "src/app/api/identidade/contrato/[token]/route.ts:28" },
    );

    const sameFrames = await postPortalId({ frames: [makePngBytes(1), makePngBytes(1), makePngBytes(1)] });
    rep.check(
      "captura de identidade recusa 3 frames idênticos (HTTP 400)",
      sameFrames.status === 400,
      `HTTP ${sameFrames.status} ${JSON.stringify(sameFrames.data)}`,
      { role: "customer", fileLine: "src/app/api/identidade/contrato/[token]/route.ts:94" },
    );

    const captureOk = await postPortalId();
    const idCookieEntry = Object.entries(captureOk.cookies).find(([k]) => k.includes("cmp-identity-"));
    const idCookieHeader = idCookieEntry ? `${idCookieEntry[0]}=${idCookieEntry[1]}` : "";
    rep.check(
      "captura válida (RG + 3 frames distintos) retorna 200 e emite cookie cmp-identity-*",
      captureOk.status === 200 && captureOk.data?.ok === true && Boolean(idCookieHeader),
      `HTTP ${captureOk.status} body=${JSON.stringify(captureOk.data)} cookies=${JSON.stringify(Object.keys(captureOk.cookies))}`,
      { role: "customer", fileLine: "src/app/api/identidade/contrato/[token]/route.ts:88" },
    );

    // 4) Conferir fila de revisão de identidade do operador (RPC + página HTML /operador/identidade)
    const reviewsRes = await sb.rpc(OP, "list_contract_identity_reviews", {});
    const reviewItem = (reviewsRes.data ?? []).find((r) => r.signer_cpf === appB.cpf);
    rep.check(
      "captura aparece na fila list_contract_identity_reviews() do operador",
      reviewsRes.ok && Boolean(reviewItem?.id),
      `HTTP ${reviewsRes.status} count=${reviewsRes.data?.length ?? 0}`,
      { role: "operator", fileLine: "supabase/migrations/202612220553_contract_identity_status_visibility.sql:94" },
    );

    const opIdPage = await sb.getPage(cfg.adminBase, "/operador/identidade", { session: OP });
    rep.check(
      "tela /operador/identidade abre (HTTP 200) e lista o cliente aguardando conferência",
      opIdPage.status === 200 && !opIdPage.broken && opIdPage.text.includes("Diego Identidade Fluxo QA"),
      `HTTP ${opIdPage.status} broken=${opIdPage.broken}`,
      { role: "operator", fileLine: "src/app/operador/identidade/page.tsx:35" },
    );

    if (reviewItem?.id) {
      // Operador tenta aprovar SEM abrir artefatos -> deve retornar 'review_incomplete'
      const prematureApprove = await sb.rpc(OP, "review_contract_identity", {
        p_id: reviewItem.id,
        p_decision: "approved",
        p_reason: "Tentativa sem abrir fotos QA",
      });
      rep.check(
        "review_contract_identity recusa aprovação antes de o operador abrir os artefatos ('review_incomplete')",
        prematureApprove.ok && prematureApprove.data === "review_incomplete",
        `HTTP ${prematureApprove.status} data=${JSON.stringify(prematureApprove.data)}`,
        { role: "operator", fileLine: "supabase/migrations/202611260352_contract_identity_review.sql:197" },
      );

      // Operador abre os 4 artefatos via rota autenticada /api/operador/identidade/[id]/[artifact]
      const artifacts = ["document", "frame-0", "frame-1", "frame-2"];
      const opCookie = sb.authCookie(OP);
      const openedStatuses = [];
      for (const art of artifacts) {
        const res = await fetch(`${cfg.adminBase}/api/operador/identidade/${reviewItem.id}/${art}`, {
          headers: { cookie: opCookie },
        });
        openedStatuses.push(`${art}:${res.status}`);
      }
      rep.check(
        "operador abre os 4 artefatos de identidade (document + frame-0..2 → HTTP 200)",
        openedStatuses.every((s) => s.endsWith(":200")),
        openedStatuses.join(", "),
        { role: "operator", fileLine: "src/app/api/operador/identidade/[id]/[artifact]/route.ts" },
      );

      // Agora operador aprova identidade
      const approveId = await sb.rpc(OP, "review_contract_identity", {
        p_id: reviewItem.id,
        p_decision: "approved",
        p_reason: "Documento e rosto conferidos no teste QA",
      });
      rep.check(
        "operador aprova identidade após revisar artefatos ('approved')",
        approveId.ok && approveId.data === "approved",
        `HTTP ${approveId.status} data=${JSON.stringify(approveId.data)}`,
        { role: "operator", fileLine: "supabase/migrations/202611260352_contract_identity_review.sql:205" },
      );

      // Cliente tenta aceitar com nome errado -> name_mismatch
      const wrongNameAccept = await fetch(`${cfg.storeBase}/api/contratos/aceite`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: clientOrigin, cookie: idCookieHeader },
        body: JSON.stringify({ token: linkB2, full_name: "Outro Nome Errado", sha256: contractB.body_sha256, accepted: true }),
      });
      const wrongNameBody = await wrongNameAccept.json().catch(() => null);
      rep.check(
        "aceite com nome divergente é recusado ('name_mismatch')",
        wrongNameBody?.result === "name_mismatch",
        `HTTP ${wrongNameAccept.status} ${JSON.stringify(wrongNameBody)}`,
        { role: "customer", fileLine: "src/app/api/contratos/aceite/route.ts:66" },
      );

      // Cliente aceita com nome completo correto + cookie de identidade
      const acceptOk = await fetch(`${cfg.storeBase}/api/contratos/aceite`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: clientOrigin, cookie: idCookieHeader },
        body: JSON.stringify({ token: linkB2, full_name: "Diego Identidade Fluxo QA", sha256: contractB.body_sha256, accepted: true }),
      });
      const acceptOkBody = await acceptOk.json().catch(() => null);
      rep.check(
        "cliente aceita contrato com identidade via portal (result='accepted')",
        acceptOk.status === 200 && acceptOkBody?.result === "accepted",
        `HTTP ${acceptOk.status} ${JSON.stringify(acceptOkBody)}`,
        { role: "customer", fileLine: "src/app/api/contratos/aceite/route.ts:67" },
      );

      const contractBAfter = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleBId}&select=status,accepted_at,accepted_name,accepted_pdf_sha256,accepted_pdf_path,accepted_channel,identity_verification_id`)).data?.[0];
      rep.check(
        "evidência persistida: status='accepted', PDF SHA-256 + path, canal='portal_link', identity_verification_id vinculado",
        contractBAfter?.status === "accepted"
          && Boolean(contractBAfter.accepted_at)
          && /^[0-9a-f]{64}$/.test(contractBAfter.accepted_pdf_sha256 ?? "")
          && Boolean(contractBAfter.accepted_pdf_path)
          && contractBAfter.accepted_channel === "portal_link"
          && contractBAfter.identity_verification_id === reviewItem.id,
        JSON.stringify(contractBAfter),
        { role: "customer", category: "WRONG DATA", fileLine: "supabase/migrations/202611260351_contract_identity_context.sql:34" },
      );

      const portalAfterAccept = await sb.getPage(cfg.storeBase, `/c/${linkB2}`);
      rep.check(
        "portal /c/[token] após aceite mostra 'Contrato assinado' e seção 'Parcelas'",
        portalAfterAccept.status === 200 && portalAfterAccept.text.includes("Contrato assinado") && portalAfterAccept.text.includes("Parcelas"),
        `HTTP ${portalAfterAccept.status}`,
        { role: "customer", fileLine: "src/app/c/[token]/page.tsx:169" },
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 2E. Aceite de contrato no App do Cliente (/api/cliente/aceite + /api/cliente/aceite/identidade)
  //     Testa com identity_required=false (padrão real do sandbox!) o que acontece no UI do App
  //     (AppContractAccept consulta GET /api/cliente/aceite/identidade antes de liberar o botão Aceitar!)
  //     e depois testa o POST /api/cliente/aceite + fronteira Asaas da entrada.
  // ---------------------------------------------------------------------------
  rep.group("2E. Aceite no App do Cliente (identity_required=false + fronteira Asaas da entrada)");
  // Restaura contract_identity_required=false e cria Venda C (com entrada R$ 250,00, sem identidade obrigatória)
  await sb.service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", { contract_identity_required: false });
  const appC = await sb.createAndSubmitApplication(ST, storeId, {
    fullName: "Elisa AppCliente QA",
    saleAmountCents: 100000,
    entryCents: 25000,
    installmentCount: 4,
    firstDueOn: dayInBrazil(30),
    description: "Fogao App Cliente QA",
  });
  loginCpfsToClean.push(appC.cpf);
  await sb.rpc(OP, "start_application_review", { p_application_id: appC.applicationId });
  await sb.rpc(OP, "review_application", {
    p_application_id: appC.applicationId,
    p_action: "approved",
    p_reason: "Aprovacao QA venda C sem identidade obrigatoria",
    p_approved_sale_amount_cents: 100000,
    p_approved_entry_cents: 25000,
    p_approved_installment_count: 4,
    p_approved_addon_rate_bps: 500,
    p_valid_until: dayInBrazil(7),
    p_requested_documents: [],
  });
  const saleCId = (await sb.rpc(ST, "complete_sale", { p_application_id: appC.applicationId, p_first_due_on: dayInBrazil(30) }, storeHeaders)).data;
  const contractC = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleCId}&select=status,body_sha256,identity_required`)).data?.[0];

  const codeC = "135790";
  await sb.srpc("start_customer_login", { p_cpf: appC.cpf, p_code_hash: customerLoginCodeHash(cfg.cronSecret, appC.cpf, codeC) });
  const enterC = await fetch(`${cfg.storeBase}/api/cliente/entrar`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin, "cf-connecting-ip": "198.51.100.188" },
    body: JSON.stringify({ cpf: appC.cpf, code: codeC }),
  });
  const cookieC = `__Host-cmp_cliente=${sb.extractCookies(enterC)["__Host-cmp_cliente"]}`;

  // Checagem crítica: AppContractAccept chama GET /api/cliente/aceite/identidade para TODO contrato pendente!
  // Se o contrato tem identity_required=false, o endpoint DEVE retornar 200 { state: "not_required" } mesmo com CONTRACT_IDENTITY_CAPTURE_ENABLED=0,
  // caso contrário o botão "Aceitar contrato" no app do cliente fica permanentemente desabilitado!
  const faceCheckC = await fetch(`${cfg.storeBase}/api/cliente/aceite/identidade?sale_id=${saleCId}`, {
    headers: { cookie: cookieC },
  });
  const faceCheckCBody = await faceCheckC.json().catch(() => null);
  rep.check(
    "GET /api/cliente/aceite/identidade retorna 200 state='not_required' para contrato com identity_required=false (libera botão Aceitar no app)",
    contractC?.identity_required === false && faceCheckC.status === 200 && faceCheckCBody?.state === "not_required",
    `contract.identity_required=${contractC?.identity_required} HTTP ${faceCheckC.status} body=${JSON.stringify(faceCheckCBody)}`,
    {
      role: "customer",
      category: "BROKEN",
      expected: "HTTP 200 { state: 'not_required' } para liberar o botão Aceitar contrato no app",
      fileLine: "src/app/api/cliente/aceite/identidade/route.ts:24",
    },
  );

  // Testa POST /api/cliente/aceite diretamente (backend do aceite pelo app)
  const appAcceptC = await fetch(`${cfg.storeBase}/api/cliente/aceite`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: clientOrigin, cookie: cookieC },
    body: JSON.stringify({ sale_id: saleCId, full_name: "Elisa AppCliente QA", sha256: contractC.body_sha256, accepted: true }),
  });
  const appAcceptCBody = await appAcceptC.json().catch(() => null);
  const contractCAfter = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleCId}&select=status,accepted_channel,accepted_pdf_sha256`)).data?.[0];
  rep.check(
    "POST /api/cliente/aceite conclui aceite pelo app (result='accepted', accepted_channel='customer_session', PDF SHA-256 gravado)",
    appAcceptC.status === 200 && appAcceptCBody?.result === "accepted" && contractCAfter?.status === "accepted" && contractCAfter?.accepted_channel === "customer_session" && /^[0-9a-f]{64}$/.test(contractCAfter?.accepted_pdf_sha256 ?? ""),
    `HTTP ${appAcceptC.status} body=${JSON.stringify(appAcceptCBody)} db=${JSON.stringify(contractCAfter)}`,
    { role: "customer", fileLine: "src/app/api/cliente/aceite/route.ts:67" },
  );

  if (!cfg.asaasConfigured) {
    if (appAcceptCBody?.entry_charge === "not_configured") {
      rep.blocked(
        "emissão automática do Pix da entrada após aceite no app para em 'not_configured' (Asaas desligado no sandbox — nunca simula Pix)",
        `entry_charge=${appAcceptCBody.entry_charge}`,
        { role: "customer", fileLine: "src/lib/bank/entry-charge.ts:52" },
      );
    } else {
      rep.check(
        "com Asaas desligado, entry_charge deve ser 'not_configured' (nunca simulado)",
        false,
        `entry_charge=${JSON.stringify(appAcceptCBody?.entry_charge)}`,
        { role: "customer", category: "BROKEN", fileLine: "src/lib/bank/entry-charge.ts:52" },
      );
    }
  }

  // Também checa o bug de borda em customer_contract_face_capture_info quando captura expirou (>72h)
  const contractA = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleAId}&select=status,body_sha256,identity_required`)).data?.[0];
  rep.check("A venda A exige identidade", contractA?.identity_required === true);
  if (!cfg.contractIdentityCaptureEnabled) {
    rep.blocked("Captura no app, aprovação e nova captura após expiração", "Captura desativada no sandbox.");
  }
  if (contractA?.identity_required) {
    const faceInfoDirect = await sb.srpc("customer_contract_face_capture_info", { p_token: customerSessionToken, p_sale_id: saleAId });
    rep.check(
      "RPC customer_contract_face_capture_info retorna state='collect' + document_path para Venda A com identity_required=true",
      faceInfoDirect.ok && faceInfoDirect.data?.state === "collect" && Boolean(faceInfoDirect.data?.document_path),
      `HTTP ${faceInfoDirect.status} data=${JSON.stringify(faceInfoDirect.data)}`,
      { role: "customer", fileLine: "supabase/migrations/202612220553_contract_identity_status_visibility.sql:41" },
    );
  }

  if (cfg.contractIdentityCaptureEnabled && contractA?.identity_required) {
    const faceStateRes = await fetch(`${cfg.storeBase}/api/cliente/aceite/identidade?sale_id=${saleAId}`, {
      headers: { cookie: customerCookieHeader },
    });
    const faceState = await faceStateRes.json().catch(() => null);
    rep.check(
      "GET /api/cliente/aceite/identidade retorna state='collect' para contrato pendente com documento de identidade",
      faceStateRes.status === 200 && faceState?.state === "collect",
      `HTTP ${faceStateRes.status} ${JSON.stringify(faceState)}`,
      { role: "customer", fileLine: "src/app/api/cliente/aceite/identidade/route.ts:33" },
    );

    const formFace = new FormData();
    formFace.set("sale_id", saleAId);
    formFace.set("consent", "yes");
    formFace.append("frame", new Blob([makePngBytes(1)], { type: "image/png" }), "f0.png");
    formFace.append("frame", new Blob([makePngBytes(2)], { type: "image/png" }), "f1.png");
    formFace.append("frame", new Blob([makePngBytes(3)], { type: "image/png" }), "f2.png");
    const facePostRes = await fetch(`${cfg.storeBase}/api/cliente/aceite/identidade`, {
      method: "POST",
      headers: {
        Origin: clientOrigin,
        cookie: customerCookieHeader,
        "cf-connecting-ip": `198.51.100.${120 + Math.floor(Math.random() * 50)}`,
      },
      body: formFace,
    });
    const facePostBody = await facePostRes.json().catch(() => null);
    rep.check(
      "POST /api/cliente/aceite/identidade envia 3 frames e entra em 'pending_review'",
      facePostRes.status === 200 && facePostBody?.ok === true && facePostBody?.state === "pending_review",
      `HTTP ${facePostRes.status} ${JSON.stringify(facePostBody)}`,
      { role: "customer", fileLine: "src/app/api/cliente/aceite/identidade/route.ts:96" },
    );

    // Operador revisa a captura da Venda A
    const reviewsA = await sb.rpc(OP, "list_contract_identity_reviews", {});
    const reviewA = (reviewsA.data ?? []).find((r) => r.signer_cpf === appA.cpf);
    rep.check("A captura sintética do app aparece para o operador", reviewsA.ok && Boolean(reviewA?.id));
    if (reviewA?.id) {
      // Testa caso de borda: se valid_until expirar (simulado apenas se quisermos testar state='expired') —
      // NÃO alteramos para não sujar; apenas checamos que o fluxo normal aprova e conclui!
      const opCookie = sb.authCookie(OP);
      for (const art of ["document", "frame-0", "frame-1", "frame-2"]) {
        await fetch(`${cfg.adminBase}/api/operador/identidade/${reviewA.id}/${art}`, { headers: { cookie: opCookie } });
      }
      const approveA = await sb.rpc(OP, "review_contract_identity", {
        p_id: reviewA.id,
        p_decision: "approved",
        p_reason: "Identidade app cliente conferida QA",
      });
      rep.check(
        "operador aprova captura facial vinda do app do cliente",
        approveA.ok && approveA.data === "approved",
        `HTTP ${approveA.status} data=${JSON.stringify(approveA.data)}`,
        { role: "operator", fileLine: "src/app/operador/identidade/actions.ts:49" },
      );

      const ready = await fetch(`${cfg.storeBase}/api/cliente/aceite/identidade?sale_id=${saleAId}`, { headers: { cookie: customerCookieHeader } });
      rep.check("A mesma sessão passa de análise para pronta antes do aceite", ready.ok && (await ready.json()).state === "ready");
      // Agora testa o aceite via POST /api/cliente/aceite
      const appAccept = await fetch(`${cfg.storeBase}/api/cliente/aceite`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: clientOrigin, cookie: customerCookieHeader },
        body: JSON.stringify({ sale_id: saleAId, full_name: "Carla Entrada Fluxo QA", sha256: contractA.body_sha256, accepted: true }),
      });
      const appAcceptBody = await appAccept.json().catch(() => null);
      rep.check(
        "POST /api/cliente/aceite conclui aceite no app (result='accepted')",
        appAccept.status === 200 && appAcceptBody?.result === "accepted",
        `HTTP ${appAccept.status} ${JSON.stringify(appAcceptBody)}`,
        { role: "customer", fileLine: "src/app/api/cliente/aceite/route.ts:67" },
      );

      if (!cfg.asaasConfigured) {
        if (appAcceptBody?.entry_charge === "not_configured") {
          rep.blocked(
            "emissão automática do Pix da entrada após aceite para em 'not_configured' (Asaas desligado no sandbox — nunca simula Pix)",
            `entry_charge=${appAcceptBody.entry_charge}`,
            { role: "customer", fileLine: "src/lib/bank/entry-charge.ts:52" },
          );
        } else {
          rep.check(
            "com Asaas desligado, entry_charge deve ser 'not_configured' (nunca simulado)",
            false,
            `entry_charge=${JSON.stringify(appAcceptBody?.entry_charge)}`,
            { role: "customer", category: "BROKEN", fileLine: "src/lib/bank/entry-charge.ts:52" },
          );
        }
      }
    }

    // Teste explícito de borda: captura expirada em /api/cliente/aceite/identidade (state='expired')
    // Verifica se o cliente consegue reenviar após expirar 72h (ver src/app/api/cliente/aceite/identidade/route.ts:55).
    const enableIdentity = await sb.service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", { contract_identity_required: true });
    if (!enableIdentity.ok) throw new Error("Não foi possível preparar o cenário de expiração.");
    const appExpired = await sb.createAndSubmitApplication(ST, storeId, {
      fullName: "Eduardo Expirado Fluxo QA",
      saleAmountCents: 60000,
      entryCents: 0,
      installmentCount: 2,
      firstDueOn: dayInBrazil(20),
      description: "Teste Expiracao Identidade QA",
    });
    rep.check("Proposta enviada para a nova captura após expiração", appExpired.ok);
    if (appExpired.ok) {
      loginCpfsToClean.push(appExpired.cpf);
      await sb.rpc(OP, "start_application_review", { p_application_id: appExpired.applicationId });
      await sb.rpc(OP, "review_application", {
        p_application_id: appExpired.applicationId,
        p_action: "approved",
        p_reason: "Aprovacao QA teste expiracao",
        p_approved_sale_amount_cents: 60000,
        p_approved_entry_cents: 0,
        p_approved_installment_count: 2,
        p_approved_addon_rate_bps: 0,
        p_valid_until: dayInBrazil(7),
        p_requested_documents: [],
      });
      const saleExpId = (await sb.rpc(ST, "complete_sale", { p_application_id: appExpired.applicationId, p_first_due_on: dayInBrazil(20) }, storeHeaders)).data;
      if (!/^[a-f0-9-]{36}$/i.test(saleExpId)) throw new Error("Venda de expiração não criada.");
      const expCode = "246810";
      await sb.srpc("start_customer_login", { p_cpf: appExpired.cpf, p_code_hash: customerLoginCodeHash(cfg.cronSecret, appExpired.cpf, expCode) });
      const expEnter = await fetch(`${cfg.storeBase}/api/cliente/entrar`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: clientOrigin, "cf-connecting-ip": "198.51.100.199" },
        body: JSON.stringify({ cpf: appExpired.cpf, code: expCode }),
      });
      const expCookie = `__Host-cmp_cliente=${sb.extractCookies(expEnter)["__Host-cmp_cliente"]}`;
      const f1 = new FormData();
      f1.set("sale_id", saleExpId);
      f1.set("consent", "yes");
      f1.append("frame", new Blob([makePngBytes(1)], { type: "image/png" }), "a.png");
      f1.append("frame", new Blob([makePngBytes(2)], { type: "image/png" }), "b.png");
      f1.append("frame", new Blob([makePngBytes(3)], { type: "image/png" }), "c.png");
      const firstSubmit = await fetch(`${cfg.storeBase}/api/cliente/aceite/identidade`, {
        method: "POST",
        headers: { Origin: clientOrigin, cookie: expCookie, "cf-connecting-ip": "198.51.100.198" },
        body: f1,
      });
      const submitted = firstSubmit.status === 200 && (await firstSubmit.json()).state === "pending_review";
      rep.check("Captura inicial pendente para provar a expiração", submitted, `HTTP ${firstSubmit.status}`);
      if (submitted) {
        // Expira a janela de 72h desta captura QA no Postgres do sandbox para reproduzir o cenário real pós-72h
        psqlQuery(`update private.contract_identity_verifications set valid_until = consented_at + interval '1 microsecond' where sale_id = '${saleExpId}'`);
        const afterExpState = await (await fetch(`${cfg.storeBase}/api/cliente/aceite/identidade?sale_id=${saleExpId}`, { headers: { cookie: expCookie } })).json();
        const f2 = new FormData();
        f2.set("sale_id", saleExpId);
        f2.set("consent", "yes");
        f2.append("frame", new Blob([makePngBytes(4)], { type: "image/png" }), "a2.png");
        f2.append("frame", new Blob([makePngBytes(5)], { type: "image/png" }), "b2.png");
        f2.append("frame", new Blob([makePngBytes(6)], { type: "image/png" }), "c2.png");
        const retryAfterExp = await fetch(`${cfg.storeBase}/api/cliente/aceite/identidade`, {
          method: "POST",
          headers: { Origin: clientOrigin, cookie: expCookie, "cf-connecting-ip": "198.51.100.197" },
          body: f2,
        });
        const retryBody = await retryAfterExp.json().catch(() => null);
        rep.check(
          "borda: após captura facial expirar (>72h, state='expired'), cliente consegue reenviar nova captura pelo app",
          afterExpState?.state === "expired" && retryAfterExp.status === 200 && retryBody?.state === "pending_review",
          `state=${afterExpState?.state} retryHTTP=${retryAfterExp.status} retryBody=${JSON.stringify(retryBody)}`,
          { role: "customer", category: "BROKEN", fileLine: "src/app/api/cliente/aceite/identidade/route.ts:55" },
        );
      }
    }
  }
} catch (err) {
  rep.check("execução sem exceção não tratada", false, err instanceof Error ? err.stack : String(err));
} finally {
  // Restaura platform_settings.contract_identity_required exatamente ao valor original
  if (originalIdentityRequired !== null) {
    const restored = await sb.service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", {
      contract_identity_required: originalIdentityRequired,
    }).catch(() => null);
    rep.check("Configuração original da identidade restaurada", restored?.ok === true);
  }
  for (const cpf of loginCpfsToClean) {
    await sb.service("DELETE", `/rest/v1/customer_login_codes?cpf=eq.${cpf}`).catch(() => null);
  }
}

const out = rep.summary();
process.exit(out.failCount > 0 ? 1 : 0);
