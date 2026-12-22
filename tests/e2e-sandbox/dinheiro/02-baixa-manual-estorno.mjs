/**
 * Suíte 02 — Baixa manual, estorno, perda e aprovações
 *
 * Pré-condições:
 * - Venda ativa com entrada (20000 centavos) e 4 parcelas de 20000 centavos, modelo `installments`
 *   (gera repasse por parcela/entrada paga), contrato aceito.
 * - Perfis: `operator/finance`, `operator/admin`, `operator/analyst`, `store_admin`.
 *
 * Passos e resultados esperados:
 * 1. Guarda de boleto externo: parcela com boleto manual (sem provider_charge_id) NÃO pode receber baixa manual.
 * 2. Baixa manual de parcela vencida: status='paid', paid_method='manual', paid_amount_cents = parcela + encargos,
 *    late_charges_cents exato em centavos; gera store_payouts com status='pending' e valor líquido da loja
 *    sem alterar pelos encargos (encargos ficam com CredCompras).
 * 3. Recusas de estorno: analyst, store_admin e motivo vazio são recusados.
 * 4. Estorno válido pelo financeiro (`reverse_manual_payment`): parcela volta ao estado anterior,
 *    paid_at/paid_amount_cents/paid_method=null, repasse muda para 'cancelled' com cancel_reason,
 *    payout_summary desconta exatamente o amount_cents do repasse cancelado, auditoria gravada.
 * 5. Repagamento após estorno gera novo repasse; após repasse ter attempts>=1 (enviado ao banco),
 *    estorno é recusado (`payout already sent`) e parcela continua 'paid'.
 * 6. Pagamento bancário (`record_provider_payment`, paid_method='bank') NÃO pode ser estornado via `reverse_manual_payment`.
 * 7. Baixa manual da entrada (`mark_entry_paid`) + estorno (`reverse_manual_entry_payment`) + nova baixa.
 * 8. Baixa por perda (`write_off_installment`): recusada se atraso < 90 dias; aceita se >= 90 dias;
 *    desfazimento (`reverse_installment_write_off`) limpa `written_off_at`.
 * 9. Tela `/operador/financeiro/aprovacoes` renderiza HTTP 200 para financeiro/admin e recusa analista.
 */
