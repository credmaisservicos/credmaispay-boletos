// Suíte 01 — Fluxo de Venda: Ficha, Proposta, Documentos e Decisões do Operador
//
// Escopo coberto:
//   1A. Ficha de autoatendimento (/ficha/[slug] → POST /api/ficha/[slug]) + abertura pela loja
//   1B. Criação atômica de cliente + rascunho (save_store_application_draft) + validações de documento + submit_application
//   1C. Operador assume (start_application_review) → Pedir informação (needs_information) → Loja complementa e reenvia
//   1D. Operador analisa e Recusa (rejected) → Venda bloqueada + histórico preservado
//   1E. Operador analisa e Aprova (approved) → Conferência exata em centavos (com entrada e com divisão inexata)
//   1F. Cancelamento de proposta aprovada antes da venda (cancel_application)
//
// Uso no sandbox (Fase 2):
//   node --env-file=/opt/credmais-sandbox/private/app.env tests/e2e-sandbox/fluxo-venda/01-ficha-proposta-e-decisoes.mjs

import { randomUUID } from "node:crypto";
import {
  createReporter,
  createSandboxClient,
  dayInBrazil,
  expectedInstallmentTerms,
  freshCpf,
  getConfig,
  makePngBytes,
} from "./_helpers.mjs";

const cfg = getConfig();
const sb = createSandboxClient(cfg);
const rep = createReporter("01-ficha-proposta-e-decisoes");

const createdAppIds = [];
const createdPreAppIds = [];

