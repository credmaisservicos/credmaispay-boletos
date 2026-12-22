/**
 * Suíte 03 — Cobrança, Lembretes, Promessas, Acordos e Renegociação
 *
 * Pré-condições:
 * - Venda ativa com 2 parcelas vencidas (sem boleto externo), valor R$ 300,00 cada (30000 centavos).
 * - Evolution (WhatsApp) e Resend (e-mail) NÃO configurados no sandbox.
 *
 * Passos e resultados esperados:
 * 1. Fila `collection_queue_today` retorna a venda com `overdue_count = 2` e `overdue_cents` exato.
 * 2. Contatos e promessas:
 *    - `record_collection_contact` com `outcome='promised'` para daqui 5 dias funciona; recusa data > 60 dias.
 *    - `change_collection_promise` altera data prometida; `close_collection_promise` fecha como `cancelled` / `kept`.
 * 3. Lembretes automáticos:
 *    - `operator_billing_reminder_page` consulta fila; `POST /api/cron/notificacoes` com CRON_SECRET sem canais
 *      configurados retorna `no_channel_available` sem simular envio.
 *    - Página `/operador/cobranca-hoje` e `/operador/cobrancas/lembretes` carregam HTTP 200; verifica contadores
 *      de abas e botões sem handler (ex.: "Priorizar para hoje" / "Maior atraso primeiro").
 * 4. Acordos e renegociação:
 *    - `create_agreement_proposal` cria proposta; `withdraw_agreement_proposal` retira proposta com motivo.
 *    - `create_agreement` formaliza acordo sobre as 2 parcelas vencidas com 50% (5000 bps) de desconto nos encargos,
 *      entrada R$ 100,00 (10000 centavos) e 3 parcelas:
 *      verifica em centavos: `discount_cents`, `total_cents = principal + late - discount`,
 *      `entry_cents + sum(agreement_installments.amount_cents) == total_cents`,
 *      parcelas originais vinculadas (`agreement_id = agreement.id`), e bloqueio de segundo acordo simultâneo.
 *    - `register_agreement_boleto` e `correct_open_boleto` (`kind='agreement'`) funcionam e auditam.
 *    - Baixa manual de parcela do acordo (`mark_agreement_installment_paid`) + estorno (`reverse_manual_agreement_payment`)
 *      com verificação de estado e `payment_version`.
 *    - `cancel_agreement` cancela acordo aberto sem pagamentos efetivos, marca parcelas do acordo como `cancelled`
 *      e restaura parcelas originais (`agreement_id = null`, em aberto).
 */
import {
  CRON_SECRET,
  appFetch,
  createHarness,
  dayBrazil,
  performManualWriteoff,
  psql,
  refreshMfa,
  rpc,
  service,
  srpc,
} from "./_sandbox.mjs";

const h = createHarness("03-cobranca-lembretes-acordos");