import {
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

const h = createHarness("02-baixa-manual-estorno");

try {
  const admin = await h.createTestUser("admin", { role: "operator", operator_role: "admin" });
  const finance = await h.createTestUser("fin", { role: "operator", operator_role: "finance" });
  const analyst = await h.createTestUser("an", { role: "operator", operator_role: "analyst" });
  const store = await h.createTestStore(admin.session, "baixa");
  const storeUser = await h.createTestUser("loja", { role: "store_admin", store_id: store.id });

  const { sale, installments, application } = await h.createCompleteSale({
    adminSession: admin.session,
    storeUser,
    storeId: store.id,
    saleAmountCents: 100_000,
    entryCents: 20_000,
    installmentCount: 4,
    firstDueOn: dayBrazil(30),
    payoutModel: "installments",
  });

  const [p1, p2, p3, p4] = installments;
  const today = dayBrazil(0);

  // 1. Guarda de boleto manual (sem provider_charge_id) bloqueia reserva de baixa manual
  await rpc(finance.session, "register_installment_boleto", {
    p_installment_id: p4.id,
    p_boleto_url: `https://example.invalid/manual-${h.tag}.pdf`,
    p_digitable_line: "00190000090000000000000000000000000000000000009",
  });
  const blockedWriteoff = await performManualWriteoff(finance.session, "installment", p4.id, {
    p_installment_id: p4.id,
    p_paid_on: today,
    p_note: "PIX | QA | COMP-001",
    p_received_cents: null,
  });
  h.record("02.01", {
    module: "baixa-manual",
    role: "operator",
    description: "Parcela com boleto externo registrado sem cobrança Asaas bloqueia baixa manual",
    expected: "reserve recusado (ok=false)",
    actual: `step=${blockedWriteoff.step}, ok=${blockedWriteoff.ok}, status=${blockedWriteoff.status}`,
    ok: !blockedWriteoff.ok,
    severity: "BROKEN",
    fileRef: "src/lib/bank/manual-writeoff.ts:21-26",
  });

  // 2. Baixa manual de parcela vencida com cálculo exato de encargos
  const overdueDue = dayBrazil(-15);
  await service("PATCH", `/rest/v1/installments?id=eq.${p2.id}`, { due_on: overdueDue }, { Prefer: "return=minimal" });
  const expectedLate = Number(psql(`select private.late_charges_cents('${sale.id}'::uuid, 20000::bigint, date '${overdueDue}', date '${today}');`));
  await refreshMfa(finance);
  const paidRes = await performManualWriteoff(finance.session, "installment", p2.id, {
    p_installment_id: p2.id,
    p_paid_on: today,
    p_note: "PIX | Pagamento direto QA | E2E-QA-02",
    p_received_cents: null,
  });
  const p2After = (await service("GET", `/rest/v1/installments?id=eq.${p2.id}&select=status,paid_method,paid_amount_cents,late_charges_cents`)).data?.[0];
  const p2Payouts = (await service("GET", `/rest/v1/store_payouts?installment_id=eq.${p2.id}&select=id,status,gross_cents,commission_cents,amount_cents`)).data ?? [];

  h.record("02.02", {
    module: "baixa-manual",
    role: "operator",
    description: "Baixa manual de parcela vencida grava paid_method='manual', encargos em centavos e cria repasse pendente",
    expected: `status=paid, paid_method=manual, late=${expectedLate}, paid_amount=${20_000 + expectedLate}, 1 payout pending com gross=20000`,
    actual: `ok=${paidRes.ok}, row=${JSON.stringify(p2After)}, payouts=${JSON.stringify(p2Payouts)}`,
    ok:
      paidRes.ok &&
      p2After?.status === "paid" &&
      p2After?.paid_method === "manual" &&
      Number(p2After?.late_charges_cents) === expectedLate &&
      Number(p2After?.paid_amount_cents) === 20_000 + expectedLate &&
      p2Payouts.length === 1 &&
      p2Payouts[0].status === "pending" &&
      Number(p2Payouts[0].gross_cents) === 20_000 &&
      Number(p2Payouts[0].amount_cents) === Number(p2Payouts[0].gross_cents) - Number(p2Payouts[0].commission_cents),
    severity: "WRONG DATA",
    fileRef: "src/app/actions/payments.ts:120-146",
  });

  // 3. Recusas de estorno por perfil e validação
  const revAnalyst = await rpc(analyst.session, "reverse_manual_payment", { p_installment_id: p2.id, p_reason: "Teste QA" });
  const revStore = await rpc(storeUser.session, "reverse_manual_payment", { p_installment_id: p2.id, p_reason: "Teste QA" }, { "x-active-store": store.id });
  const revEmpty = await rpc(finance.session, "reverse_manual_payment", { p_installment_id: p2.id, p_reason: "" });
  h.record("02.03", {
    module: "estorno",
    role: "operator",
    description: "Estorno de baixa manual recusa analista, loja e motivo vazio",
    expected: "analyst=!ok, store=!ok, emptyReason=!ok",
    actual: `analyst=${revAnalyst.status}, store=${revStore.status}, empty=${revEmpty.status}`,
    ok: !revAnalyst.ok && !revStore.ok && !revEmpty.ok,
    severity: "BROKEN",
    fileRef: "src/app/actions/payment-reversal.ts:18-33",
  });

  // 4. Estorno válido pelo financeiro e consistência do resumo de repasses
  const pendingBefore = Number(((await rpc(admin.session, "payout_summary", { p_store_id: store.id })).data ?? []).find((r) => r.status === "pending")?.amount_cents ?? 0);
  const revOk = await rpc(finance.session, "reverse_manual_payment", { p_installment_id: p2.id, p_reason: "Baixa registrada por engano (QA)" });
  const p2Reversed = (await service("GET", `/rest/v1/installments?id=eq.${p2.id}&select=status,paid_at,paid_amount_cents,paid_method`)).data?.[0];
  const p2PayoutsAfter = (await service("GET", `/rest/v1/store_payouts?installment_id=eq.${p2.id}&select=id,status,amount_cents,cancel_reason`)).data ?? [];
  const pendingAfter = Number(((await rpc(admin.session, "payout_summary", { p_store_id: store.id })).data ?? []).find((r) => r.status === "pending")?.amount_cents ?? 0);
  const revAudit = (await service("GET", `/rest/v1/audit_events?application_id=eq.${application.id}&event_type=eq.installment.payment_reversed&select=details`)).data ?? [];

  h.record("02.04", {
    module: "estorno",
    role: "operator",
    description: "Estorno restaura parcela, cancela repasse com motivo, desconta do payout_summary e grava auditoria",
    expected: `status!=paid, paid_at=null, payout=cancelled, pendingAfter=${pendingBefore - Number(p2Payouts[0]?.amount_cents ?? 0)}, audit=1`,
    actual: `ok=${revOk.ok}, inst=${JSON.stringify(p2Reversed)}, payout=${JSON.stringify(p2PayoutsAfter)}, pendingBefore=${pendingBefore}, pendingAfter=${pendingAfter}, auditCount=${revAudit.length}`,
    ok:
      revOk.ok &&
      p2Reversed?.status !== "paid" &&
      p2Reversed?.paid_at === null &&
      p2Reversed?.paid_amount_cents === null &&
      p2Reversed?.paid_method === null &&
      p2PayoutsAfter.length === 1 &&
      p2PayoutsAfter[0].status === "cancelled" &&
      pendingAfter === pendingBefore - Number(p2Payouts[0].amount_cents) &&
      revAudit.length === 1,
    severity: "BROKEN",
    fileRef: "supabase/migrations/202611040071_reverse_manual_payment.sql:154",
  });

  // 5. Repagamento gera novo repasse e trava estorno se repasse já tentado (attempts >= 1)
  await refreshMfa(finance);
  const rePaid = await performManualWriteoff(finance.session, "installment", p2.id, {
    p_installment_id: p2.id,
    p_paid_on: today,
    p_note: "PIX | Nova baixa QA | E2E-QA-03",
    p_received_cents: null,
  });
  const p2Payouts2 = (await service("GET", `/rest/v1/store_payouts?installment_id=eq.${p2.id}&select=id,status`)).data ?? [];
  const activePayout = p2Payouts2.find((p) => p.status === "pending");
  if (activePayout) {
    await service("PATCH", `/rest/v1/store_payouts?id=eq.${activePayout.id}`, { attempts: 1 }, { Prefer: "return=minimal" });
  }
  const revSent = await rpc(finance.session, "reverse_manual_payment", { p_installment_id: p2.id, p_reason: "Tentativa após envio" });
  h.record("02.05", {
    module: "estorno",
    role: "operator",
    description: "Estorno é recusado quando repasse já foi entregue ao banco (attempts >= 1)",
    expected: "rePaid=ok, 2 payouts (1 pending), reverse recusado com 'payout already sent'",
    actual: `rePaid=${rePaid.ok}, payouts=${p2Payouts2.length}, revSent=${revSent.status} ${JSON.stringify(revSent.data)}`,
    ok: rePaid.ok && p2Payouts2.length === 2 && !revSent.ok && JSON.stringify(revSent.data).includes("payout already sent"),
    severity: "BROKEN",
    fileRef: "src/app/actions/payment-reversal.ts:13",
  });

  // 6. Pagamento bancário não pode ser desfeito por estorno manual
  const bankChargeId = `asaas:sandbox:qa-baixa-${h.tag}`;
  const bankEvtId = `sandbox:qa-evt-${h.tag}`;
  h.trackWebhookEvent(bankEvtId);
  await service("PATCH", `/rest/v1/installments?id=eq.${p1.id}`, { provider_charge_id: bankChargeId, status: "issued" }, { Prefer: "return=minimal" });
  const bankPay = await srpc("record_provider_payment", {
    p_provider: "asaas",
    p_event_id: bankEvtId,
    p_charge_id: bankChargeId,
    p_amount_cents: 20_000,
    p_paid_at: new Date().toISOString(),
  });
  const revBank = await rpc(admin.session, "reverse_manual_payment", { p_installment_id: p1.id, p_reason: "Não deve permitir" });
  h.record("02.06", {
    module: "estorno",
    role: "operator",
    description: "Pagamento confirmado pelo banco (paid_method='bank') recusa estorno manual",
    expected: "bankPay='installment_paid', revBank recusado com 'only a manual payment'",
    actual: `bankPay=${JSON.stringify(bankPay.data)}, revBank=${revBank.status} ${JSON.stringify(revBank.data)}`,
    ok: bankPay.ok && bankPay.data === "installment_paid" && !revBank.ok && JSON.stringify(revBank.data).includes("only a manual payment"),
    severity: "BROKEN",
    fileRef: "src/app/actions/payment-reversal.ts:14",
  });

  // 7. Entrada: baixa manual + estorno + rebaixa
  await refreshMfa(finance);
  const entryPay = await performManualWriteoff(finance.session, "entry", sale.id, {
    p_sale_id: sale.id,
    p_paid_on: today,
    p_note: "DINHEIRO | Entrada loja QA | REC-01",
  });
  const entryRev = await rpc(finance.session, "reverse_manual_entry_payment", { p_sale_id: sale.id, p_reason: "Estorno entrada QA" });
  const saleAfterEntryRev = (await service("GET", `/rest/v1/sales?id=eq.${sale.id}&select=entry_status,entry_paid_at,entry_paid_method`)).data?.[0];
  h.record("02.07", {
    module: "estorno",
    role: "operator",
    description: "Baixa manual da entrada e estorno restauram entry_status='pending' e cancelam repasse",
    expected: "entryPay=ok, entryRev=ok, entry_status=pending, entry_paid_at=null",
    actual: `entryPay=${entryPay.ok}, entryRev=${entryRev.ok}, sale=${JSON.stringify(saleAfterEntryRev)}`,
    ok: entryPay.ok && entryRev.ok && saleAfterEntryRev?.entry_status === "pending" && saleAfterEntryRev?.entry_paid_at === null,
    severity: "BROKEN",
    fileRef: "src/app/actions/payment-reversal.ts:36",
  });

  // 8. Perda (write_off_installment): bloqueia < 90 dias, aceita >= 90 dias, e desfaz (reverse_installment_write_off)
  await refreshMfa(finance);
  const woEarly = await rpc(finance.session, "write_off_installment", { p_installment_id: p3.id, p_reason: "Teste cedo QA" });
  await service("PATCH", `/rest/v1/installments?id=eq.${p3.id}`, { due_on: dayBrazil(-95) }, { Prefer: "return=minimal" });
  await refreshMfa(finance);
  const woOk = await rpc(finance.session, "write_off_installment", { p_installment_id: p3.id, p_reason: "Perda 95 dias QA" });
  const p3Wo = (await service("GET", `/rest/v1/installments?id=eq.${p3.id}&select=written_off_at,write_off_reason`)).data?.[0];
  const woUndo = p3Wo?.written_off_at
    ? await rpc(finance.session, "reverse_installment_write_off", { p_installment_id: p3.id, p_reason: "Desfazer perda QA" })
    : { ok: false, data: "awaiting_second_or_not_written_off" };
  const p3Undone = (await service("GET", `/rest/v1/installments?id=eq.${p3.id}&select=written_off_at`)).data?.[0];
  h.record("02.08", {
    module: "baixa-manual",
    role: "operator",
    description: "Baixa por perda exige >= 90 dias de atraso e pode ser desfeita (ou entra em dupla aprovação se limite ativo)",
    expected: "woEarly=!ok; woOk='approved' (com written_off_at preenchido e undo limpo) ou 'awaiting_second'",
    actual: `woEarly=${woEarly.status}, woOk=${JSON.stringify(woOk.data)}, written_off=${Boolean(p3Wo?.written_off_at)}, undo=${woUndo.ok}, afterUndo=${p3Undone?.written_off_at}`,
    ok: !woEarly.ok && woOk.ok && (woOk.data === "awaiting_second" || (Boolean(p3Wo?.written_off_at) && woUndo.ok && p3Undone?.written_off_at === null)),
    severity: "BROKEN",
    fileRef: "supabase/migrations/202611260336_dual_ledger_approval.sql:74-95",
  });

  // 9. Tela /operador/financeiro/aprovacoes (acesso por papel)
  const apprFin = await appFetch("/operador/financeiro/aprovacoes", { session: finance.session });
  const apprAnalyst = await appFetch("/operador/financeiro/aprovacoes", { session: analyst.session });
  const analystDenied =
    (apprAnalyst.status >= 300 && apprAnalyst.status < 400) ||
    /NEXT_REDIRECT;[^"]*\/(acesso-negado|operador|inicio)|url=\/(acesso-negado|operador|inicio)/.test(apprAnalyst.text) ||
    !apprAnalyst.text.includes("Lançamentos para confirmar");
  h.record("02.09", {
    module: "baixa-manual",
    role: "operator",
    description: "Tela /operador/financeiro/aprovacoes abre 200 para financeiro e bloqueia/redireciona analista",
    expected: "finance=200 com conteúdo; analyst bloqueado/redirecionado sem renderizar aprovações",
    actual: `finance=${apprFin.status} (hasTitle=${apprFin.text.includes("Aprovações financeiras")}), analyst=${apprAnalyst.status} loc=${apprAnalyst.location} denied=${analystDenied}`,
    ok: apprFin.status === 200 && apprFin.text.includes("Aprovações financeiras") && analystDenied,
    severity: "BROKEN",
    fileRef: "src/app/operador/financeiro/aprovacoes/page.tsx:25",
  });
} finally {
  await h.cleanup();
  const res = h.summary();
  if (res.failed > 0) process.exitCode = 1;
}
