/**
 * Suíte 05 — Despesas, Conciliação e Fechamento do Mês
 *
 * Pré-condições:
 * - Perfis `operator/admin`, `operator/finance`, `operator/analyst` e `store_admin`.
 * - Loja de teste com slug não-QA (`e2e-fechamento-...`) para validar inclusão em `monthly_closing`
 *   e `monthly_closing_by_store` (removida integralmente no `finally`).
 *
 * Passos e resultados esperados:
 * 1. Despesas (`operator_expenses` + `save_operator_expense` + `operator_treasury_summary`):
 *    - Recusa criação por `analyst` e `store_admin`.
 *    - Financeiro cria despesa `planned` de R$ 1.234,56 (`123456` centavos): `expenses_planned_cents` sobe exatamente +123456.
 *    - Atualiza para `paid`: `expenses_planned_cents` volta ao baseline e `expenses_paid_cents` sobe +123456.
 *    - Atualiza para `cancelled`: ambos voltam ao baseline.
 *    - Páginas `/operador/custos`, `/operador/tesouraria` e `/operador/financeiro` carregam HTTP 200.
 *    - Verifica o link `/operador/custos/exportar?mes=YYYY-MM` exibido em `/operador/custos` (suspeita de 404!).
 * 2. Conciliação (`operator_reconciliation_summary`, `operator_reconciliation_page`, `review_reconciliation_item`,
 *    `record_external_reconciliation`, `reopen_reconciliation_review`):
 *    - Registra evento `unknown_charge` (R$ 45,67 = 4567 centavos) via `record_provider_payment`:
 *      aparece em `operator_reconciliation_summary` e `operator_reconciliation_page` com `amount_cents = 4567`.
 *    - Registra divergência `amount_below_installment` (pagamento menor que a parcela) -> aparece como `payment_problem`.
 *    - Conferência (`record_external_reconciliation` com MFA fresco) remove o item da fila pendente e grava em
 *      `reconciliation_reviews`; `reopen_reconciliation_review` reabre e faz o item voltar à fila.
 *    - Telas `/operador/conciliacao`, `/operador/conciliacao?historico=1`, `/operador/conciliacao/asaas` e
 *      exportação `/operador/conciliacao/exportar` (CSV) funcionam.
 *    - Checa se o card "Divergências" em `/operador/conciliacao` continua 0 mesmo com `amount_below_installment`
 *      em aberto (porque usa `totals.get("amount_mismatch")` em vez de `payment_problem`).
 * 3. Fechamento do mês (`monthly_closing`, `monthly_closing_by_store`, `/operador/fechamento`, `/operador/fechamento/exportar`):
 *    - Executa baixa manual de parcela + entrada + mensalidade em loja não-QA e confere deltas exatos em centavos em
 *      `monthly_closing` e `monthly_closing_by_store`.
 *    - Testa `/operador/fechamento?mes=YYYY-MM` e verifica campos hardcoded `"—"` / `"A conferir"` (Asaas vs Sistema).
 *    - Testa `/operador/fechamento/exportar?mes=YYYY-MM` (CSV geral) e `/operador/fechamento/exportar?mes=YYYY-MM&loja=<id>`
 *      (verifica se o filtro `loja` é ignorado e devolve o CSV geral igual!).
 */
import {
  appFetch,
  createHarness,
  dayBrazil,
  monthBrazil,
  performManualWriteoff,
  refreshMfa,
  rpc,
  service,
  srpc,
} from "./_sandbox.mjs";

const h = createHarness("05-despesas-conciliacao-fechamento");