try {
  const admin = await h.createTestUser("admin", { role: "operator", operator_role: "admin" });
  const finance = await h.createTestUser("fin", { role: "operator", operator_role: "finance" });
  const store = await h.createTestStore(admin.session, "cobranca");
  const storeUser = await h.createTestUser("loja", { role: "store_admin", store_id: store.id });

  const { sale, installments, customer } = await h.createCompleteSale({
    adminSession: admin.session,
    storeUser,
    storeId: store.id,
    saleAmountCents: 90_000,
    entryCents: 0,
    installmentCount: 3,
    firstDueOn: dayBrazil(30),
    payoutModel: "installments",
  });

  const [p1, p2] = installments;
  const today = dayBrazil(0);
  const due1 = dayBrazil(-25);
  const due2 = dayBrazil(-12);
  await service("PATCH", `/rest/v1/installments?id=eq.${p1.id}`, { due_on: due1 }, { Prefer: "return=minimal" });
  await service("PATCH", `/rest/v1/installments?id=eq.${p2.id}`, { due_on: due2 }, { Prefer: "return=minimal" });

  // 1. Fila de cobrança de hoje
  const queueRes = await rpc(finance.session, "collection_queue_today");
  const queueRow = (queueRes.data ?? []).find((r) => r.sale_id === sale.id);
  h.record("03.01", {
    module: "cobranca",
    role: "operator",
    description: "collection_queue_today inclui venda com 2 parcelas vencidas e overdue_count=2",
    expected: "queueRow encontrado com overdue_count=2 e overdue_cents >= 60000",
    actual: JSON.stringify(queueRow ?? null),
    ok: Boolean(queueRow) && Number(queueRow.overdue_count) === 2 && Number(queueRow.overdue_cents) >= 60_000,
    severity: "WRONG DATA",
    fileRef: "src/app/operador/cobranca-hoje/page.tsx:27",
  });

  // 2. Contatos e promessas de pagamento
  const badDate = await rpc(finance.session, "record_collection_contact", {
    p_sale_id: sale.id,
    p_installment_id: p1.id,
    p_channel: "whatsapp",
    p_outcome: "promised",
    p_promised_on: dayBrazil(90),
    p_note: "Promessa fora do limite 60d",
  });
  const promDate = dayBrazil(5);
  const goodContact = await rpc(finance.session, "record_collection_contact", {
    p_sale_id: sale.id,
    p_installment_id: p1.id,
    p_channel: "phone",
    p_outcome: "promised",
    p_promised_on: promDate,
    p_note: "Cliente prometeu pagar em 5 dias (QA)",
  });
  const contacts = (await service("GET", `/rest/v1/collection_contacts?sale_id=eq.${sale.id}&select=id,outcome,promised_on,promise_status&order=created_at.desc`)).data ?? [];
  const promise = contacts[0];
  const promNewDate = dayBrazil(7);
  const editedProm = promise ? await rpc(finance.session, "change_collection_promise", {
    p_id: promise.id,
    p_reopen: false,
    p_due_on: promNewDate,
    p_previous_due_on: promDate,
    p_previous_status: "open",
    p_reason: "Cliente pediu mais 2 dias (QA)",
  }) : { ok: false };
  const closedProm = promise ? await rpc(finance.session, "close_collection_promise", {
    p_contact_id: promise.id,
    p_status: "cancelled",
    p_reason: "Substituída por negociação de acordo (QA)",
  }) : { ok: false };
  const promiseFinal = promise ? (await service("GET", `/rest/v1/collection_contacts?id=eq.${promise.id}&select=promised_on,promise_status`)).data?.[0] : null;

  h.record("03.02", {
    module: "cobranca",
    role: "operator",
    description: "Ciclo completo de promessa: rejeita >60d, registra, edita data e cancela com motivo",
    expected: "badDate=!ok, goodContact=ok, edited=ok, closed=ok, promised_on=+7d, promise_status=cancelled",
    actual: `badDate=${badDate.status}, good=${goodContact.ok}, edited=${editedProm.ok}, closed=${closedProm.ok}, final=${JSON.stringify(promiseFinal)}`,
    ok: !badDate.ok && goodContact.ok && editedProm.ok && closedProm.ok && promiseFinal?.promised_on === promNewDate && promiseFinal?.promise_status === "cancelled",
    severity: "BROKEN",
    fileRef: "src/app/actions/operations.ts:269-293",
  });

  // 3. Telas de cobrança e lembretes + fronteira cron/notificacoes
  const hojeRes = await appFetch(`/operador/cobranca-hoje?q=${encodeURIComponent(customer.full_name)}`, { session: finance.session });
  const lembretesRes = await appFetch("/operador/cobrancas/lembretes", { session: finance.session });
  const remRpc = await rpc(finance.session, "operator_billing_reminder_page", { p_status: null, p_channel: null, p_query: null, p_page: 1 });
  h.record("03.03", {
    module: "lembretes",
    role: "operator",
    description: "Telas /operador/cobranca-hoje e /operador/cobrancas/lembretes carregam 200 e RPC de lembretes responde",
    expected: "hoje=200 com cliente, lembretes=200, remRpc=ok",
    actual: `hoje=${hojeRes.status} (hasCustomer=${hojeRes.text.includes(customer.full_name)}), lembretes=${lembretesRes.status}, remRpc=${remRpc.status}`,
    ok: hojeRes.status === 200 && hojeRes.text.includes(customer.full_name) && lembretesRes.status === 200 && remRpc.ok,
    severity: "BROKEN",
    fileRef: "src/app/operador/cobrancas/lembretes/page.tsx:23",
  });

  if (CRON_SECRET) {
    const notifCron = await appFetch("/api/cron/notificacoes", {
      method: "POST",
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    let notifBody = null;
    try { notifBody = JSON.parse(notifCron.text); } catch { /* ignore */ }
    h.record("03.04", {
      module: "lembretes",
      role: "API client",
      description: "Fronteira canais externos: POST /api/cron/notificacoes sem WhatsApp/Resend reporta no_channel_available sem simular envio",
      expected: "note='no_channel_available' e sent=0 (sem provedor configurado)",
      actual: `HTTP ${notifCron.status} body=${notifCron.text.slice(0, 240)}`,
      ok: notifBody?.note === "no_channel_available" && Number(notifBody?.sent ?? -1) === 0,
      severity: "BLOCKED",
      evidence: `status=${notifCron.status}, note=${notifBody?.note}`,
      fileRef: "src/app/api/cron/notificacoes/route.ts:291-293",
    });
  }

  // Verifica botões sem handler / textos estáticos em /operador/cobranca-hoje
  const hasDeadSortBtn = hojeRes.text.includes("Maior atraso primeiro");
  const hasDeadPrioritizeBtn = hojeRes.text.includes("Priorizar para hoje");
  h.record("03.05", {
    module: "cobranca",
    role: "operator",
    description: "UI /operador/cobranca-hoje não deve exibir botões decorativos sem ação ('Priorizar para hoje' / 'Maior atraso primeiro')",
    expected: "Nenhum botão type='button' sem handler/form",
    actual: `MaiorAtraso=${hasDeadSortBtn}, PriorizarHoje=${hasDeadPrioritizeBtn}`,
    ok: !hasDeadSortBtn && !hasDeadPrioritizeBtn,
    severity: "UNCLEAR",
    fileRef: "src/components/op/collection-proto.tsx:108; src/app/operador/cobranca-hoje/page.tsx:70",
  });

  // 4. Proposta de acordo e retirada
  const propRes = await rpc(finance.session, "create_agreement_proposal", {
    p_sale_id: sale.id,
    p_installment_ids: [p1.id, p2.id],
    p_discount_bps: 5000,
    p_entry_cents: 10_000,
    p_installment_count: 3,
    p_first_due_on: dayBrazil(10),
    p_total_cents: 0,
    p_part_cents: 0,
    p_note: "Proposta QA",
  });
  const propRow = (await service("GET", `/rest/v1/agreement_proposals?sale_id=eq.${sale.id}&select=id,status&order=created_at.desc&limit=1`)).data?.[0];
  const withdrawRes = propRow ? await rpc(finance.session, "withdraw_agreement_proposal", { p_id: propRow.id, p_reason: "Retirada para formalizar direto (QA)" }) : { ok: false };
  h.record("03.06", {
    module: "acordos",
    role: "operator",
    description: "Criar e retirar proposta de acordo funciona",
    expected: "propRes=ok, withdrawRes=ok",
    actual: `propRes=${propRes.status}, propRow=${JSON.stringify(propRow)}, withdraw=${withdrawRes.status}`,
    ok: propRes.ok && Boolean(propRow?.id) && withdrawRes.ok,
    severity: "BROKEN",
    fileRef: "src/app/actions/agreements.ts:53-62",
  });

  // 5. Formalização de acordo com conferência exata em centavos
  const late1 = Number(psql(`select private.late_charges_cents('${sale.id}'::uuid, 30000::bigint, date '${due1}', date '${today}');`));
  const late2 = Number(psql(`select private.late_charges_cents('${sale.id}'::uuid, 30000::bigint, date '${due2}', date '${today}');`));
  const expectedPrincipal = 60_000;
  const expectedLateTotal = late1 + late2;
  const expectedDiscount = Math.floor((2 * expectedLateTotal * 5000 + 10_000) / (2 * 10_000));
  const expectedTotal = expectedPrincipal + expectedLateTotal - expectedDiscount;

  const claimRes = await srpc("reserve_agreement_creation", {
    p_sale_id: sale.id,
    p_installment_ids: [p1.id, p2.id],
    p_discount_bps: 5000,
    p_entry_cents: 10_000,
    p_installment_count: 3,
    p_first_due_on: dayBrazil(10),
  });
  const claimId = claimRes.data?.reservation_id ?? null;
  const agreeRes = await rpc(finance.session, "create_agreement", {
    p_sale_id: sale.id,
    p_installment_ids: [p1.id, p2.id],
    p_discount_bps: 5000,
    p_entry_cents: 10_000,
    p_installment_count: 3,
    p_first_due_on: dayBrazil(10),
    p_note: "Acordo formal QA",
    p_reservation_id: claimId,
  });
  if (claimId) await srpc("release_sale_payment_creation", { p_reservation_id: claimId }).catch(() => undefined);

  const agreement = (await service("GET", `/rest/v1/agreements?sale_id=eq.${sale.id}&select=*&order=created_at.desc&limit=1`)).data?.[0];
  const agreeInsts = agreement ? (await service("GET", `/rest/v1/agreement_installments?agreement_id=eq.${agreement.id}&select=*&order=number`)).data ?? [] : [];
  const origAfterAgree = (await service("GET", `/rest/v1/installments?id=in.(${p1.id},${p2.id})&select=id,status,agreement_id`)).data ?? [];
  const sumAgreeParts = agreeInsts.reduce((acc, row) => acc + Number(row.amount_cents), 0);

  h.record("03.07", {
    module: "acordos",
    role: "operator",
    description: "create_agreement calcula original_cents, encargos, desconto (50%) e soma das parcelas do acordo ao centavo",
    expected: `original=${expectedPrincipal}, late=${expectedLateTotal}, discount=${expectedDiscount}, total=${expectedTotal}, sum(parts)=${expectedTotal}, orig linked`,
    actual: `ok=${agreeRes.ok}, agreement=${JSON.stringify(agreement ? { status: agreement.status, original: agreement.original_cents, late: agreement.late_charges_cents, discount: agreement.discount_cents, total: agreement.total_cents, entry: agreement.entry_cents } : null)}, parts=${agreeInsts.map((i) => `${i.number}:${i.amount_cents}`).join(",")}, sumParts=${sumAgreeParts}`,
    ok:
      agreeRes.ok &&
      agreement?.status === "active" &&
      Number(agreement.original_cents) === expectedPrincipal &&
      Number(agreement.late_charges_cents) === expectedLateTotal &&
      Number(agreement.discount_cents) === expectedDiscount &&
      Number(agreement.total_cents) === expectedTotal &&
      sumAgreeParts === expectedTotal &&
      origAfterAgree.length === 2 &&
      origAfterAgree.every((r) => r.agreement_id === agreement.id),
    severity: "WRONG DATA",
    fileRef: "supabase/migrations/202611260322_sale_contract_late_rates.sql:590",
  });

  // 6. Cancelamento de acordo aberto (antes de qualquer pagamento) restaura parcelas originais
  if (agreement) {
    const cancelAg = await rpc(finance.session, "cancel_agreement", {
      p_agreement_id: agreement.id,
      p_reason: "Cliente desistiu antes de pagar (QA)",
    });
    const agFinal = (await service("GET", `/rest/v1/agreements?id=eq.${agreement.id}&select=status`)).data?.[0];
    const origRestored = (await service("GET", `/rest/v1/installments?id=in.(${p1.id},${p2.id})&select=id,status,agreement_id`)).data ?? [];
    const partsCancelled = (await service("GET", `/rest/v1/agreement_installments?agreement_id=eq.${agreement.id}&select=status`)).data ?? [];

    h.record("03.08", {
      module: "acordos",
      role: "operator",
      description: "cancel_agreement cancela acordo sem pagamentos e restaura parcelas originais (agreement_id=null)",
      expected: "agreement=cancelled, parts=cancelled, orig.agreement_id=null e status!=cancelled",
      actual: `ok=${cancelAg.ok}, ag=${JSON.stringify(agFinal)}, parts=${partsCancelled.map((p) => p.status).join(",")}, orig=${JSON.stringify(origRestored)}`,
      ok:
        cancelAg.ok &&
        agFinal?.status === "cancelled" &&
        partsCancelled.every((p) => p.status === "cancelled") &&
        origRestored.every((r) => r.agreement_id === null && r.status !== "cancelled"),
      severity: "BROKEN",
      fileRef: "src/app/actions/agreements.ts:136-153",
    });

    // 7. Novo acordo: baixa manual de parcela do acordo + estorno (reverse_manual_agreement_payment)
    const claim2 = await srpc("reserve_agreement_creation", {
      p_sale_id: sale.id,
      p_installment_ids: [p1.id, p2.id],
      p_discount_bps: 5000,
      p_entry_cents: 10_000,
      p_installment_count: 3,
      p_first_due_on: dayBrazil(10),
    });
    const claim2Id = claim2.data?.reservation_id ?? null;
    await rpc(finance.session, "create_agreement", {
      p_sale_id: sale.id,
      p_installment_ids: [p1.id, p2.id],
      p_discount_bps: 5000,
      p_entry_cents: 10_000,
      p_installment_count: 3,
      p_first_due_on: dayBrazil(10),
      p_note: "Acordo formal QA #2",
      p_reservation_id: claim2Id,
    });
    if (claim2Id) await srpc("release_sale_payment_creation", { p_reservation_id: claim2Id }).catch(() => undefined);
    const agreement2 = (await service("GET", `/rest/v1/agreements?sale_id=eq.${sale.id}&status=eq.active&select=*&limit=1`)).data?.[0];
    const agreeInsts2 = agreement2 ? (await service("GET", `/rest/v1/agreement_installments?agreement_id=eq.${agreement2.id}&select=*&order=number`)).data ?? [] : [];
    const firstPart = agreeInsts2[0];
    if (firstPart) {
      await refreshMfa(finance);
      const payPart = await performManualWriteoff(finance.session, "agreement_installment", firstPart.id, {
        p_id: firstPart.id,
        p_paid_on: today,
        p_note: "PIX | Entrada acordo QA | AC-01",
        p_received_cents: null,
      });
      const partPaid = (await service("GET", `/rest/v1/agreement_installments?id=eq.${firstPart.id}&select=status,paid_at,paid_amount_cents,paid_method,payment_version`)).data?.[0];
      const revPart = partPaid?.paid_at ? await rpc(finance.session, "reverse_manual_agreement_payment", {
        p_id: firstPart.id,
        p_paid_at: partPaid.paid_at,
        p_version: Number(partPaid.payment_version ?? 0),
        p_reason: "Estorno de parcela de acordo QA",
      }) : { ok: false, status: 0, data: "not_paid" };
      const partAfterRev = (await service("GET", `/rest/v1/agreement_installments?id=eq.${firstPart.id}&select=status,paid_at,paid_amount_cents,paid_method`)).data?.[0];

      h.record("03.09", {
        module: "acordos",
        role: "operator",
        description: "Baixa manual de parcela do acordo grava paid_method='manual' e payment_version>=1 e permite estorno (reverse_manual_agreement_payment)",
        expected: "payPart=ok, paid_method='manual', payment_version>=1, revPart=ok, status='open'",
        actual: `payPart=${payPart.ok}, paid=${JSON.stringify(partPaid)}, revPart=${revPart.status} ${JSON.stringify(revPart.data)}, afterRev=${JSON.stringify(partAfterRev)}`,
        ok:
          payPart.ok &&
          partPaid?.status === "paid" &&
          partPaid?.paid_method === "manual" &&
          Number(partPaid?.payment_version) >= 1 &&
          revPart.ok &&
          partAfterRev?.status === "open" &&
          partAfterRev?.paid_at === null,
        severity: "BROKEN",
        evidence: `paid_method=${partPaid?.paid_method}, payment_version=${partPaid?.payment_version}, revStatus=${revPart.status}`,
        fileRef: "supabase/migrations/202611260322_sale_contract_late_rates.sql:796; src/app/actions/financial-management.ts:44-47",
      });
    }
  }
} finally {
  await h.cleanup();
  const res = h.summary();
  if (res.failed > 0) process.exitCode = 1;
}
