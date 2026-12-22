// Suíte 03 — Fluxo de Venda: Entrada, Entrega, Pós-venda (Loja → Operador → Cliente) e Cancelamento
//
// Escopo coberto:
//   3A. Entrada: bloqueio de baixa pela loja (42501), baixa manual documentada pelo operador (com fluxo real de reserva)
//       e reflexo imediato em sales.entry_status='paid', tela da loja, portal /c/[token] e app /cliente/compras/[saleId]
//   3B. Entrega (sale_deliveries): agendamento -> registro de entrega com serial, garantia e checklist -> visível na loja e no app do cliente
//   3C. Pós-venda (store_add_aftersale_event → case_followup_record → /cliente/pos-venda):
//       idempotência por request_key, transição delivery_scheduled -> delivered -> exchange_requested,
//       acompanhamento do operador (in_review -> resolved), isolamento de nota interna (cliente NÃO vê notes, VÊ public_message),
//       e garantia de que pós-venda não altera parcelas/dívida
//   3D. Cancelamento de venda (3 fluxos):
//       - Pedido de cancelamento pela loja + RECUSA pelo operador (venda continua ativa)
//       - Pedido de devolução pela loja + APROVAÇÃO pelo operador (venda + parcelas abertas canceladas, contrato aceito preservado, aviso no portal/app)
//       - Cancelamento direto pelo operador (cancel_sale) preservando entrada já paga e cancelando parcelas em aberto + conferência de auditoria
//
// Uso no sandbox (Fase 2):
//   node --env-file=/opt/credmais-sandbox/private/app.env tests/e2e-sandbox/fluxo-venda/03-entrega-posvenda-cancelamento.mjs

import { randomUUID } from "node:crypto";
import {
  createReporter,
  createSandboxClient,
  customerLoginCodeHash,
  dayInBrazil,
  getConfig,
} from "./_helpers.mjs";

const cfg = getConfig();
const sb = createSandboxClient(cfg);
const rep = createReporter("03-entrega-posvenda-cancelamento");

let originalIdentityRequired = null;
const loginCpfsToClean = [];

/** Fluxo real de baixa manual sem cobrança Asaas (espelha src/lib/bank/manual-writeoff.ts). */
async function manualWriteoffEntry(OP, saleId, paidOn, note) {
  const reserved = await sb.srpc("reserve_manual_writeoff_for_confirmation", {
    p_kind: "entry",
    p_id: saleId,
    p_paid_on: paidOn,
    p_received_cents: null,
  });
  const claim = reserved.data?.reservation_id;
  if (!reserved.ok || typeof claim !== "string") return { ok: false, step: "reserve", res: reserved };
  const release = () => sb.srpc("release_sale_payment_creation", { p_reservation_id: claim }).catch(() => null);
  const authorized = await sb.rpc(OP, "authorize_manual_payment_writeoff", {
    p_reservation_id: claim,
    p_paid_on: paidOn,
    p_received_cents: null,
  });
  if (!authorized.ok) {
    await release();
    return { ok: false, step: "authorize", res: authorized };
  }
  if (authorized.data === "awaiting_second") {
    await release();
    return { ok: true, awaitingSecond: true, res: authorized };
  }
  const inv = await sb.srpc("invalidate_manual_payment_pix", { p_reservation_id: claim });
  if (!inv.ok) {
    await release();
    return { ok: false, step: "invalidate", res: inv };
  }
  const done = await sb.rpc(OP, "mark_entry_paid", {
    p_sale_id: saleId,
    p_paid_on: paidOn,
    p_note: note,
    p_reservation_id: claim,
  });
  if (!done.ok) await release();
  return { ok: done.ok, step: "mark_entry_paid", res: done };
}