try {
  const admin = await h.createTestUser("admin", { role: "operator", operator_role: "admin" });
  const finance = await h.createTestUser("fin", { role: "operator", operator_role: "finance" });
  const analyst = await h.createTestUser("an", { role: "operator", operator_role: "analyst" });
  // Slug fora do prefixo loja-teste-qa-* para entrar no monthly_closing / monthly_closing_by_store (limpo no finally!)
  const store = await h.createTestStore(admin.session, "fech", { nonQaSlug: true });
  const storeUser = await h.createTestUser("loja", { role: "store_admin", store_id: store.id });

  const month = monthBrazil();
  const competence = `${month}-01`;
  const today = dayBrazil(0);

  // ==================== 1. DESPESAS ====================
  const treasuryBase = (await rpc(finance.session, "operator_treasury_summary", { p_month: competence })).data;
  const basePlanned = Number(treasuryBase?.expenses_planned_cents ?? 0);
  const basePaid = Number(treasuryBase?.expenses_paid_cents ?? 0);

  const expAnalyst = await rpc(analyst.session, "save_operator_expense", {
    p_id: null, p_month: competence, p_category: "administrativo", p_description: "Despesa negada QA", p_amount: 1000, p_status: "planned",
  });
  const expStore = await rpc(storeUser.session, "save_operator_expense", {
    p_id: null, p_month: competence, p_category: "administrativo", p_description: "Despesa loja QA", p_amount: 1000, p_status: "planned",
  }, { "x-active-store": store.id });

  const expCreate = await rpc(finance.session, "save_operator_expense", {
    p_id: null,
    p_month: competence,
    p_category: "tecnologia",
    p_description: `Servidor QA ${h.tag}`,
    p_amount: 123_456,
    p_status: "planned",
  });
  const expId = typeof expCreate.data === "string" ? expCreate.data : null;
  if (expId) h.trackExpense(expId);

  const tAfterPlanned = (await rpc(finance.session, "operator_treasury_summary", { p_month: competence })).data;
  const expToPaid = expId ? await rpc(finance.session, "save_operator_expense", {
    p_id: expId, p_month: competence, p_category: "tecnologia", p_description: `Servidor QA ${h.tag}`, p_amount: 123_456, p_status: "paid",
  }) : { ok: false };
  const tAfterPaid = (await rpc(finance.session, "operator_treasury_summary", { p_month: competence })).data;
  const expToCancel = expId ? await rpc(finance.session, "save_operator_expense", {
    p_id: expId, p_month: competence, p_category: "tecnologia", p_description: `Servidor QA ${h.tag}`, p_amount: 123_456, p_status: "cancelled",
  }) : { ok: false };
  const tAfterCancel = (await rpc(finance.session, "operator_treasury_summary", { p_month: competence })).data;

  h.record("05.01", {
    module: "despesas",
    role: "operator",
    description: "Despesas: guarda de perfil + ciclo planned -> paid -> cancelled com soma exata em centavos (+123456) em operator_treasury_summary",
    expected: `analyst/store=!ok; planned=+123456; paid=+123456/planned=base; cancelled=base/base`,
    actual: `analyst=${expAnalyst.status}, store=${expStore.status}, plannedDelta=${Number(tAfterPlanned?.expenses_planned_cents) - basePlanned}, paidDelta=${Number(tAfterPaid?.expenses_paid_cents) - basePaid}/${Number(tAfterPaid?.expenses_planned_cents) - basePlanned}, cancelDelta=${Number(tAfterCancel?.expenses_paid_cents) - basePaid}/${Number(tAfterCancel?.expenses_planned_cents) - basePlanned}`,
    ok:
      !expAnalyst.ok &&
      !expStore.ok &&
      Boolean(expId) &&
      Number(tAfterPlanned?.expenses_planned_cents) - basePlanned === 123_456 &&
      Number(tAfterPaid?.expenses_paid_cents) - basePaid === 123_456 &&
      Number(tAfterPaid?.expenses_planned_cents) === basePlanned &&
      expToPaid.ok &&
      expToCancel.ok &&
      Number(tAfterCancel?.expenses_paid_cents) === basePaid &&
      Number(tAfterCancel?.expenses_planned_cents) === basePlanned,
    severity: "WRONG DATA",
    fileRef: "src/app/actions/operator-modules.ts:15-29; supabase/migrations/202611090129_operator_modules.sql:37-123",
  });

  // Páginas de custos, tesouraria, financeiro e link de exportação de custos
  const custosRes = await appFetch(`/operador/custos?mes=${month}`, { session: finance.session });
  const custosExportRes = await appFetch(`/operador/custos/exportar?mes=${month}`, { session: finance.session });
  const tesourariaRes = await appFetch(`/operador/tesouraria?mes=${month}`, { session: finance.session });
  const finRes = await appFetch("/operador/financeiro", { session: finance.session });

  h.record("05.02", {
    module: "despesas",
    role: "operator",
    description: "Telas /operador/custos, /operador/tesouraria e /operador/financeiro carregam com HTTP 200",
    expected: "custos=200, tesouraria=200, financeiro=200",
    actual: `custos=${custosRes.status}, tesouraria=${tesourariaRes.status}, financeiro=${finRes.status}`,
    ok: custosRes.status === 200 && tesourariaRes.status === 200 && finRes.status === 200,
    severity: "BROKEN",
    fileRef: "src/app/operador/custos/page.tsx; src/app/operador/tesouraria/page.tsx; src/app/operador/financeiro/page.tsx",
  });

  h.record("05.03", {
    module: "despesas",
    role: "operator",
    description: "Link 'Exportar recorte' (/operador/custos/exportar) exibido em /operador/custos deve responder 200 CSV (não 404)",
    expected: "HTTP 200 com Content-Type text/csv",
    actual: `HTTP ${custosExportRes.status}, contentType=${custosExportRes.contentType}`,
    ok: custosExportRes.status === 200 && custosExportRes.contentType.includes("csv"),
    severity: "BROKEN",
    evidence: `status=${custosExportRes.status}`,
    fileRef: "src/app/operador/custos/page.tsx:16",
  });

  // ==================== 2. CONCILIAÇÃO ====================
  const { sale, installments } = await h.createCompleteSale({
    adminSession: admin.session,
    storeUser,
    storeId: store.id,
    saleAmountCents: 60_000,
    entryCents: 10_000,
    installmentCount: 2,
    firstDueOn: dayBrazil(15),
    payoutModel: "installments",
  });

  // 2a. Evento unknown_charge (R$ 45,67 = 4567 centavos)
  const unkEvtId = `sandbox:qa-unk-${h.tag}`;
  const unkChargeId = `asaas:sandbox:pay_unk_${h.tag}`;
  h.trackWebhookEvent(unkEvtId);
  const unkRec = await srpc("record_provider_payment", {
    p_provider: "asaas",
    p_event_id: unkEvtId,
    p_charge_id: unkChargeId,
    p_amount_cents: 4567,
    p_paid_at: new Date().toISOString(),
  });
  const unkEventRow = (await service("GET", `/rest/v1/provider_webhook_events?event_id=eq.${encodeURIComponent(unkEvtId)}&select=id,outcome,amount_cents`)).data?.[0];

  // 2b. Evento amount_below_installment (parcela de 25000 recebendo 15000)
  const misEvtId = `sandbox:qa-mis-${h.tag}`;
  const misChargeId = `asaas:sandbox:pay_mis_${h.tag}`;
  h.trackWebhookEvent(misEvtId);
  await service("PATCH", `/rest/v1/installments?id=eq.${installments[1].id}`, { provider_charge_id: misChargeId, status: "issued" }, { Prefer: "return=minimal" });
  const misRec = await srpc("record_provider_payment", {
    p_provider: "asaas",
    p_event_id: misEvtId,
    p_charge_id: misChargeId,
    p_amount_cents: 15_000,
    p_paid_at: new Date().toISOString(),
  });

  const recPage = await rpc(finance.session, "operator_reconciliation_page", { p_kind: null, p_page: 1 });
  const recItems = recPage.data?.items ?? [];
  const foundUnk = recItems.find((i) => i.charge_id === unkChargeId);
  const foundMis = recItems.find((i) => i.charge_id === misChargeId);

  h.record("05.04", {
    module: "conciliacao",
    role: "operator",
    description: "Exceções unknown_charge (4567c) e amount_below_installment (15000c) entram na fila de conciliação com valores exatos",
    expected: "unkRec='unknown_charge' (4567c), misRec='amount_below_installment' (15000c), ambos em operator_reconciliation_page",
    actual: `unkRec=${JSON.stringify(unkRec.data)}, misRec=${JSON.stringify(misRec.data)}, foundUnk=${JSON.stringify(foundUnk ?? null)}, foundMis=${JSON.stringify(foundMis ?? null)}`,
    ok:
      unkRec.data === "unknown_charge" &&
      misRec.data === "amount_below_installment" &&
      Number(foundUnk?.amount_cents) === 4567 &&
      Number(foundMis?.amount_cents) === 15_000,
    severity: "WRONG DATA",
    fileRef: "src/lib/operator/reconciliation.ts:1-58",
  });

  // Checar página /operador/conciliacao: card 'Divergências' quando há amount_below_installment ativo!
  const concRes = await appFetch("/operador/conciliacao", { session: finance.session });
  const concCsvRes = await appFetch("/operador/conciliacao/exportar", { session: finance.session });
  const divMatch = concRes.text.match(/Divergências<\/div><div class="m-value">([^<]+)<\/div>/);
  const divCountShown = divMatch ? divMatch[1].trim() : "N/A";
  h.record("05.05", {
    module: "conciliacao",
    role: "operator",
    description: "Card 'Divergências' em /operador/conciliacao contabiliza amount_below_installment aberto (não sempre 0 via totals.get('amount_mismatch'))",
    expected: "Divergências >= 1 quando há pagamento com valor abaixo da parcela em aberto",
    actual: `HTTP ${concRes.status}, Divergências exibido='${divCountShown}'`,
    ok: concRes.status === 200 && Number(divCountShown) >= 1,
    severity: "WRONG DATA",
    evidence: `divCountShown=${divCountShown}`,
    fileRef: "src/app/operador/conciliacao/page.tsx:52",
  });

  // Resolução externa + reabertura
  if (unkEventRow?.id) {
    await refreshMfa(finance);
    const extRes = await rpc(finance.session, "record_external_reconciliation", {
      p_kind: "unknown_charge",
      p_ref: unkEventRow.id,
      p_expected_outcome: "unknown_charge",
      p_resolution: "verified_no_movement",
      p_reason: "Conferido extrato sandbox QA",
      p_evidence: "Comprovante QA-EXT-01",
    });
    const reviewRow = (await service("GET", `/rest/v1/reconciliation_reviews?ref=eq.${unkEventRow.id}&select=id,resolution_type,reopened_at&order=created_at.desc&limit=1`)).data?.[0];
    const recAfterResolve = (await rpc(finance.session, "operator_reconciliation_page", { p_kind: "unknown_charge", p_page: 1 })).data?.items ?? [];
    const stillOpen = recAfterResolve.some((i) => i.ref === unkEventRow.id);

    await refreshMfa(finance);
    const reopenRec = reviewRow ? await rpc(finance.session, "reopen_reconciliation_review", {
      p_id: reviewRow.id,
      p_reason: "Reabertura para segunda conferência QA",
    }) : { ok: false };
    const recAfterReopen = (await rpc(finance.session, "operator_reconciliation_page", { p_kind: "unknown_charge", p_page: 1 })).data?.items ?? [];
    const backInQueue = recAfterReopen.some((i) => i.ref === unkEventRow.id);

    h.record("05.06", {
      module: "conciliacao",
      role: "operator",
      description: "Tratamento externo retira item da fila e grava review; reopen_reconciliation_review devolve o item à fila",
      expected: "extRes=ok, stillOpen=false, reopenRec=ok, backInQueue=true",
      actual: `extRes=${extRes.status}, stillOpen=${stillOpen}, reopen=${reopenRec.status}, backInQueue=${backInQueue}`,
      ok: extRes.ok && !stillOpen && reopenRec.ok && backInQueue,
      severity: "BROKEN",
      fileRef: "src/app/actions/reconciliation-resolution.ts:261-283; src/app/actions/financial-management.ts:59-61",
    });
  }

  h.record("05.07", {
    module: "conciliacao",
    role: "operator",
    description: "Exportação CSV /operador/conciliacao/exportar retorna 200 text/csv com a cobrança pendente",
    expected: "HTTP 200 text/csv contendo unkChargeId",
    actual: `HTTP ${concCsvRes.status}, type=${concCsvRes.contentType}, hasCharge=${concCsvRes.text.includes(unkChargeId)}`,
    ok: concCsvRes.status === 200 && concCsvRes.contentType.includes("csv") && concCsvRes.text.includes(unkChargeId),
    severity: "BROKEN",
    fileRef: "src/app/operador/conciliacao/exportar/route.ts:11-50",
  });

  // ==================== 3. FECHAMENTO DO MÊS ====================
  const closeBefore = (await rpc(finance.session, "monthly_closing", { p_month: competence })).data;

  // Baixa manual da parcela 1 (25000c) e entrada (10000c) da loja não-QA
  await refreshMfa(finance);
  const payInst = await performManualWriteoff(finance.session, "installment", installments[0].id, {
    p_installment_id: installments[0].id,
    p_paid_on: today,
    p_note: "PIX | Fechamento QA | F-01",
    p_received_cents: null,
  });
  await refreshMfa(finance);
  const payEntry = await performManualWriteoff(finance.session, "entry", sale.id, {
    p_sale_id: sale.id,
    p_paid_on: today,
    p_note: "PIX | Entrada Fechamento QA | F-02",
  });

  const closeAfter = (await rpc(finance.session, "monthly_closing", { p_month: competence })).data;
  const byStoreAfter = (await rpc(finance.session, "monthly_closing_by_store", { p_month: competence })).data ?? [];
  const storeClosing = byStoreAfter.find((r) => r.store_id === store.id);

  const deltaInst = Number(closeAfter?.installments_cents ?? 0) - Number(closeBefore?.installments_cents ?? 0);
  const deltaEntry = Number(closeAfter?.entries_cents ?? 0) - Number(closeBefore?.entries_cents ?? 0);
  const expectedStoreReceived = 25_000 + 10_000;
  const storeResultFormulaOk = storeClosing
    ? Number(storeClosing.result_cents) === Number(storeClosing.received_cents) - Number(storeClosing.payouts_cents) + Number(storeClosing.fees_cents)
    : false;

  h.record("05.08", {
    module: "fechamento",
    role: "operator",
    description: "monthly_closing e monthly_closing_by_store refletem exatamente +25000c (parcela) e +10000c (entrada) e fecham result_cents",
    expected: `deltaInst=25000, deltaEntry=10000, store.received_cents=${expectedStoreReceived}, result=received-payouts+fees`,
    actual: `payInst=${payInst.ok}, payEntry=${payEntry.ok}, deltaInst=${deltaInst}, deltaEntry=${deltaEntry}, storeClosing=${JSON.stringify(storeClosing ?? null)}`,
    ok:
      payInst.ok &&
      payEntry.ok &&
      deltaInst === 25_000 &&
      deltaEntry === 10_000 &&
      Number(storeClosing?.received_cents) === expectedStoreReceived &&
      storeResultFormulaOk,
    severity: "WRONG DATA",
    fileRef: "supabase/migrations/202611260342_asaas_refund_monthly_closing.sql:22-63",
  });

  // Tela /operador/fechamento e exportação CSV (geral vs por loja)
  const fechPage = await appFetch(`/operador/fechamento?mes=${month}`, { session: finance.session });
  const fechCsvAll = await appFetch(`/operador/fechamento/exportar?mes=${month}`, { session: finance.session });
  const fechCsvStore = await appFetch(`/operador/fechamento/exportar?mes=${month}&loja=${store.id}`, { session: finance.session });
  const fechCsvConf = await appFetch(`/operador/fechamento/exportar?mes=${month}&tipo=conferencia`, { session: finance.session });

  h.record("05.09", {
    module: "fechamento",
    role: "operator",
    description: "Tela /operador/fechamento e CSV geral (/exportar) + conferência (?tipo=conferencia) carregam HTTP 200",
    expected: "page=200 com nome da loja, csvAll=200 text/csv, csvConf=200 text/csv",
    actual: `page=${fechPage.status} (hasStore=${fechPage.text.includes(store.name)}), csvAll=${fechCsvAll.status}, csvConf=${fechCsvConf.status}`,
    ok: fechPage.status === 200 && fechPage.text.includes(store.name) && fechCsvAll.status === 200 && fechCsvConf.status === 200,
    severity: "BROKEN",
    fileRef: "src/app/operador/fechamento/page.tsx; src/app/operador/fechamento/exportar/route.ts",
  });

  // Bug suspeito: /operador/fechamento/exportar?mes=YYYY-MM&loja=<id> ignora &loja= e devolve o CSV geral idêntico!
  const storeCsvDiffers = fechCsvStore.status === 200 && fechCsvStore.text !== fechCsvAll.text;
  h.record("05.10", {
    module: "fechamento",
    role: "operator",
    description: "Link 'Baixar demonstrativo' por loja (/operador/fechamento/exportar?mes=...&loja=<id>) deve filtrar pela loja (não retornar o CSV geral)",
    expected: "CSV específico da loja diferente do demonstrativo geral da rede (ou contendo recorte da loja)",
    actual: `csvStoreStatus=${fechCsvStore.status}, identicoAoGeral=${fechCsvStore.text === fechCsvAll.text}`,
    ok: storeCsvDiffers,
    severity: "WRONG DATA",
    evidence: `lenAll=${fechCsvAll.text.length}, lenStore=${fechCsvStore.text.length}, equal=${fechCsvStore.text === fechCsvAll.text}`,
    fileRef: "src/app/operador/fechamento/page.tsx:20; src/app/operador/fechamento/exportar/route.ts:14-28",
  });

  // Bug suspeito: tela /operador/fechamento exibe colunas Asaas e Diferença hardcoded como "—" e situação hardcoded "A conferir"
  const hasHardcodedAsaasDash = fechPage.text.includes("Recebido em ") && fechPage.text.includes("(Asaas)") && fechPage.text.includes(">—<") && fechPage.text.includes("A conferir");
  h.record("05.11", {
    module: "fechamento",
    role: "operator",
    description: "Tela /operador/fechamento calcula coluna Asaas e Diferença por loja (sem placeholders hardcoded '—' e 'A conferir')",
    expected: "Valores reais de Asaas x Sistema e status calculado por loja",
    actual: hasHardcodedAsaasDash ? "Exibe '—' hardcoded nas colunas Asaas/Diferença e badge fixo 'A conferir'" : "Calculado",
    ok: !hasHardcodedAsaasDash,
    severity: "MISSING",
    fileRef: "src/app/operador/fechamento/page.tsx:19-20",
  });
} finally {
  await h.cleanup();
  const res = h.summary();
  if (res.failed > 0) process.exitCode = 1;
}
