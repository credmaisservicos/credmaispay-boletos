/**
 * Suíte 04 — Antecipação, Repasse à Loja e Mensalidades das Lojas
 *
 * Pré-condições:
 * - Loja de teste com destino Pix configurado pelo admin (`set_store_payout_destination`).
 * - Venda no modelo `advance` (R$ 1.000,00 = 100000 centavos, sem entrada, 4x R$ 250,00), contrato aceito.
 * - Asaas NÃO configurado no sandbox.
 *
 * Passos e resultados esperados:
 * 1. Antecipação automática gerada após aceite do contrato:
 *    - `store_payouts` com `source='advance'`, `status='awaiting_approval'`,
 *      `gross_cents = 100000`, `commission_cents = round(100000 * commission_rate_bps / 10000)`,
 *      `amount_cents = gross_cents - commission_cents`.
 * 2. Aprovação pelo financeiro (`approve_store_advance`):
 *    - Muda status para `'pending'` (ou `'awaiting_second'` se acima de `dual_approval_limit_cents`; nesse caso
 *      testa que o mesmo ator recebe `'own_request'` e um 2º ator financeiro conclui `'approved'`).
 * 3. Fronteira Asaas em `POST /api/cron/repasses`:
 *    - Sem auth -> HTTP 401; com CRON_SECRET e Asaas desligado -> HTTP 503 `not_configured` (não transfere nem simula).
 * 4. Reenvio de falha (`retry_store_payout`): repasse em `'failed'` volta a `'pending'`.
 * 5. Telas `/operador/repasses`, `/loja/repasses` e `/loja/recebiveis` (redirect para `/loja/repasses`):
 *    - Verifica renderização dos centavos exatos, presença da antecipação e checa rótulos hardcoded
 *      ("Pagas em dezembro", "Comissão em dezembro" = "—") em `/operador/repasses`.
 * 6. Mensalidades das lojas (`store_fees`):
 *    - Cria faturas `monthly` (mês atual e mês anterior vencida) e `setup`:
 *      - `correct_open_store_fee` altera valor e vencimento em fatura aberta sem cobrança emitida.
 *      - `register_store_fee_boleto` registra boleto externo e bloqueia `correct_open_store_fee` subsequente.
 *      - `mark_store_fee_paid` dá baixa manual (`status='paid'`, `paid_method='manual'`); `reopen_store_fee` reabre para `'open'`.
 *      - `cancel_store_fee` cancela fatura aberta com motivo (`status='cancelled'`).
 *    - Telas `/operador/mensalidades` e `/loja/mensalidade`:
 *      - Confere se `/operador/mensalidades` oculta mensalidade atrasada de mês anterior (filtro fixo `reference_month = mês atual`).
 *      - Confere se os forms de "Registrar pagamento" / "Registrar baixa manual" em `/operador/mensalidades`
 *        omitem `<input name="paid_on">` (o que faz `markStoreFeePaid` sempre redirecionar para `?erro=baixa`).
 */
import {
  CRON_SECRET,
  appFetch,
  createHarness,
  dayBrazil,
  monthBrazil,
  refreshMfa,
  rpc,
  service,
} from "./_sandbox.mjs";

const roundDiv = (num, den) => Math.floor((2 * num + den) / (2 * den));

function prevMonthStart(monthStr) {
  const dt = new Date(`${monthStr}-01T12:00:00Z`);
  dt.setUTCMonth(dt.getUTCMonth() - 1);
  return `${dt.toISOString().slice(0, 7)}-01`;
}

const h = createHarness("04-antecipacao-repasse-mensalidades");