/** Cria venda completa (proposta -> aprovação -> complete_sale -> link portal -> aceite via portal). */
async function createAcceptedSale(ST, OP, storeId, { fullName, saleAmountCents, entryCents, installmentCount, description }) {
  const storeHeaders = { "x-active-store": storeId };
  const app = await sb.createAndSubmitApplication(ST, storeId, {
    fullName,
    saleAmountCents,
    entryCents,
    installmentCount,
    firstDueOn: dayInBrazil(30),
    description,
  });
  if (!app.ok) throw new Error(`Falha ao criar proposta para ${fullName}: ${JSON.stringify(app.res?.data)}`);
  await sb.rpc(OP, "start_application_review", { p_application_id: app.applicationId });
  const dec = await sb.rpc(OP, "review_application", {
    p_application_id: app.applicationId,
    p_action: "approved",
    p_reason: "Aprovacao QA suite 03",
    p_approved_sale_amount_cents: saleAmountCents,
    p_approved_entry_cents: entryCents,
    p_approved_installment_count: installmentCount,
    p_approved_addon_rate_bps: 500,
    p_valid_until: dayInBrazil(7),
    p_requested_documents: [],
  });
  if (!dec.ok) throw new Error(`Falha ao aprovar proposta: ${JSON.stringify(dec.data)}`);
  const saleRes = await sb.rpc(ST, "complete_sale", {
    p_application_id: app.applicationId,
    p_first_due_on: dayInBrazil(30),
  }, storeHeaders);
  if (!saleRes.ok || typeof saleRes.data !== "string") {
    throw new Error(`Falha ao concluir venda: ${JSON.stringify(saleRes.data)}`);
  }
  const saleId = saleRes.data;
  const link = (await sb.rpc(ST, "create_portal_link", { p_sale_id: saleId }, storeHeaders)).data;
  const contract = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${saleId}&select=body_sha256,status`)).data?.[0];
  const acceptRes = await fetch(`${cfg.storeBase}/api/contratos/aceite`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: new URL(cfg.storeBase).origin },
    body: JSON.stringify({ token: link, full_name: fullName, sha256: contract.body_sha256, accepted: true }),
  });
  const acceptBody = await acceptRes.json().catch(() => null);
  return { applicationId: app.applicationId, cpf: app.cpf, fullName, saleId, link, acceptRes, acceptBody };
}

/** Abre sessão real de cliente no app via start_customer_login + POST /api/cliente/entrar. */
async function loginCustomer(cpf) {
  loginCpfsToClean.push(cpf);
  const code = "654321";
  await sb.srpc("start_customer_login", {
    p_cpf: cpf,
    p_code_hash: customerLoginCodeHash(cfg.cronSecret, cpf, code),
  });
  const res = await fetch(`${cfg.storeBase}/api/cliente/entrar`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: new URL(cfg.storeBase).origin,
      "cf-connecting-ip": `198.51.100.${70 + Math.floor(Math.random() * 100)}`,
    },
    body: JSON.stringify({ cpf, code }),
  });
  const cookies = sb.extractCookies(res);
  const token = cookies["__Host-cmp_cliente"] || cookies["cmp_cliente"];
  return { token, cookieHeader: `__Host-cmp_cliente=${token}` };
}

try {
  rep.group("Pré-condição: autenticação + criação de 2 vendas ativas aceitas");
  const operator = await sb.signInSeed("operator");
  const store = await sb.signInSeed("store");
  const OP = operator.session;
  const ST = store.session;
  const storeId = store.storeId;
  const storeHeaders = { "x-active-store": storeId };

  // Para focar em entrada/entrega/pós-venda/cancelamento sem depender de revisão manual nesta suíte,
  // garantimos contract_identity_required=false temporariamente (restaurado no finally).
  const settings = (await sb.service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=contract_identity_required")).data?.[0];
  originalIdentityRequired = settings?.contract_identity_required ?? false;
  if (originalIdentityRequired) {
    await sb.service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", { contract_identity_required: false });
  }

  // Venda 1: com entrada R$ 200,00 (20000), valor R$ 1.200,00 (120000), 4x -> entrada, entrega, pós-venda, cancelamento direto
  const sale1 = await createAcceptedSale(ST, OP, storeId, {
    fullName: "Fernanda PosVenda QA",
    saleAmountCents: 120000,
    entryCents: 20000,
    installmentCount: 4,
    description: "TV 50 Polegadas QA",
  });
  rep.check(
    "Venda 1 (com entrada R$ 200,00) concluída e contrato aceito",
    sale1.acceptRes.status === 200 && sale1.acceptBody?.result === "accepted",
    `HTTP ${sale1.acceptRes.status} ${JSON.stringify(sale1.acceptBody)}`,
    { role: "customer" },
  );

  // Venda 2: sem entrada, valor R$ 900,00 (90000), 3x -> fluxo de pedido de cancelamento pela loja (recusa e depois aprovação)
  const sale2 = await createAcceptedSale(ST, OP, storeId, {
    fullName: "Gabriel Cancelamento QA",
    saleAmountCents: 90000,
    entryCents: 0,
    installmentCount: 3,
    description: "Bicicleta Aro 29 QA",
  });
  rep.check(
    "Venda 2 (sem entrada) concluída e contrato aceito",
    sale2.acceptRes.status === 200 && sale2.acceptBody?.result === "accepted",
    `HTTP ${sale2.acceptRes.status} ${JSON.stringify(sale2.acceptBody)}`,
    { role: "customer" },
  );

  const cust1 = await loginCustomer(sale1.cpf);
  const cust2 = await loginCustomer(sale2.cpf);
  rep.check("clientes 1 e 2 autenticados no app", Boolean(cust1.token && cust2.token), "", { role: "customer" });

  // ---------------------------------------------------------------------------
  // 3A. Entrada: permissão + baixa manual + reflexo em loja/portal/app
  // ---------------------------------------------------------------------------
  rep.group("3A. Entrada: permissão da loja (negada), baixa manual pelo operador e atualização");
  const storeEntryTry = await sb.rpc(ST, "mark_entry_paid", {
    p_sale_id: sale1.saleId,
    p_paid_on: dayInBrazil(0),
    p_note: "Tentativa indevida loja QA",
    p_reservation_id: null,
  }, storeHeaders);
  rep.check(
    "loja não pode dar baixa manual na entrada (42501)",
    !storeEntryTry.ok && storeEntryTry.data?.code === "42501",
    `HTTP ${storeEntryTry.status} ${JSON.stringify(storeEntryTry.data)}`,
    { role: "store", fileLine: "src/app/actions/payments.ts:149" },
  );

  const entryWriteoff = await manualWriteoffEntry(
    OP,
    sale1.saleId,
    dayInBrazil(0),
    "Dinheiro | Entrada conferida no teste QA | Recibo QA-001",
  );
  if (entryWriteoff.awaitingSecond) {
    rep.blocked(
      "baixa manual da entrada pediu segunda aprovação (dual_approval_limit ativo para <= R$ 200,00 com 1 operador seed)",
      "Requer um segundo operador financeiro para aprovar",
      { role: "operator", fileLine: "src/app/actions/payments.ts:161" },
    );
  } else {
    const sale1AfterEntry = (await sb.service("GET", `/rest/v1/sales?id=eq.${sale1.saleId}&select=entry_status,entry_paid_at`)).data?.[0];
    rep.check(
      "operador dá baixa manual na entrada (entry_status='paid' e entry_paid_at preenchido)",
      entryWriteoff.ok && sale1AfterEntry?.entry_status === "paid" && Boolean(sale1AfterEntry.entry_paid_at),
      `step=${entryWriteoff.step} res=${JSON.stringify(entryWriteoff.res?.data)} sale=${JSON.stringify(sale1AfterEntry)}`,
      { role: "operator", fileLine: "src/app/actions/payments.ts:165" },
    );

    const portal1AfterEntry = await sb.getPage(cfg.storeBase, `/c/${sale1.link}`);
    rep.check(
      "portal /c/[token] reflete entrada paga",
      portal1AfterEntry.status === 200 && portal1AfterEntry.text.includes("Paga"),
      `HTTP ${portal1AfterEntry.status}`,
      { role: "customer", fileLine: "src/app/c/[token]/page.tsx:198" },
    );
  }

  // ---------------------------------------------------------------------------
  // 3B. Entrega (sale_deliveries)
  // ---------------------------------------------------------------------------
  rep.group("3B. Entrega do produto (sale_deliveries) → loja e app do cliente");
  const scheduledDate = dayInBrazil(2);
  const deliveredDate = dayInBrazil(0);

  const scheduleDelivery = await sb.restUpsert(ST, "sale_deliveries", {
    sale_id: sale1.saleId,
    store_id: storeId,
    scheduled_on: scheduledDate,
    delivered_on: null,
    warranty_months: 12,
    checklist: { conferido: true, funcionando: false, manual: true, nota_fiscal: true },
    notes: "Agendada entrega QA",
    updated_by: store.id,
    updated_at: new Date().toISOString(),
  }, storeHeaders);
  rep.check(
    "loja agenda entrega em sale_deliveries",
    scheduleDelivery.ok && scheduleDelivery.data?.[0]?.scheduled_on === scheduledDate,
    `HTTP ${scheduleDelivery.status} ${JSON.stringify(scheduleDelivery.data)}`,
    { role: "store", fileLine: "src/app/actions/wave2.ts:75" },
  );

  const confirmDelivery = await sb.restUpsert(ST, "sale_deliveries", {
    sale_id: sale1.saleId,
    store_id: storeId,
    product_serial: "SN-QA-50TV-9988",
    scheduled_on: scheduledDate,
    delivered_on: deliveredDate,
    warranty_months: 12,
    checklist: { conferido: true, funcionando: true, manual: true, nota_fiscal: true },
    notes: "Entregue ao titular com nota fiscal QA",
    updated_by: store.id,
    updated_at: new Date().toISOString(),
  }, storeHeaders);
  rep.check(
    "loja confirma entrega em sale_deliveries com serial e garantia de 12 meses",
    confirmDelivery.ok && confirmDelivery.data?.[0]?.delivered_on === deliveredDate && confirmDelivery.data?.[0]?.warranty_months === 12,
    `HTTP ${confirmDelivery.status} ${JSON.stringify(confirmDelivery.data)}`,
    { role: "store", fileLine: "src/app/actions/wave2.ts:75" },
  );

  const custExtras = (await sb.anonRpc("customer_purchase_extras", { p_token: cust1.token, p_sale_id: sale1.saleId })).data;
  rep.check(
    "customer_purchase_extras entrega data de entrega, serial e garantia ao cliente",
    custExtras?.delivered_on === deliveredDate && custExtras?.warranty_months === 12 && custExtras?.product_serial === "SN-QA-50TV-9988",
    JSON.stringify(custExtras),
    { role: "customer", category: "WRONG DATA", fileLine: "src/app/cliente/(app)/compras/[saleId]/page.tsx:57" },
  );

  const storeSalePage = await sb.getPage(cfg.storeBase, `/loja/solicitacoes/${sale1.applicationId}/venda`, { session: ST, activeStoreId: storeId });
  rep.check(
    "tela da venda na loja mostra 'Entrega registrada'",
    storeSalePage.status === 200 && !storeSalePage.broken && storeSalePage.text.includes("Entrega registrada"),
    `HTTP ${storeSalePage.status}`,
    { role: "store", fileLine: "src/lib/workflow/store-sale.ts:128" },
  );

  // ---------------------------------------------------------------------------
  // 3C. Pós-venda (Loja → Operador → Cliente) com verificação de privacidade e parcelas intactas
  // ---------------------------------------------------------------------------
  rep.group("3C. Pós-venda: eventos da loja, acompanhamento do operador, visão do cliente e privacidade");
  const instBeforePv = (await sb.service("GET", `/rest/v1/installments?sale_id=eq.${sale1.saleId}&select=id,amount_cents,status&order=installment_number`)).data ?? [];

  // 1) Evento delivery_scheduled com data passada deve ser recusado (22023)
  const pastSched = await sb.rpc(ST, "store_add_aftersale_event", {
    p_sale_id: sale1.saleId,
    p_request_key: randomUUID(),
    p_kind: "delivery_scheduled",
    p_scheduled_on: dayInBrazil(-2),
    p_notes: "Data passada invalida QA",
  }, storeHeaders);
  rep.check(
    "store_add_aftersale_event recusa agendamento em data passada (22023)",
    !pastSched.ok && pastSched.data?.code === "22023",
    `HTTP ${pastSched.status} ${JSON.stringify(pastSched.data)}`,
    { role: "store", fileLine: "supabase/migrations/202611250275_store_staff_capabilities.sql:1497" },
  );

  // 2) Evento exchange_requested + teste de idempotência pela mesma request_key
  const pvKey = randomUUID();
  const pvCreate1 = await sb.rpc(ST, "store_add_aftersale_event", {
    p_sale_id: sale1.saleId,
    p_request_key: pvKey,
    p_kind: "exchange_requested",
    p_scheduled_on: null,
    p_notes: "Cliente relatou linha na tela da TV - teste QA",
  }, storeHeaders);
  const pvEventId = pvCreate1.data;
  const pvCreate2 = await sb.rpc(ST, "store_add_aftersale_event", {
    p_sale_id: sale1.saleId,
    p_request_key: pvKey,
    p_kind: "exchange_requested",
    p_scheduled_on: null,
    p_notes: "Cliente relatou linha na tela da TV - teste QA",
  }, storeHeaders);
  rep.check(
    "loja registra pós-venda 'exchange_requested' com idempotência por request_key",
    pvCreate1.ok && typeof pvEventId === "string" && pvCreate2.ok && pvCreate2.data === pvEventId,
    `first=${pvEventId} second=${pvCreate2.data}`,
    { role: "store", fileLine: "supabase/migrations/202611250275_store_staff_capabilities.sql:1491" },
  );

  // 3) Tela /loja/pos-venda lista a venda e o evento
  const lojaPvPage = await sb.getPage(cfg.storeBase, `/loja/pos-venda?venda=${sale1.saleId}`, { session: ST, activeStoreId: storeId });
  rep.check(
    "tela /loja/pos-venda abre a venda e exibe o histórico de pós-venda",
    lojaPvPage.status === 200 && !lojaPvPage.broken && lojaPvPage.text.includes("Troca solicitada"),
    `HTTP ${lojaPvPage.status} broken=${lojaPvPage.broken}`,
    { role: "store", fileLine: "src/app/loja/pos-venda/page.tsx:73" },
  );

  // 4) Operador visualiza em case_followup_aftersales e registra acompanhamento in_review com nota interna + mensagem pública
  const secretInternalNote = "NOTA-INTERNA-SIGILOSA-QA-98765";
  const publicUpdateMsg = "Recebemos seu pedido de troca e estamos verificando com a loja.";
  const opPvList = await sb.rpc(OP, "case_followup_aftersales", { p_page: 1, p_status: "requests" });
  const opFound = (opPvList.data?.items ?? []).find((it) => it.id === pvEventId);
  rep.check(
    "operador encontra o protocolo na fila de pós-venda (case_followup_aftersales)",
    opPvList.ok && Boolean(opFound),
    `HTTP ${opPvList.status} found=${Boolean(opFound)}`,
    { role: "operator", fileLine: "src/app/operador/pos-venda/page.tsx:39" },
  );

  const follow1 = await sb.rpc(OP, "case_followup_record", {
    p_event_id: pvEventId,
    p_request_key: randomUUID(),
    p_status: "in_review",
    p_notes: secretInternalNote,
    p_public_message: publicUpdateMsg,
  });
  rep.check(
    "operador registra acompanhamento 'in_review' com nota interna e mensagem pública",
    follow1.ok && follow1.data === "ok",
    `HTTP ${follow1.status} data=${JSON.stringify(follow1.data)}`,
    { role: "operator", fileLine: "src/app/actions/case-followup.ts:25" },
  );

  // 5) Privacidade no app do cliente: cliente VÊ public_message e NÃO VÊ secretInternalNote
  const custPvData = (await sb.anonRpc("case_followup_aftersales", {
    p_token: cust1.token,
    p_page: 1,
    p_sale_id: sale1.saleId,
    p_status: "all",
  })).data;
  const custPvItem = (custPvData?.items ?? []).find((it) => it.id === pvEventId);
  const custPvPage = await sb.getPage(cfg.storeBase, `/cliente/pos-venda?compra=${sale1.saleId}&evento=${pvEventId}`, { cookie: cust1.cookieHeader });
  rep.check(
    "cliente vê status 'in_review' e public_message, mas NUNCA vê a nota interna do operador",
    custPvItem?.status === "in_review"
      && custPvItem?.public_message === publicUpdateMsg
      && !JSON.stringify(custPvData).includes(secretInternalNote)
      && custPvPage.status === 200
      && custPvPage.text.includes(publicUpdateMsg)
      && !custPvPage.text.includes(secretInternalNote),
    `itemStatus=${custPvItem?.status} pageStatus=${custPvPage.status} leaked=${custPvPage.text.includes(secretInternalNote)}`,
    { role: "customer", fileLine: "src/app/cliente/(app)/pos-venda/page.tsx:30" },
  );

  // 6) Operador conclui o acompanhamento (resolved)
  const follow2 = await sb.rpc(OP, "case_followup_record", {
    p_event_id: pvEventId,
    p_request_key: randomUUID(),
    p_status: "resolved",
    p_notes: "Troca efetuada pela loja e confirmada.",
    p_public_message: "Sua troca foi concluída.",
  });
  const opPvPage = await sb.getPage(cfg.adminBase, `/operador/pos-venda?filtro=all&evento=${pvEventId}`, { session: OP });
  rep.check(
    "operador conclui acompanhamento ('resolved') e tela /operador/pos-venda carrega histórico",
    follow2.ok && follow2.data === "ok" && opPvPage.status === 200 && !opPvPage.broken && opPvPage.text.includes("Sua troca foi concluída."),
    `rpc=${follow2.status} data=${follow2.data} page=${opPvPage.status}`,
    { role: "operator", fileLine: "src/app/operador/pos-venda/page.tsx:87" },
  );

  // 7) Parcelas e saldo da venda não mudaram por causa do pós-venda
  const instAfterPv = (await sb.service("GET", `/rest/v1/installments?sale_id=eq.${sale1.saleId}&select=id,amount_cents,status&order=installment_number`)).data ?? [];
  rep.check(
    "pós-venda preserva exatamente as parcelas e valores originais da venda",
    JSON.stringify(instBeforePv) === JSON.stringify(instAfterPv),
    `before=${JSON.stringify(instBeforePv)} after=${JSON.stringify(instAfterPv)}`,
    { role: "store", category: "WRONG DATA", fileLine: "src/app/loja/pos-venda/page.tsx:103" },
  );

  // ---------------------------------------------------------------------------
  // 3D. Cancelamento de venda:
  //   - Fluxo 1: Loja pede cancelamento -> Operador RECUSA -> Venda 2 segue ativa
  //   - Fluxo 2: Loja pede devolução -> Operador APROVA -> Venda 2 + 3 parcelas canceladas, contrato preservado
  //   - Fluxo 3: Operador cancela Venda 1 diretamente (cancel_sale) -> parcelas canceladas, entrada paga mantida
  // ---------------------------------------------------------------------------
  rep.group("3D. Cancelamento: pedido da loja (recusa e aprovação) + cancelamento direto pelo operador");

  // Fluxo 1: Pedido da loja + Recusa pelo operador
  const reqCancel1 = await sb.rpc(ST, "request_sale_cancellation", {
    p_sale_id: sale2.saleId,
    p_kind: "cancelamento",
    p_reason: "Teste QA: loja solicita cancelamento para validar recusa",
  }, storeHeaders);
  const cancelReqs1 = (await sb.restGet(OP, `sale_cancellation_requests?sale_id=eq.${sale2.saleId}&status=eq.pending&select=id,kind,status`)).data ?? [];
  const cancelReq1Id = cancelReqs1[0]?.id;
  rep.check(
    "loja registra pedido de cancelamento da Venda 2 (status='pending')",
    reqCancel1.ok && Boolean(cancelReq1Id),
    `rpc=${reqCancel1.status} ${JSON.stringify(reqCancel1.data)} rows=${cancelReqs1.length}`,
    { role: "store", fileLine: "src/app/actions/store-tools.ts:160" },
  );

  const opCancelPage = await sb.getPage(cfg.adminBase, "/operador/cancelamentos", { session: OP });
  rep.check(
    "tela /operador/cancelamentos abre (HTTP 200) e mostra o pedido pendente",
    opCancelPage.status === 200 && !opCancelPage.broken && opCancelPage.text.includes("Teste QA: loja solicita cancelamento"),
    `HTTP ${opCancelPage.status} broken=${opCancelPage.broken}`,
    { role: "operator", fileLine: "src/app/operador/cancelamentos/page.tsx:33" },
  );
  // Verifica também qualidade dos dados exibidos na coluna 'Cliente' de /operador/cancelamentos
  rep.check(
    "tela /operador/cancelamentos exibe o nome do cliente ('Gabriel Cancelamento QA') na coluna Cliente",
    opCancelPage.status === 200 && opCancelPage.text.includes("Gabriel Cancelamento QA"),
    `coluna <th>Cliente</th> mostra nome da loja em vez do cliente (hasCustomerName=${opCancelPage.text.includes("Gabriel Cancelamento QA")}, hasStoreName=${opCancelPage.text.includes("Loja QA Sandbox")})`,
    { role: "operator", category: "WRONG DATA", fileLine: "src/app/operador/cancelamentos/page.tsx:33" },
  );

  if (cancelReq1Id) {
    const rejectCancel = await sb.rpc(OP, "decide_sale_cancellation", {
      p_id: cancelReq1Id,
      p_approve: false,
      p_note: "Pedido recusado no teste QA",
    });
    const sale2StillActive = (await sb.service("GET", `/rest/v1/sales?id=eq.${sale2.saleId}&select=status`)).data?.[0];
    const req1Status = (await sb.service("GET", `/rest/v1/sale_cancellation_requests?id=eq.${cancelReq1Id}&select=status`)).data?.[0];
    rep.check(
      "operador recusa pedido de cancelamento → pedido='rejected' e Venda 2 continua 'active'",
      rejectCancel.ok && req1Status?.status === "rejected" && sale2StillActive?.status === "active",
      `rpc=${rejectCancel.status} req=${req1Status?.status} sale=${sale2StillActive?.status}`,
      { role: "operator", fileLine: "src/app/actions/store-tools.ts:182" },
    );
  }

  // Fluxo 2: Novo pedido de devolução pela loja + Aprovação pelo operador
  const reqCancel2 = await sb.rpc(ST, "request_sale_cancellation", {
    p_sale_id: sale2.saleId,
    p_kind: "devolucao",
    p_reason: "Teste QA: cliente devolveu o produto dentro do prazo",
  }, storeHeaders);
  const cancelReq2Id = (await sb.restGet(OP, `sale_cancellation_requests?sale_id=eq.${sale2.saleId}&status=eq.pending&select=id`)).data?.[0]?.id;
  rep.check(
    "loja abre novo pedido de devolução após recusa anterior",
    reqCancel2.ok && Boolean(cancelReq2Id),
    `rpc=${reqCancel2.status} id=${cancelReq2Id}`,
    { role: "store", fileLine: "src/app/actions/store-tools.ts:160" },
  );

  if (cancelReq2Id) {
    const blocker2 = await sb.rpc(OP, "sale_cancel_blocker", { p_sale_id: sale2.saleId });
    const reserve2 = await sb.rpc(OP, "reserve_sale_cancellation", { p_sale_id: sale2.saleId, p_request_id: cancelReq2Id });
    const approveCancel2 = await sb.rpc(OP, "decide_sale_cancellation", {
      p_id: cancelReq2Id,
      p_approve: true,
      p_note: "Devolucao aprovada no teste QA",
    });
    const sale2After = (await sb.service("GET", `/rest/v1/sales?id=eq.${sale2.saleId}&select=status`)).data?.[0];
    const app2After = (await sb.service("GET", `/rest/v1/applications?id=eq.${sale2.applicationId}&select=status`)).data?.[0];
    const inst2After = (await sb.service("GET", `/rest/v1/installments?sale_id=eq.${sale2.saleId}&select=status`)).data ?? [];
    const contract2After = (await sb.service("GET", `/rest/v1/sale_contracts?sale_id=eq.${sale2.saleId}&select=status`)).data?.[0];
    rep.check(
      "aprovação da devolução cancela Venda 2, proposta e todas as 3 parcelas, mantendo contrato aceito íntegro",
      blocker2.ok && blocker2.data === null
        && reserve2.ok
        && approveCancel2.ok
        && sale2After?.status === "cancelled"
        && app2After?.status === "cancelled"
        && inst2After.length === 3 && inst2After.every((i) => i.status === "cancelled")
        && contract2After?.status === "accepted",
      `blocker=${JSON.stringify(blocker2.data)} reserve=${reserve2.status} approve=${approveCancel2.status} ${JSON.stringify(approveCancel2.data)} sale=${sale2After?.status} app=${app2After?.status} inst=${inst2After.map((i) => i.status).join(",")} contract=${contract2After?.status}`,
      { role: "operator", fileLine: "src/app/actions/store-tools.ts:173" },
    );

    const portal2Cancelled = await sb.getPage(cfg.storeBase, `/c/${sale2.link}`);
    const app2Cancelled = await sb.getPage(cfg.storeBase, `/cliente/compras/${sale2.saleId}`, { cookie: cust2.cookieHeader });
    rep.check(
      "portal /c/[token] e app /cliente/compras/[saleId] exibem alerta de compra cancelada",
      portal2Cancelled.status === 200 && portal2Cancelled.text.includes("Esta compra foi cancelada")
        && app2Cancelled.status === 200 && app2Cancelled.text.includes("Esta compra foi cancelada"),
      `portal=${portal2Cancelled.status} app=${app2Cancelled.status}`,
      { role: "customer", fileLine: "src/app/c/[token]/page.tsx:138" },
    );
  }

  // Fluxo 3: Regra de negócio — venda JÁ ENTREGUE (Venda 1) bloqueia cancelamento (blocker='delivered')
  const blocker1 = await sb.rpc(OP, "sale_cancel_blocker", { p_sale_id: sale1.saleId });
  const reqCancelDelivered = await sb.rpc(ST, "request_sale_cancellation", {
    p_sale_id: sale1.saleId,
    p_kind: "cancelamento",
    p_reason: "Tentativa apos entrega QA",
  }, storeHeaders);
  const storeDeliveredDetail = await sb.getPage(cfg.storeBase, `/loja/solicitacoes/${sale1.applicationId}`, { session: ST, activeStoreId: storeId });
  rep.check(
    "regra de negócio: venda entregue (Venda 1) bloqueia cancelamento (blocker='delivered'), recusa pedido e avisa na ficha da loja",
    blocker1.ok && blocker1.data === "delivered"
      && !reqCancelDelivered.ok && String(reqCancelDelivered.data?.message ?? "").includes("delivered")
      && storeDeliveredDetail.status === 200 && storeDeliveredDetail.text.includes("Produto entregue: a venda não pode mais ser cancelada"),
    `blocker=${JSON.stringify(blocker1.data)} req=${reqCancelDelivered.status} ${JSON.stringify(reqCancelDelivered.data)} hasNotice=${storeDeliveredDetail.text.includes("Produto entregue: a venda não pode mais ser cancelada")}`,
    { role: "store", fileLine: "supabase/migrations/202611110160_cancelled_sale_charges.sql:30" },
  );

  // Fluxo 4: Cancelamento direto pelo operador (cancel_sale) em venda NÃO entregue com entrada já paga (Venda 3)
  const sale3 = await createAcceptedSale(ST, OP, storeId, {
    fullName: "Helena CancelDireto QA",
    saleAmountCents: 80000,
    entryCents: 15000,
    installmentCount: 4,
    description: "Microondas Cancelamento Direto QA",
  });
  const entry3 = await manualWriteoffEntry(OP, sale3.saleId, dayInBrazil(0), "Dinheiro | Entrada Venda 3 QA | Recibo QA-003");
  const blocker3 = await sb.rpc(OP, "sale_cancel_blocker", { p_sale_id: sale3.saleId });
  const reserve3 = await sb.rpc(OP, "reserve_sale_cancellation", { p_sale_id: sale3.saleId, p_request_id: null });
  const cancelDirect = await sb.rpc(OP, "cancel_sale", {
    p_sale_id: sale3.saleId,
    p_reason: "Cancelamento direto administrativo teste QA",
  });
  const sale3Cancelled = (await sb.service("GET", `/rest/v1/sales?id=eq.${sale3.saleId}&select=status,entry_status`)).data?.[0];
  const inst3Cancelled = (await sb.service("GET", `/rest/v1/installments?sale_id=eq.${sale3.saleId}&select=status`)).data ?? [];
  const auditCancel3 = (await sb.service("GET", `/rest/v1/audit_events?application_id=eq.${sale3.applicationId}&event_type=eq.sale.cancelled&select=details`)).data?.[0];
  const expectedEntryStatus3 = entry3.awaitingSecond ? "cancelled" : "paid";
  rep.check(
    `cancel_sale direto (venda não entregue) cancela Venda 3 e as 4 parcelas, preserva entry_status='${expectedEntryStatus3}' e registra auditoria`,
    blocker3.ok && blocker3.data === null
      && reserve3.ok
      && cancelDirect.ok
      && sale3Cancelled?.status === "cancelled"
      && sale3Cancelled?.entry_status === expectedEntryStatus3
      && inst3Cancelled.length === 4 && inst3Cancelled.every((i) => i.status === "cancelled")
      && Number(auditCancel3?.details?.cancelled_installments) === 4,
    `blocker=${JSON.stringify(blocker3.data)} reserve=${reserve3.status} cancel=${cancelDirect.status} ${JSON.stringify(cancelDirect.data)} sale=${JSON.stringify(sale3Cancelled)} audit=${JSON.stringify(auditCancel3)}`,
    { role: "operator", fileLine: "supabase/migrations/202611220242_sale_cancellation_finance_permission.sql:2" },
  );
} catch (err) {
  rep.check("execução sem exceção não tratada", false, err instanceof Error ? err.stack : String(err));
} finally {
  if (originalIdentityRequired !== null) {
    await sb.service("PATCH", "/rest/v1/platform_settings?singleton=eq.true", {
      contract_identity_required: originalIdentityRequired,
    }).catch(() => null);
  }
  for (const cpf of loginCpfsToClean) {
    await sb.service("DELETE", `/rest/v1/customer_login_codes?cpf=eq.${cpf}`).catch(() => null);
  }
}

const out = rep.summary();
process.exit(out.failCount > 0 ? 1 : 0);