try {
  // Pré-condição: autenticar operador admin e loja admin com MFA real (aal2)
  rep.group("Pré-condição: autenticação real (operador + loja com MFA aal2)");
  const operator = await sb.signInSeed("operator");
  const store = await sb.signInSeed("store");
  const OP = operator.session;
  const ST = store.session;
  const storeId = store.storeId;
  const storeHeaders = { "x-active-store": storeId };
  rep.check("operador e loja autenticados com aal2", Boolean(OP.access_token && ST.access_token && storeId), "", {
    role: "operator/store",
  });

  // ---------------------------------------------------------------------------
  // 1A. Ficha de autoatendimento (/ficha/loja-teste-qa-sandbox)
  // Pré-condição: loja-teste-qa-sandbox ativa.
  // Passos:
  //   1. POST sem consentimento -> espera 400 { error: "invalid" }
  //   2. POST com CPF inválido -> espera 400
  //   3. POST válido com nome terminando em "QA" (evita envio externo) -> espera 200 { ok: true, upload_url }
  //   4. Loja lista /loja/fichas e muda status para "opened" via set_pre_application_status
  // ---------------------------------------------------------------------------
  rep.group("1A. Ficha pública de autoatendimento → loja abre ficha");
  const fichaCpf = freshCpf();
  const fichaOrigin = new URL(cfg.storeBase).origin;
  const fichaIp = `198.51.100.${10 + Math.floor(Math.random() * 200)}`;
  const postFicha = async (payload) => {
    const r = await fetch(`${cfg.storeBase}/api/ficha/loja-teste-qa-sandbox`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: fichaOrigin,
        "cf-connecting-ip": fichaIp,
      },
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => null);
    return { status: r.status, data };
  };

  const fichaNoConsent = await postFicha({
    full_name: "Carlos Ficha QA",
    cpf: fichaCpf,
    phone: "11977776666",
    consent: false,
  });
  rep.check(
    "ficha sem consentimento é recusada (HTTP 400)",
    fichaNoConsent.status === 400 && fichaNoConsent.data?.error === "invalid",
    `HTTP ${fichaNoConsent.status} ${JSON.stringify(fichaNoConsent.data)}`,
    { role: "customer", fileLine: "src/app/api/ficha/[slug]/route.ts:30" },
  );

  const fichaBadCpf = await postFicha({
    full_name: "Carlos Ficha QA",
    cpf: "11111111111",
    phone: "11977776666",
    consent: true,
  });
  rep.check(
    "ficha com CPF inválido é recusada (HTTP 400)",
    fichaBadCpf.status === 400,
    `HTTP ${fichaBadCpf.status} ${JSON.stringify(fichaBadCpf.data)}`,
    { role: "customer", fileLine: "src/app/api/ficha/[slug]/route.ts:71" },
  );

  const fichaOk = await postFicha({
    full_name: "Carlos Ficha QA",
    cpf: fichaCpf,
    birth_date: "1991-04-20",
    phone: "11977776666",
    email: `qa-ficha-${fichaCpf.slice(-4)}@teste.invalid`,
    postal_code: "01001000",
    address_line: "Rua Direita",
    address_number: "50",
    neighborhood: "Centro",
    city: "Sao Paulo",
    state: "SP",
    occupation: "Motorista",
    monthly_income: "4500,00",
    product: "Smartphone QA",
    amount: "1500,00",
    consent: true,
  });
  rep.check(
    "ficha pública válida cria pré-cadastro e retorna upload_url (HTTP 200)",
    fichaOk.status === 200 && fichaOk.data?.ok === true && typeof fichaOk.data?.upload_url === "string" && fichaOk.data.upload_url.includes("/enviar/"),
    `HTTP ${fichaOk.status} ${JSON.stringify(fichaOk.data)}`,
    { role: "customer", fileLine: "src/app/api/ficha/[slug]/route.ts:99" },
  );

  const preApps = await sb.restGet(ST, `pre_applications?store_id=eq.${storeId}&cpf=eq.${fichaCpf}&select=id,status&order=created_at.desc&limit=1`, storeHeaders);
  const preApp = preApps.data?.[0];
  if (preApp?.id) createdPreAppIds.push(preApp.id);
  rep.check(
    "loja enxerga a pré-ficha em pre_applications com status inicial 'new'",
    Boolean(preApp?.id) && preApp.status === "new",
    `rows=${JSON.stringify(preApps.data)}`,
    { role: "store", fileLine: "src/app/loja/fichas/page.tsx:58" },
  );

  if (preApp?.id) {
    const openPre = await sb.rpc(ST, "set_pre_application_status", { p_id: preApp.id, p_status: "opened" }, storeHeaders);
    const afterOpen = await sb.restGet(ST, `pre_applications?id=eq.${preApp.id}&select=status`, storeHeaders);
    rep.check(
      "loja abre pré-ficha (status 'opened')",
      openPre.ok && afterOpen.data?.[0]?.status === "opened",
      `rpc=${openPre.status} status=${afterOpen.data?.[0]?.status}`,
      { role: "store", fileLine: "src/app/actions/store-tools.ts:104" },
    );
    const fichasPage = await sb.getPage(cfg.storeBase, "/loja/fichas", { session: ST, activeStoreId: storeId });
    rep.check(
      "tela /loja/fichas abre sem erro (HTTP 200) e mostra a ficha recebida",
      fichasPage.status === 200 && !fichasPage.broken && fichasPage.text.includes("Carlos Ficha QA"),
      `HTTP ${fichasPage.status} broken=${fichasPage.broken}`,
      { role: "store", fileLine: "src/app/loja/fichas/page.tsx:58" },
    );
    const novaFromFicha = await sb.getPage(cfg.storeBase, `/loja/solicitacoes/nova?ficha=${preApp.id}`, { session: ST, activeStoreId: storeId });
    rep.check(
      "tela /loja/solicitacoes/nova?ficha=<id> carrega com dados da pré-ficha (HTTP 200)",
      novaFromFicha.status === 200 && !novaFromFicha.broken && novaFromFicha.text.includes("Carlos Ficha QA"),
      `HTTP ${novaFromFicha.status} broken=${novaFromFicha.broken}`,
      { role: "store", fileLine: "src/app/loja/solicitacoes/nova/page.tsx" },
    );
  }

  // ---------------------------------------------------------------------------
  // 1B. Loja cria rascunho de proposta + valida documentos + envia para análise
  // Pré-condição: loja autenticada, taxas carregadas de platform_settings.
  // Valores exatos: venda = 150000 centavos (R$ 1.500,00), entrada = 30000 (R$ 300,00), 6x mensal.
  // ---------------------------------------------------------------------------
  rep.group("1B. Rascunho atômico + validações de envio + submit_application");
  const settingsRes = await sb.restGet(ST, "platform_settings?singleton=eq.true&select=default_addon_rate_bps,default_weekly_rate_bps,default_fortnightly_rate_bps", storeHeaders);
  const monthlyBps = settingsRes.data?.[0]?.default_addon_rate_bps ?? 1299;
  const expectedProposal = expectedInstallmentTerms({
    saleAmountCents: 150000,
    entryCents: 30000,
    count: 6,
    rateBps: monthlyBps,
  });

  const cpf1 = freshCpf();
  const reqKey1 = randomUUID();
  const firstDue1 = dayInBrazil(30);
  const draft1Res = await sb.rpc(ST, "save_store_application_draft", {
    p_request_key: reqKey1,
    p_customer: {
      full_name: "Ana Paula Fluxo QA",
      cpf: cpf1,
      birth_date: "1990-08-12",
      phone: "11988881111",
      email: `qa-ana-${cpf1.slice(-4)}@teste.invalid`,
      postal_code: "01001000",
      address_line: "Av Paulista",
      address_number: "1000",
      address_complement: null,
      neighborhood: "Bela Vista",
      city: "Sao Paulo",
      state: "SP",
      occupation: "Comerciante",
      monthly_income_cents: 550000,
    },
    p_application: {
      buyer_company: null,
      product_id: null,
      variant_id: null,
      proposed_sale_amount_cents: 150000,
      proposed_cash_price_cents: null,
      proposed_entry_cents: 30000,
      proposed_installment_count: 6,
      proposed_installment_cents: expectedProposal.installmentCents,
      proposed_payment_frequency: "monthly",
      proposed_first_due_on: firstDue1,
      sale_description: "Notebook Fluxo QA 1500",
      customer_waiting: true,
    },
    p_expenses: [
      { category: "moradia", monthly_cents: 150000 },
      { category: "alimentacao", monthly_cents: 80000 },
    ],
  }, storeHeaders);

  const app1Id = draft1Res.data;
  if (typeof app1Id === "string") createdAppIds.push(app1Id);
  rep.check(
    "loja cria rascunho atômico (cliente + proposta + despesas)",
    draft1Res.ok && typeof app1Id === "string",
    `HTTP ${draft1Res.status} ${JSON.stringify(draft1Res.data)}`,
    { role: "store", fileLine: "src/app/actions/applications.ts:223" },
  );

  const app1Row = (await sb.restGet(ST, `applications?id=eq.${app1Id}&select=id,protocol,status,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_payment_frequency`, storeHeaders)).data?.[0];
  rep.check(
    "rascunho salvo com status='draft' e valores exatos em centavos",
    app1Row?.status === "draft"
      && Number(app1Row.proposed_sale_amount_cents) === 150000
      && Number(app1Row.proposed_entry_cents) === 30000
      && app1Row.proposed_installment_count === 6
      && Number(app1Row.proposed_installment_cents) === expectedProposal.installmentCents,
    `row=${JSON.stringify(app1Row)} expectedInstallment=${expectedProposal.installmentCents}`,
    { role: "store", category: "WRONG DATA", fileLine: "supabase/migrations/202611270477_atomic_store_application_draft.sql:65" },
  );

  // Tentar enviar sem documentos completos -> deve recusar (22023 ou 23514)
  const submitEmpty = await sb.rpc(ST, "submit_application", { p_application_id: app1Id, p_documents: [] }, storeHeaders);
  rep.check(
    "submit_application recusa lista vazia de documentos",
    !submitEmpty.ok && ["22023", "23514"].includes(submitEmpty.data?.code),
    `HTTP ${submitEmpty.status} ${JSON.stringify(submitEmpty.data)}`,
    { role: "store", fileLine: "supabase/migrations/202611260287_grouped_bank_statements.sql:38" },
  );

  // Tentar enviar com arquivo inexistente no Storage -> deve recusar (23503)
  const fakeDocs = [
    { document_type: "identity", file_name: "id.png", mime_type: "image/png", file_size_bytes: 100, object_path: `${storeId}/${app1Id}/${randomUUID()}.png`, statement_month: null },
    { document_type: "address", file_name: "end.png", mime_type: "image/png", file_size_bytes: 100, object_path: `${storeId}/${app1Id}/${randomUUID()}.png`, statement_month: null },
    { document_type: "bank_statement", file_name: "e1.png", mime_type: "image/png", file_size_bytes: 100, object_path: `${storeId}/${app1Id}/${randomUUID()}.png`, statement_month: "2026-09-01" },
    { document_type: "bank_statement", file_name: "e2.png", mime_type: "image/png", file_size_bytes: 100, object_path: `${storeId}/${app1Id}/${randomUUID()}.png`, statement_month: "2026-10-01" },
    { document_type: "bank_statement", file_name: "e3.png", mime_type: "image/png", file_size_bytes: 100, object_path: `${storeId}/${app1Id}/${randomUUID()}.png`, statement_month: "2026-11-01" },
    { document_type: "payslip", file_name: "renda.png", mime_type: "image/png", file_size_bytes: 100, object_path: `${storeId}/${app1Id}/${randomUUID()}.png`, statement_month: null },
  ];
  const submitGhost = await sb.rpc(ST, "submit_application", { p_application_id: app1Id, p_documents: fakeDocs }, storeHeaders);
  rep.check(
    "submit_application recusa documento não enviado ao Storage (23503)",
    !submitGhost.ok && submitGhost.data?.code === "23503",
    `HTTP ${submitGhost.status} ${JSON.stringify(submitGhost.data)}`,
    { role: "store", fileLine: "supabase/migrations/202611260287_grouped_bank_statements.sql:65" },
  );

  // Upload real dos 6 documentos + submit_application
  const docs1 = await sb.uploadFullDocumentSet(ST, storeId, app1Id);
  const submit1 = await sb.rpc(ST, "submit_application", { p_application_id: app1Id, p_documents: docs1 }, storeHeaders);
  rep.check(
    "loja envia proposta com os 6 documentos reais",
    submit1.ok,
    `HTTP ${submit1.status} ${JSON.stringify(submit1.data)}`,
    { role: "store", fileLine: "src/app/actions/applications.ts:340" },
  );

  const app1Submitted = (await sb.restGet(ST, `applications?id=eq.${app1Id}&select=status,submitted_at,protocol`, storeHeaders)).data?.[0];
  const activeDocs1 = (await sb.restGet(ST, `application_documents?application_id=eq.${app1Id}&active=eq.true&select=id,document_type`, storeHeaders)).data ?? [];
  rep.check(
    "status muda para 'submitted' com 6 documentos ativos e submitted_at preenchido",
    app1Submitted?.status === "submitted" && Boolean(app1Submitted.submitted_at) && activeDocs1.length === 6,
    `status=${app1Submitted?.status} docs=${activeDocs1.length}`,
    { role: "store", category: "WRONG DATA", fileLine: "supabase/migrations/202611260287_grouped_bank_statements.sql:92" },
  );

  const filaPage = await sb.getPage(cfg.adminBase, "/operador/fila", { session: OP });
  rep.check(
    "fila do operador (/operador/fila) lista a proposta recém-enviada",
    filaPage.status === 200 && !filaPage.broken && filaPage.text.includes(app1Submitted.protocol),
    `HTTP ${filaPage.status} broken=${filaPage.broken} hasProtocol=${filaPage.text.includes(app1Submitted?.protocol ?? "???")}`,
    { role: "operator", fileLine: "src/app/operador/fila/page.tsx" },
  );

  // ---------------------------------------------------------------------------
  // 1C. Operador assume → Pedir informação (needs_information) → Loja complementa
  // ---------------------------------------------------------------------------
  rep.group("1C. Operador pede informação (needs_information) → Loja complementa e reenvia");
  const startRev1 = await sb.rpc(OP, "start_application_review", { p_application_id: app1Id });
  const afterStart = (await sb.restGet(OP, `applications?id=eq.${app1Id}&select=status`)).data?.[0];
  rep.check(
    "operador assume análise (status='in_review')",
    startRev1.ok && afterStart?.status === "in_review",
    `rpc=${startRev1.status} status=${afterStart?.status}`,
    { role: "operator", fileLine: "supabase/migrations/202611030058_operator_flow_fixes.sql:9" },
  );

  const askInfo = await sb.rpc(OP, "review_application", {
    p_application_id: app1Id,
    p_action: "needs_information",
    p_reason: "Comprovante de endereco ilegivel no teste QA",
    p_approved_sale_amount_cents: null,
    p_approved_entry_cents: null,
    p_approved_installment_count: null,
    p_approved_addon_rate_bps: null,
    p_valid_until: null,
    p_requested_documents: ["address"],
  });
  const afterInfo = (await sb.restGet(ST, `applications?id=eq.${app1Id}&select=status`, storeHeaders)).data?.[0];
  rep.check(
    "operador registra pedido de informação (status='needs_information')",
    askInfo.ok && afterInfo?.status === "needs_information",
    `rpc=${askInfo.status} ${JSON.stringify(askInfo.data)} status=${afterInfo?.status}`,
    { role: "operator", fileLine: "src/app/actions/applications.ts:419" },
  );

  const storePendingPage = await sb.getPage(cfg.storeBase, `/loja/solicitacoes/${app1Id}`, { session: ST, activeStoreId: storeId });
  rep.check(
    "tela da loja mostra o pedido da análise e o motivo",
    storePendingPage.status === 200 && !storePendingPage.broken && storePendingPage.text.includes("Comprovante de endereco ilegivel"),
    `HTTP ${storePendingPage.status} broken=${storePendingPage.broken}`,
    { role: "store", category: "UNCLEAR", fileLine: "src/app/loja/solicitacoes/[id]/page.tsx" },
  );

  // Loja tenta trocar o CPF em needs_information -> deve ser bloqueado
  const swapCpf = await sb.rpc(ST, "save_store_application_draft", {
    p_request_key: reqKey1,
    p_customer: {
      full_name: "Ana Paula Fluxo QA",
      cpf: freshCpf(),
      birth_date: "1990-08-12",
      phone: "11988881111",
      email: `qa-ana-${cpf1.slice(-4)}@teste.invalid`,
      postal_code: "01001000",
      address_line: "Av Paulista",
      address_number: "1000",
      address_complement: null,
      neighborhood: "Bela Vista",
      city: "Sao Paulo",
      state: "SP",
      occupation: "Comerciante",
      monthly_income_cents: 550000,
    },
    p_application: {
      buyer_company: null,
      product_id: null,
      variant_id: null,
      proposed_sale_amount_cents: 150000,
      proposed_cash_price_cents: null,
      proposed_entry_cents: 30000,
      proposed_installment_count: 6,
      proposed_installment_cents: expectedProposal.installmentCents,
      proposed_payment_frequency: "monthly",
      proposed_first_due_on: firstDue1,
      sale_description: "Notebook Fluxo QA 1500",
      customer_waiting: true,
    },
    p_expenses: [{ category: "moradia", monthly_cents: 150000 }],
    p_existing_application_id: app1Id,
    p_expected_status: "needs_information",
  }, storeHeaders);
  rep.check(
    "loja não pode trocar CPF de proposta já enviada (needs_information)",
    !swapCpf.ok,
    `HTTP ${swapCpf.status} ${JSON.stringify(swapCpf.data)}`,
    { role: "store", fileLine: "src/app/actions/applications.ts:248" },
  );

  // Loja reenvia apenas o comprovante de endereço substituído
  const newAddressDoc = await sb.uploadAppDoc(ST, storeId, app1Id, "address", { mime: "image/png", bytes: makePngBytes(2) });
  const resubmit1 = await sb.rpc(ST, "submit_application", { p_application_id: app1Id, p_documents: [newAddressDoc] }, storeHeaders);
  const afterResubmit = (await sb.restGet(ST, `applications?id=eq.${app1Id}&select=status`, storeHeaders)).data?.[0];
  const docsAfterResubmit = (await sb.restGet(ST, `application_documents?application_id=eq.${app1Id}&select=id,document_type,active`, storeHeaders)).data ?? [];
  const activeCountAfter = docsAfterResubmit.filter((d) => d.active).length;
  const inactiveAddressAfter = docsAfterResubmit.filter((d) => !d.active && d.document_type === "address").length;
  rep.check(
    "reenvio parcial substitui apenas o endereço, mantém 6 ativos e volta para 'submitted'",
    resubmit1.ok && afterResubmit?.status === "submitted" && activeCountAfter === 6 && inactiveAddressAfter === 1,
    `rpc=${resubmit1.status} status=${afterResubmit?.status} active=${activeCountAfter} inactiveAddr=${inactiveAddressAfter}`,
    { role: "store", fileLine: "supabase/migrations/202611260287_grouped_bank_statements.sql:45" },
  );

  // ---------------------------------------------------------------------------
  // 1D. Operador analisa e Recusa (rejected)
  // ---------------------------------------------------------------------------
  rep.group("1D. Operador analisa e recusa (rejected)");
  const rejectedFlow = await sb.createAndSubmitApplication(ST, storeId, {
    fullName: "Bruno Recusado QA",
    saleAmountCents: 80000,
    entryCents: 0,
    installmentCount: 4,
    description: "Produto Recusa QA",
  });
  if (rejectedFlow.applicationId) createdAppIds.push(rejectedFlow.applicationId);
  rep.check("proposta para teste de recusa criada e enviada", rejectedFlow.ok, JSON.stringify(rejectedFlow.res?.data), {
    role: "store",
  });

  if (rejectedFlow.ok) {
    await sb.rpc(OP, "start_application_review", { p_application_id: rejectedFlow.applicationId });
    // Motivo curto (< 3 chars) deve falhar
    const shortReason = await sb.rpc(OP, "review_application", {
      p_application_id: rejectedFlow.applicationId,
      p_action: "rejected",
      p_reason: "no",
      p_approved_sale_amount_cents: null,
      p_approved_entry_cents: null,
      p_approved_installment_count: null,
      p_approved_addon_rate_bps: null,
      p_valid_until: null,
      p_requested_documents: [],
    });
    rep.check(
      "recusa com motivo < 3 caracteres é recusada pelo banco (22023)",
      !shortReason.ok && shortReason.data?.code === "22023",
      `HTTP ${shortReason.status} ${JSON.stringify(shortReason.data)}`,
      { role: "operator", fileLine: "supabase/migrations/202611260315_store_credit_portfolio.sql:103" },
    );

    const rejectRes = await sb.rpc(OP, "review_application", {
      p_application_id: rejectedFlow.applicationId,
      p_action: "rejected",
      p_reason: "Comprometimento de renda acima do permitido no teste QA",
      p_approved_sale_amount_cents: null,
      p_approved_entry_cents: null,
      p_approved_installment_count: null,
      p_approved_addon_rate_bps: null,
      p_valid_until: null,
      p_requested_documents: [],
    });
    const rejApp = (await sb.restGet(ST, `applications?id=eq.${rejectedFlow.applicationId}&select=status`, storeHeaders)).data?.[0];
    rep.check(
      "operador recusa proposta (status='rejected')",
      rejectRes.ok && rejApp?.status === "rejected",
      `rpc=${rejectRes.status} status=${rejApp?.status}`,
      { role: "operator", fileLine: "supabase/migrations/202611260315_store_credit_portfolio.sql:157" },
    );

    const completeRejected = await sb.rpc(ST, "complete_sale", {
      p_application_id: rejectedFlow.applicationId,
      p_first_due_on: dayInBrazil(20),
    }, storeHeaders);
    rep.check(
      "loja não consegue concluir venda de proposta recusada",
      !completeRejected.ok,
      `HTTP ${completeRejected.status} ${JSON.stringify(completeRejected.data)}`,
      { role: "store", fileLine: "src/app/actions/applications.ts:466" },
    );
  }

  // ---------------------------------------------------------------------------
  // 1E. Operador analisa e Aprova (approved) — conferência exata em centavos
  // ---------------------------------------------------------------------------
  rep.group("1E. Operador aprova com entrada + conferência de centavos e limites");
  await sb.rpc(OP, "start_application_review", { p_application_id: app1Id });

  // Aprovar valor acima do proposto (160000 > 150000) deve ser recusado
  const overApprove = await sb.rpc(OP, "review_application", {
    p_application_id: app1Id,
    p_action: "approved",
    p_reason: "Tentativa acima do proposto",
    p_approved_sale_amount_cents: 160000,
    p_approved_entry_cents: 30000,
    p_approved_installment_count: 6,
    p_approved_addon_rate_bps: 1000,
    p_valid_until: dayInBrazil(7),
    p_requested_documents: [],
  });
  rep.check(
    "aprovação acima do valor proposto é recusada (22023)",
    !overApprove.ok && overApprove.data?.code === "22023",
    `HTTP ${overApprove.status} ${JSON.stringify(overApprove.data)}`,
    { role: "operator", fileLine: "supabase/migrations/202611260315_store_credit_portfolio.sql:122" },
  );

  // Aprovação válida: venda 150000, entrada 30000, 6x, 1000 bps (10%/parcela sobre 150000 = 15000/parcela)
  // Esperado: total_installments = (150000 - 30000) + 6 * 15000 = 210000; installment = 35000.
  const approve1 = await sb.rpc(OP, "review_application", {
    p_application_id: app1Id,
    p_action: "approved",
    p_reason: "Aprovado com entrada no teste QA",
    p_approved_sale_amount_cents: 150000,
    p_approved_entry_cents: 30000,
    p_approved_installment_count: 6,
    p_approved_addon_rate_bps: 1000,
    p_valid_until: dayInBrazil(7),
    p_requested_documents: [],
  });
  const dec1 = (await sb.restGet(OP, `application_decisions?application_id=eq.${app1Id}&action=eq.approved&order=created_at.desc&limit=1&select=action,approved_sale_amount_cents,approved_entry_cents,approved_installment_count,approved_installment_cents,approved_addon_rate_bps,approved_total_installments_cents,valid_until`)).data?.[0];
  const app1Approved = (await sb.restGet(ST, `applications?id=eq.${app1Id}&select=status`, storeHeaders)).data?.[0];
  rep.check(
    "aprovação grava status='approved' e centavos exatos (total=210000, parcela=35000, entrada=30000)",
    approve1.ok
      && app1Approved?.status === "approved"
      && Number(dec1?.approved_sale_amount_cents) === 150000
      && Number(dec1?.approved_entry_cents) === 30000
      && dec1?.approved_installment_count === 6
      && dec1?.approved_addon_rate_bps === 1000
      && Number(dec1?.approved_total_installments_cents) === 210000
      && Number(dec1?.approved_installment_cents) === 35000,
    `rpc=${approve1.status} appStatus=${app1Approved?.status} dec=${JSON.stringify(dec1)}`,
    { role: "operator", category: "WRONG DATA", fileLine: "supabase/migrations/202611260315_store_credit_portfolio.sql:149" },
  );

  const vendaPageReady = await sb.getPage(cfg.storeBase, `/loja/solicitacoes/${app1Id}/venda`, { session: ST, activeStoreId: storeId });
  rep.check(
    "tela /loja/solicitacoes/[id]/venda mostra condições aprovadas e botão de confirmar venda",
    vendaPageReady.status === 200 && !vendaPageReady.broken && vendaPageReady.text.includes("Confirmar venda"),
    `HTTP ${vendaPageReady.status} broken=${vendaPageReady.broken}`,
    { role: "store", fileLine: "src/app/loja/solicitacoes/[id]/venda/page.tsx:160" },
  );

  // ---------------------------------------------------------------------------
  // 1F. Cancelamento de proposta aprovada antes da venda (cancel_application)
  // ---------------------------------------------------------------------------
  rep.group("1F. Cancelamento de proposta antes da venda (cancel_application)");
  const cancelApp = await sb.rpc(ST, "cancel_application", {
    p_application_id: app1Id,
    p_reason: "Cliente desistiu antes da conclusao no teste QA",
  }, storeHeaders);
  const app1Cancelled = (await sb.restGet(ST, `applications?id=eq.${app1Id}&select=status`, storeHeaders)).data?.[0];
  rep.check(
    "loja cancela proposta aprovada antes da venda (status='cancelled')",
    cancelApp.ok && app1Cancelled?.status === "cancelled",
    `rpc=${cancelApp.status} ${JSON.stringify(cancelApp.data)} status=${app1Cancelled?.status}`,
    { role: "store", fileLine: "src/app/actions/cancellations.ts:34" },
  );

  const completeCancelled = await sb.rpc(ST, "complete_sale", {
    p_application_id: app1Id,
    p_first_due_on: dayInBrazil(20),
  }, storeHeaders);
  rep.check(
    "complete_sale bloqueado após cancelamento da proposta",
    !completeCancelled.ok,
    `HTTP ${completeCancelled.status} ${JSON.stringify(completeCancelled.data)}`,
    { role: "store", fileLine: "src/app/actions/applications.ts:466" },
  );
} catch (err) {
  rep.check("execução sem exceção não tratada", false, err instanceof Error ? err.stack : String(err));
} finally {
  // Limpeza leve apenas das pré-fichas QA (propostas com auditoria ficam identificáveis por QA ou podem ser limpas)
  for (const id of createdPreAppIds) {
    await sb.service("DELETE", `/rest/v1/pre_applications?id=eq.${id}`).catch(() => null);
  }
}

const out = rep.summary();
process.exit(out.failCount > 0 ? 1 : 0);