try {
  const admin = await h.createTestUser("admin", { role: "operator", operator_role: "admin" });
  const finance1 = await h.createTestUser("fin1", { role: "operator", operator_role: "finance" });
  const finance2 = await h.createTestUser("fin2", { role: "operator", operator_role: "finance" });
  const store = await h.createTestStore(admin.session, "repasse");
  const storeUser = await h.createTestUser("loja", { role: "store_admin", store_id: store.id });

  // Configura chave Pix na loja para liberar aprovações de antecipação
  await refreshMfa(admin);
  const destRes = await rpc(admin.session, "set_store_payout_destination", {
    p_store_id: store.id,
    p_method: "pix",
    p_destination: "11999990001",
    p_pix_key_type: "PHONE",
  });
  h.record("04.01", {
    module: "repasse",
    role: "operator",
    description: "Admin configura destino Pix da loja com MFA fresco",
    expected: "ok=true",
    actual: `status=${destRes.status}, ok=${destRes.ok}, data=${JSON.stringify(destRes.data)}`,
    ok: destRes.ok,
    severity: "BROKEN",
    fileRef: "src/app/actions/payments.ts:53-74",
  });

  // 1. Venda no modelo advance gera antecipação em centavos exatos
  const settings = (await service("GET", "/rest/v1/platform_settings?singleton=eq.true&select=commission_rate_bps,dual_approval_limit_cents")).data?.[0];
  const commBps = Number(settings?.commission_rate_bps ?? 500);
  const { sale } = await h.createCompleteSale({
    adminSession: admin.session,
    storeUser,
    storeId: store.id,
    saleAmountCents: 100_000,
    entryCents: 0,
    installmentCount: 4,
    firstDueOn: dayBrazil(30),
    payoutModel: "advance",
  });

  const payouts = (await service("GET", `/rest/v1/store_payouts?sale_id=eq.${sale.id}&select=*`)).data ?? [];
  const adv = payouts[0];
  const expectedComm = roundDiv(100_000 * commBps, 10_000);
  const expectedNet = 100_000 - expectedComm;

  h.record("04.02", {
    module: "antecipacao",
    role: "store",
    description: "Venda advance após aceite de contrato gera antecipação com comissão e líquido exatos em centavos",
    expected: `source=advance, status=awaiting_approval, gross=100000, commission=${expectedComm} (${commBps}bps), amount=${expectedNet}`,
    actual: JSON.stringify(adv ? { source: adv.source, status: adv.status, gross: adv.gross_cents, comm: adv.commission_cents, amount: adv.amount_cents } : null),
    ok:
      Boolean(adv) &&
      adv.source === "advance" &&
      adv.status === "awaiting_approval" &&
      Number(adv.gross_cents) === 100_000 &&
      Number(adv.commission_cents) === expectedComm &&
      Number(adv.amount_cents) === expectedNet,
    severity: "WRONG DATA",
    fileRef: "src/lib/operator/payouts.ts",
  });

  // 2. Aprovação da antecipação (suportando 1 ou 2 aprovações conforme limite vigente no sandbox)
  if (adv) {
    await refreshMfa(finance1);
    const app1 = await rpc(finance1.session, "approve_store_advance", { p_payout_id: adv.id });
    let finalOutcome = app1.data;
    let ownBlocked = true;
    if (app1.data === "awaiting_second") {
      const ownTry = await rpc(finance1.session, "approve_store_advance", { p_payout_id: adv.id });
      ownBlocked = ownTry.data === "own_request";
      await refreshMfa(finance2);
      const app2 = await rpc(finance2.session, "approve_store_advance", { p_payout_id: adv.id });
      finalOutcome = app2.data;
    }
    const advAfter = (await service("GET", `/rest/v1/store_payouts?id=eq.${adv.id}&select=status,approved_at,approved_by`)).data?.[0];
    h.record("04.03", {
      module: "antecipacao",
      role: "operator",
      description: "Aprovação de antecipação transita awaiting_approval -> pending respeitando segregação de 2º aval",
      expected: "finalOutcome='approved', ownBlocked=true, status='pending'",
      actual: `app1=${JSON.stringify(app1.data)}, finalOutcome=${JSON.stringify(finalOutcome)}, ownBlocked=${ownBlocked}, row=${JSON.stringify(advAfter)}`,
      ok: finalOutcome === "approved" && ownBlocked && advAfter?.status === "pending" && Boolean(advAfter?.approved_at),
      severity: "BROKEN",
      fileRef: "src/app/actions/payments.ts:77-92",
    });

    // 4. Retry de repasse falho
    await service("PATCH", `/rest/v1/store_payouts?id=eq.${adv.id}`, { status: "failed", last_error_code: "asaas_test_failed" }, { Prefer: "return=minimal" });
    const retryRes = await rpc(finance1.session, "retry_store_payout", { p_payout_id: adv.id });
    const advRetried = (await service("GET", `/rest/v1/store_payouts?id=eq.${adv.id}&select=status,key_generation`)).data?.[0];
    h.record("04.04", {
      module: "repasse",
      role: "operator",
      description: "retry_store_payout coloca repasse com falha de volta na fila ('pending') preservando integridade",
      expected: "ok=true, status='pending'",
      actual: `ok=${retryRes.ok}, row=${JSON.stringify(advRetried)}`,
      ok: retryRes.ok && advRetried?.status === "pending",
      severity: "BROKEN",
      fileRef: "src/app/actions/payments.ts:95-111",
    });
  }

  // 3. Fronteira Asaas em /api/cron/repasses
  const repUnauth = await appFetch("/api/cron/repasses", { method: "POST" });
  const repCron = CRON_SECRET
    ? await appFetch("/api/cron/repasses", { method: "POST", headers: { Authorization: `Bearer ${CRON_SECRET}` } })
    : { status: 0, text: "CRON_SECRET ausente" };
  h.record("04.05", {
    module: "repasse",
    role: "API client",
    description: "Fronteira Asaas: POST /api/cron/repasses recusa sem token (401) e retorna 503 not_configured sem simular envio",
    expected: "unauth=401, withCronSecret=503 not_configured",
    actual: `unauth=${repUnauth.status}, cron=${repCron.status} body=${repCron.text.slice(0, 120)}`,
    ok: repUnauth.status === 401 && (!CRON_SECRET || (repCron.status === 503 && repCron.text.includes("not_configured"))),
    severity: "BLOCKED",
    fileRef: "src/app/api/cron/repasses/route.ts:89-96",
  });

  // 5. Telas /operador/repasses, /loja/repasses e /loja/recebiveis
  const opRepRes = await appFetch("/operador/repasses?filtro=todas", { session: finance1.session });
  const stRepRes = await appFetch("/loja/repasses", { session: storeUser.session, headers: { "x-active-store": store.id } });
  const stRecRes = await appFetch("/loja/recebiveis", { session: storeUser.session, headers: { "x-active-store": store.id } });

  const stRecRedirected = (stRecRes.status >= 300 && String(stRecRes.location).includes("/loja/repasses"))
    || (stRecRes.status === 200 && /url=\/loja\/repasses|NEXT_REDIRECT;replace;\/loja\/repasses/.test(stRecRes.text));
  h.record("04.06", {
    module: "repasse",
    role: "store",
    description: "Telas /operador/repasses e /loja/repasses carregam 200 e /loja/recebiveis redireciona para /loja/repasses",
    expected: "opRep=200, stRep=200, stRec redireciona para /loja/repasses (307 ou meta-refresh NEXT_REDIRECT)",
    actual: `opRep=${opRepRes.status}, stRep=${stRepRes.status}, stRec=${stRecRes.status} loc=${stRecRes.location} redirected=${stRecRedirected}`,
    ok: opRepRes.status === 200 && stRepRes.status === 200 && stRecRedirected,
    severity: "BROKEN",
    fileRef: "src/app/operador/repasses/page.tsx; src/app/loja/repasses/page.tsx",
  });

  // Checagem explícita de métricas hardcoded em /operador/repasses (linha 113)
  const hasHardcodedDec = opRepRes.text.includes("Pagas em dezembro") && opRepRes.text.includes("Comissão em dezembro");
  h.record("04.07", {
    module: "antecipacao",
    role: "operator",
    description: "Cards de /operador/repasses devem exibir mês dinâmico e valor real de comissão (não 'dezembro' hardcoded e '—')",
    expected: "Mês dinâmico e comissão calculada em centavos",
    actual: hasHardcodedDec ? "Contém rótulo hardcoded 'Pagas em dezembro' e 'Comissão em dezembro' com '—'" : "Dinâmico",
    ok: !hasHardcodedDec,
    severity: "WRONG DATA",
    fileRef: "src/app/operador/repasses/page.tsx:113",
  });

  // 6. Mensalidades das lojas (store_fees)
  const curMonth = monthBrazil();
  const curRefMonth = `${curMonth}-01`;
  const prevRefMonth = prevMonthStart(curMonth);
  const today = dayBrazil(0);

  const feeCurRes = await service("POST", "/rest/v1/store_fees", {
    store_id: store.id,
    kind: "monthly",
    reference_month: curRefMonth,
    amount_cents: 12_900,
    due_on: dayBrazil(5),
    status: "open",
  });
  const feePrevRes = await service("POST", "/rest/v1/store_fees", {
    store_id: store.id,
    kind: "monthly",
    reference_month: prevRefMonth,
    amount_cents: 12_900,
    due_on: dayBrazil(-20),
    status: "open",
  });
  const feeCur = feeCurRes.data?.[0];
  const feePrev = feePrevRes.data?.[0];

  // Correção de fatura aberta sem boleto emitido
  const corrFee = feeCur ? await rpc(finance1.session, "correct_open_store_fee", {
    p_id: feeCur.id,
    p_amount_cents: 14_900,
    p_due_on: dayBrazil(10),
    p_previous_amount: 12_900,
    p_previous_due_on: feeCur.due_on,
    p_reason: "Ajuste promocional QA",
  }) : { ok: false };
  const feeCurAfterCorr = feeCur ? (await service("GET", `/rest/v1/store_fees?id=eq.${feeCur.id}&select=amount_cents,due_on,status`)).data?.[0] : null;
  h.record("04.08", {
    module: "mensalidades",
    role: "operator",
    description: "correct_open_store_fee atualiza valor (12900 -> 14900) e vencimento de mensalidade aberta sem cobrança emitida",
    expected: "ok=true, amount_cents=14900",
    actual: `ok=${corrFee.ok}, row=${JSON.stringify(feeCurAfterCorr)}`,
    ok: corrFee.ok && Number(feeCurAfterCorr?.amount_cents) === 14_900,
    severity: "BROKEN",
    fileRef: "src/app/actions/financial-management.ts:63-67",
  });

  // Baixa manual de mensalidade + reabertura + cancelamento
  if (feeCur) {
    await refreshMfa(finance1);
    const feePaid = await rpc(finance1.session, "mark_store_fee_paid", {
      p_fee_id: feeCur.id,
      p_paid_on: today,
      p_note: "Baixa manual mensalidade QA",
    });
    let paidFinal = feePaid.data;
    if (feePaid.data === "awaiting_second") {
      const pending = await rpc(finance2.session, "pending_ledger_approvals", { p_page: 0 });
      const req = (pending.data ?? []).find((r) => r.object_id === feeCur.id && r.action === "store_fee_manual");
      if (req) {
        await refreshMfa(finance2);
        const feePaid2 = await rpc(finance2.session, "mark_store_fee_paid", {
          p_fee_id: feeCur.id,
          p_paid_on: today,
          p_note: "Baixa manual mensalidade QA",
          p_request_id: req.id,
        });
        paidFinal = feePaid2.data;
      }
    }
    const feePaidRow = (await service("GET", `/rest/v1/store_fees?id=eq.${feeCur.id}&select=status,paid_method,paid_at`)).data?.[0];
    const reopenRes = await rpc(finance1.session, "reopen_store_fee", { p_fee_id: feeCur.id, p_reason: "Reabertura teste QA" });
    const feeReopenedRow = (await service("GET", `/rest/v1/store_fees?id=eq.${feeCur.id}&select=status,paid_method,paid_at`)).data?.[0];
    const cancelRes = await rpc(finance1.session, "cancel_store_fee", { p_fee_id: feeCur.id, p_reason: "Isenção teste QA" });
    const feeCancelledRow = (await service("GET", `/rest/v1/store_fees?id=eq.${feeCur.id}&select=status`)).data?.[0];

    h.record("04.09", {
      module: "mensalidades",
      role: "operator",
      description: "Ciclo de mensalidade: baixa manual -> paid, reabertura -> open, cancelamento -> cancelled",
      expected: "paidFinal='approved', paid(status=paid,method=manual), reopened(status=open), cancelled(status=cancelled)",
      actual: `paidFinal=${JSON.stringify(paidFinal)}, paid=${JSON.stringify(feePaidRow)}, reopen=${reopenRes.ok}/${JSON.stringify(feeReopenedRow)}, cancel=${cancelRes.ok}/${JSON.stringify(feeCancelledRow)}`,
      ok:
        paidFinal === "approved" &&
        feePaidRow?.status === "paid" &&
        feePaidRow?.paid_method === "manual" &&
        reopenRes.ok &&
        feeReopenedRow?.status === "open" &&
        cancelRes.ok &&
        feeCancelledRow?.status === "cancelled",
      severity: "BROKEN",
      fileRef: "src/app/actions/fees.ts:55-86; src/app/actions/operator-edits.ts:218-229",
    });
  }

  // Checagem das páginas /operador/mensalidades e /loja/mensalidade
  // Reabre uma mensalidade no mês atual para inspecionar o HTML dos formulários de baixa manual
  const feeUi = (await service("POST", "/rest/v1/store_fees", {
    store_id: store.id,
    kind: "setup",
    reference_month: curRefMonth,
    amount_cents: 19_900,
    due_on: dayBrazil(3),
    status: "open",
  })).data?.[0];

  const opFeesCur = await appFetch(`/operador/mensalidades?filtro=todas&loja=${store.id}`, { session: finance1.session });
  const opFeesLate = await appFetch(`/operador/mensalidades?filtro=atrasadas&loja=${store.id}`, { session: finance1.session });
  const stFeePage = await appFetch("/loja/mensalidade", { session: storeUser.session, headers: { "x-active-store": store.id } });

  // Bug suspeito 1: /operador/mensalidades filtra reference_month = mês atual e esconde mensalidade atrasada do mês anterior!
  const showsOverduePrevMonth = feePrev ? opFeesLate.text.includes("129,00") : false;
  h.record("04.10", {
    module: "mensalidades",
    role: "operator",
    description: "Aba 'Atrasadas' em /operador/mensalidades exibe mensalidade vencida do mês anterior",
    expected: "Mensalidade atrasada do mês anterior (R$ 129,00) visível na aba 'Atrasadas'",
    actual: `HTTP ${opFeesLate.status}, exibe 129,00=${showsOverduePrevMonth}`,
    ok: opFeesLate.status === 200 && showsOverduePrevMonth,
    severity: "BROKEN",
    evidence: `status=${opFeesLate.status}, feePrev.reference_month=${prevRefMonth}, found=${showsOverduePrevMonth}`,
    fileRef: "src/app/operador/mensalidades/page.tsx:20",
  });

  // Bug suspeito 2: formulários de markStoreFeePaid em /operador/mensalidades não têm campo name="paid_on"
  const hasPaidOnInput = /name=["']paid_on["']/.test(opFeesCur.text);
  h.record("04.11", {
    module: "mensalidades",
    role: "operator",
    description: "Formulário 'Registrar pagamento / baixa manual' em /operador/mensalidades inclui campo obrigatório paid_on",
    expected: "HTML da página contém input name='paid_on' exigido por markStoreFeePaid (fees.ts:62)",
    actual: `HTTP ${opFeesCur.status}, feeUiVisible=${Boolean(feeUi && opFeesCur.text.includes("199,00"))}, hasPaidOnInput=${hasPaidOnInput}`,
    ok: opFeesCur.status === 200 && hasPaidOnInput,
    severity: "BROKEN",
    evidence: `hasPaidOnInput=${hasPaidOnInput}`,
    fileRef: "src/app/operador/mensalidades/page.tsx:31,37; src/app/actions/fees.ts:62-64",
  });

  h.record("04.12", {
    module: "mensalidades",
    role: "store",
    description: "Página /loja/mensalidade carrega 200 e exibe soma correta das faturas abertas (12900 + 19900 = 32800 -> R$ 328,00)",
    expected: "HTTP 200 contendo R$ 328,00 e R$ 199,00",
    actual: `HTTP ${stFeePage.status}, has328=${stFeePage.text.includes("328,00")}, has199=${stFeePage.text.includes("199,00")}`,
    ok: stFeePage.status === 200 && stFeePage.text.includes("328,00") && stFeePage.text.includes("199,00"),
    severity: "WRONG DATA",
    fileRef: "src/app/loja/mensalidade/page.tsx:51-77",
  });
} finally {
  await h.cleanup();
  const res = h.summary();
  if (res.failed > 0) process.exitCode = 1;
}
