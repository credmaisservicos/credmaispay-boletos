"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FinancialState } from "@/app/actions/financial-management";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { amountToCents, confirmedTransferEndToEnd, findTransfer, getBankConfig, getPixCharge, remoteChargeId } from "@/lib/bank/asaas";
import { confirmedRefundCents, getPayment } from "@/lib/bank/asaas-api";
import { reconcileUncertainCharge } from "@/lib/bank/asaas-charge-recovery";
import { processAsaasWebhook } from "@/lib/bank/asaas-webhook";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const field = (data: FormData, key: string) => { const value = data.get(key); return typeof value === "string" ? value.trim() : ""; };
const schema = z.object({
  ref: z.string().min(1).max(120),
  kind: z.enum(["unknown_charge", "duplicate_payment", "payment_problem", "payout_event"]),
  outcome: z.string().min(1).max(200),
  reason: z.string().min(3).max(300),
  evidence: z.string().min(3).max(500),
  confirm: z.literal("yes"),
  mode: z.enum(["reprocess", "external"]),
});

const failure = { error: "O item mudou ou a origem ainda não permite baixa. Atualize a página e confira o vínculo, valor e situação da dívida. Nenhuma baixa foi forçada." };

type LinkApproval = { request_id: string; charge_id: string; amount_cents: number; reference: string; label: string; customer_name: string | null; store_name: string; reason: string; evidence: string };
export type ReconciliationLinkState = FinancialState & { approval?: LinkApproval };

async function financeContext() {
  if (await isPreviewMode()) return null;
  const context = await getAccessContext();
  return context?.membership?.active && context.membership.role === "operator" && operatorCan(context.membership.operator_role, "finance") ? context : null;
}

export async function reopenAsaasRefund(_previous: FinancialState, form: FormData): Promise<FinancialState> {
  const context = await financeContext();
  if (!context) return { error: "Seu perfil não permite reabrir parcelas estornadas." };
  const parsed = z.object({
    id: z.uuid(), requestId: z.union([z.uuid(), z.literal("")]), reason: z.string().min(3).max(300), confirm: z.literal("yes"),
  }).safeParse({ id: field(form, "ref"), requestId: field(form, "request_id"), reason: field(form, "reason"), confirm: field(form, "confirm") });
  if (!parsed.success) return { error: "Informe o motivo e confirme a solicitação." };
  const { id, requestId, reason } = parsed.data;
  await requireFreshMfa(context.client, "/operador/conciliacao");
  const { data: rawCase, error: caseError } = await context.client.rpc("asaas_refund_case", { p_id: id }).maybeSingle();
  const refundCase = z.object({ event_id: z.string(), charge_id: z.string(), outcome: z.string(), amount_cents: z.number().int().positive() }).safeParse(rawCase);
  if (caseError || !refundCase.success) return { error: "O estorno precisa de conferência do vínculo da cobrança." };
  const data = refundCase.data;
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { error: "A consulta ao Asaas está indisponível." };

  let refunded: number | null;
  try {
    const payment = await getPayment(config, remoteChargeId(data.charge_id, config.environment));
    refunded = confirmedRefundCents(data.outcome.slice("asaas:".length), payment);
    if (amountToCents(payment.value, "reais") !== data.amount_cents) refunded = null;
  } catch {
    return { error: "Não foi possível conferir a cobrança no Asaas." };
  }
  if (refunded === null) return { error: "O Asaas ainda não confirmou o valor devolvido para este aviso." };
  const { error: recordError } = await admin.rpc("record_asaas_payment_review", {
    p_event_id: data.event_id, p_charge_id: data.charge_id, p_outcome: data.outcome, p_amount_cents: data.amount_cents, p_refunded_cents: refunded,
  });
  if (recordError) return { error: "Não foi possível registrar a confirmação do Asaas." };
  const { data: result, error } = await context.client.rpc("reopen_asaas_refunded_installment", {
    p_id: id, p_refunded_cents: refunded, p_reason: reason, ...(requestId ? { p_request_id: requestId } : {}),
  });
  if (error) return { error: "Não foi possível registrar a reabertura. Confira o item antes de repetir." };
  revalidatePath("/operador/conciliacao");
  if (result === "approved") {
    revalidatePath("/operador/solicitacoes/[id]", "page");
    revalidatePath("/operador/vencidas");
    revalidatePath("/operador/fechamento");
    return { success: "Parcela reaberta. O saldo voltou à carteira." };
  }
  if (result === "awaiting_second") return { success: "Solicitação registrada. Outro operador do financeiro deve confirmar a reabertura." };
  if (result === "own_request") return { error: "Outro operador autorizado deve dar o segundo aval." };
  if (result === "allocation_unconfirmed") return { error: "Confira a divisão entre parcela e encargos do pagamento original antes de tratar este estorno parcial." };
  if (result === "unavailable") return { error: "A situação atual da venda ou da cobrança exige conferência financeira." };
  return { error: "O valor, a cobrança ou o pedido de aprovação mudou. Atualize a conciliação." };
}

const CONFIRMED_WEBHOOK_OUTCOMES = new Set([
  "installment_paid", "entry_paid", "fee_paid", "topup_paid", "payoff_paid", "agreement_installment_paid", "bundle_paid",
  "duplicate", "already_paid", "payout_completed", "payout_failed", "batch_completed", "batch_failed", "already_completed",
  "authorization_active", "authorization_cancelled", "authorization_refused", "authorization_expired", "authorization_created",
  "authorization_reconciled_cancelled", "observed",
]);

export async function retryAsaasWebhook(_previous: FinancialState, form: FormData): Promise<FinancialState> {
  const context = await financeContext();
  if (!context) return { error: "Seu perfil não permite reprocessar avisos do Asaas." };
  const id = z.uuid().safeParse(field(form, "id"));
  if (!id.success || field(form, "confirm") !== "yes") return { error: "Confirme o reprocessamento deste aviso." };
  await requireFreshMfa(context.client, "/operador/conciliacao/asaas");
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { error: "A consulta ao Asaas está indisponível." };
  const { data: event, error } = await context.client.rpc("claim_asaas_webhook_retry", { p_id: id.data, p_environment: config.environment });
  if (error || !event?.retry_id) return { error: "O aviso mudou, ainda está em processamento ou pertence a outro ambiente." };
  let outcome = "provider_confirmation_unavailable";
  try {
    const response = await processAsaasWebhook({ config, admin, eventId: event.event_id,
      type: event.event_type, remoteId: event.remote_id, logged: event, body: {}, reprocessing: true });
    const result = await response.json();
    outcome = typeof result.outcome === "string" && /^[a-z_]{1,80}$/.test(result.outcome) ? result.outcome : outcome;
  } catch { /* The original event stays available for another attempt. */ }
  const resolved = CONFIRMED_WEBHOOK_OUTCOMES.has(outcome);
  const { data: saved, error: saveError } = await admin.rpc("finish_asaas_webhook_retry", {
    p_id: id.data, p_retry: event.retry_id, p_outcome: outcome, p_resolved: resolved,
  });
  if (saveError || !saved) return { error: "Não foi possível registrar o resultado. Consulte a conciliação antes de repetir." };
  revalidatePath("/operador/conciliacao");
  revalidatePath("/operador/conciliacao/asaas");
  return resolved ? { success: "Resultado confirmado pelo Asaas e registrado na auditoria." }
    : { error: "O Asaas ainda não confirmou o resultado. O aviso continua em revisão." };
}

export async function recoverAsaasCharge(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const context = await financeContext();
  if (!context?.membership?.operator_role) return { error: "Seu perfil não permite conferir esta cobrança." };
  const id = z.uuid().safeParse(field(data, "operation_id"));
  const mode = z.enum(["inspect", "link", "confirm_absent"]).safeParse(field(data, "mode"));
  if (!id.success || !mode.success) return { error: "Conferência inválida. Atualize a página." };
  if (mode.data !== "inspect") await requireFreshMfa(context.client, "/operador/conciliacao?tipo=asaas_operation_uncertain");
  const { data: operation, error } = await context.client.rpc("inspect_uncertain_asaas_charge", { p_id: id.data });
  if (error || !operation) return { error: "A ocorrência mudou ou seu acesso foi revogado. Atualize a página." };
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { error: "A consulta ao Asaas está indisponível." };
  const result = await reconcileUncertainCharge(admin, config, operation, mode.data, context.user.id);
  switch (result.status) {
    case "found": return { success: `O Asaas encontrou a cobrança ${result.chargeId}. Use Vincular cobrança para registrar o vínculo.` };
    case "absent": return { success: "A consulta atual não encontrou a cobrança. A ausência precisa de uma segunda consulta independente." };
    case "checked": return { success: "Primeira consulta vazia registrada. Uma nova consulta pode confirmar a ausência após 30 minutos." };
    case "waiting": return { success: "A ausência requer duas consultas vazias a partir de duas horas após a tentativa, com pelo menos 30 minutos entre elas." };
    case "changed": return { error: "A tentativa mudou durante a consulta. Atualize a página." };
    case "unavailable": return { error: "O Asaas não confirmou uma correspondência ou uma lista vazia completa. A cobrança continua em revisão." };
    case "linked":
    case "rejected":
      refreshFinancialPages();
      return { success: result.status === "linked" ? "Vínculo com a cobrança confirmado. A conciliação registrou a evidência."
        : "Ausência confirmada. A tentativa foi encerrada e a ocorrência ficou na auditoria." };
  }
}

export async function recoverStuckPayout(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const context = await financeContext();
  if (!context?.membership?.operator_role) return { error: "Seu perfil não permite conferir esta antecipação." };
  const parsed = z.object({ payout_id: z.uuid(), mode: z.enum(["link", "confirm_absent"]),
    reason: z.string().min(3).max(300), confirm: z.literal("yes"),
  }).safeParse(Object.fromEntries(["payout_id", "mode", "reason", "confirm"].map(key => [key, field(data, key)])));
  if (!parsed.success) return { error: "Informe o motivo da conferência e marque a confirmação." };
  const { payout_id: id, mode, reason } = parsed.data;
  await requireFreshMfa(context.client, "/operador/conciliacao?tipo=payout_stuck");
  const { data: payout, error } = await context.client.rpc("inspect_stuck_asaas_payout", { p_payout_id: id });
  if (error || !payout) return { error: "A antecipação mudou ou ainda está dentro do prazo de retorno. Atualize a página." };
  const config = getBankConfig();
  const admin = createSupabaseAdminClient();
  if (!config || !admin) return { error: "A consulta ao Asaas está indisponível." };
  try {
    const { data: op, error: operationError } = await admin.from("asaas_operations")
      .select("id,creator,created_at,external_reference,remote_id,amount_cents,result")
      .eq("environment", config.environment).eq("kind", "transfer").eq("target_reference", payout.reference)
      .eq("store_id", payout.store_id).eq("amount_cents", payout.amount_cents).in("state", ["created", "uncertain"]).maybeSingle();
    if (operationError || !op) return { error: "O sistema não localizou uma tentativa rastreável no ambiente atual." };
    const transfer = await findTransfer(config, op);
    if (mode === "confirm_absent" && transfer) return { error: "O Asaas localizou a transferência. Use Confirmar transferência encontrada." };
    if (mode === "link" && !transfer) return { error: "A consulta completa não encontrou a transferência. Confira o extrato e use a opção para confirmar a ausência." };
    const outcome = !transfer ? "absent" : transfer.status === "DONE" ? "completed"
      : transfer.status === "FAILED" || transfer.status === "CANCELLED" ? "failed" : "processing";
    const args = {
      p_payout_id: id, p_operation: op.id, p_creator: op.creator, p_started_at: payout.started_at,
      p_environment: config.environment, p_remote_id: transfer?.id ?? null, p_outcome: outcome, p_actor: context.user.id, p_note: reason,
    };
    const pixEndToEnd = transfer?.endToEndIdentifier == null ? null : confirmedTransferEndToEnd(transfer);
    const { data: state, error: finishError } = pixEndToEnd
      ? await admin.rpc("reconcile_stuck_asaas_payout_with_receipt", { ...args, p_pix_end_to_end_id: pixEndToEnd })
      : await admin.rpc("reconcile_stuck_asaas_payout", args);
    if (finishError || state === "changed") return { error: "A tentativa mudou ou ainda tem confirmação pendente. Atualize a página e confira novamente." };
    refreshFinancialPages();
    return { success: state === "absent" ? "Ausência registrada. O financeiro já pode solicitar um novo envio na tela de Antecipações."
      : state === "completed" ? "Transferência vinculada e concluída conforme a confirmação do Asaas."
      : state === "failed" ? "Transferência vinculada. O Asaas confirmou a falha."
      : "Transferência vinculada. O envio continua em acompanhamento no Asaas." };
  } catch {
    return { error: "O Asaas não confirmou todos os dados da transferência. A ocorrência continua em revisão." };
  }
}

/** Resolves the bank's exact external reference into a named debt for human confirmation. */
export async function prepareReconciliationLink(_previous: ReconciliationLinkState, data: FormData): Promise<ReconciliationLinkState> {
  const context = await financeContext();
  if (!context) return { error: "Entre com um perfil financeiro no ambiente conectado para consultar esta cobrança." };
  const parsed = z.object({ ref: z.uuid(), reason: z.string().min(3).max(300), evidence: z.string().min(3).max(500), confirm: z.literal("yes") })
    .safeParse(Object.fromEntries(["ref", "reason", "evidence", "confirm"].map((key) => [key, field(data, key)])));
  if (!parsed.success) return { error: "Informe o motivo, a evidência e confirme a conferência da origem." };
  await requireFreshMfa(context.client, "/operador/conciliacao?tipo=unknown_charge");
  const config = getBankConfig();
  if (!config) return { error: "A consulta bancária não está configurada. Mantenha o item em aberto até comprovar a cobrança no banco." };
  const { data: event, error } = await context.client.rpc("inspect_reconciliation_payment", { p_id: parsed.data.ref });
  if (error || !event) return failure;
  const payment = event as { charge_id: string; amount_cents: number };
  try {
    const charge = await getPixCharge(config, payment.charge_id);
    const cents = amountToCents(charge.amount, "reais");
    if (charge.id !== payment.charge_id || charge.status !== "paid" || !Number.isSafeInteger(cents) || cents !== Number(payment.amount_cents)) return { error: "O banco não comprovou Pix pago e o mesmo valor do evento. O item continua em aberto." };
    const reference = charge.externalReference?.split(":") ?? [];
    const kind = z.enum(["installment", "agreement_installment", "entry", "fee", "topup"]).safeParse(reference[0]);
    const target = z.uuid().safeParse(reference[1]);
    if (reference.length !== 2 || !kind.success || !target.success) return { error: "A cobrança não possui referência exata de uma dívida individual. Quitações e grupos de parcelas exigem o vínculo original. Confira com o banco e registre o tratamento externo comprovado." };
    const { data: approval, error: approvalError } = await context.client.rpc("request_reconciliation_link", {
      p_id: parsed.data.ref, p_kind: kind.data, p_target: target.data, p_reason: parsed.data.reason, p_evidence: parsed.data.evidence,
    });
    if (approvalError || !approval) return failure;
    return { approval: approval as LinkApproval };
  } catch {
    return { error: "Não foi possível consultar a cobrança no banco. O item continua em aberto; tente novamente mais tarde." };
  }
}

/** Rechecks the session, bank evidence and database snapshot after the operator confirms the named debt. */
export async function confirmReconciliationLink(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const context = await financeContext();
  if (!context) return { error: "Seu perfil não permite confirmar esta conciliação." };
  const requestId = z.uuid().safeParse(field(data, "request_id"));
  if (!requestId.success || field(data, "confirm") !== "yes") return { error: "Confirme a dívida e o valor exibidos antes de dar baixa." };
  await requireFreshMfa(context.client, "/operador/conciliacao?tipo=unknown_charge");
  const { data: approval, error } = await context.client.rpc("inspect_reconciliation_link", { p_request: requestId.data });
  if (error || !approval) return { error: "A conferência venceu ou o item mudou. Consulte o banco novamente para preparar outra confirmação." };
  const request = approval as LinkApproval;
  const config = getBankConfig();
  if (!config) return { error: "A consulta bancária está indisponível. O item continua em aberto." };
  try {
    const charge = await getPixCharge(config, request.charge_id);
    const cents = amountToCents(charge.amount, "reais");
    if (charge.id !== request.charge_id || charge.status !== "paid" || !Number.isSafeInteger(cents) || cents !== Number(request.amount_cents) || charge.externalReference !== request.reference) return { error: "A comprovação do banco mudou. O item continua em aberto; consulte novamente antes de concluir." };
    const admin = createSupabaseAdminClient();
    if (!admin) return { error: "O serviço de conciliação está indisponível. O item continua em aberto." };
    const { error: completeError } = await admin.rpc("complete_reconciliation_link", {
      p_request: request.request_id, p_charge_id: charge.id, p_amount_cents: cents, p_reference: charge.externalReference,
    });
    if (completeError) return failure;
  } catch {
    return { error: "Não foi possível confirmar a cobrança no banco. O item continua em aberto; consulte novamente mais tarde." };
  }
  refreshFinancialPages();
  return { success: "Pagamento comprovado vinculado e baixado. O resultado e a evidência ficaram na auditoria." };
}

function refreshFinancialPages() {
  for (const path of ["/operador/conciliacao", "/operador/saude", "/operador/cobrancas", "/operador/repasses", "/operador/mensalidades", "/loja/mensalidade", "/cliente", "/cliente/compras"]) revalidatePath(path);
  revalidatePath("/operador/solicitacoes/[id]", "page");
  revalidatePath("/loja/solicitacoes/[id]", "page");
}

/** Replays the original confirmed payment or records a separate, evidenced external procedure. */
export async function resolveReconciliation(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  if (await isPreviewMode()) return { error: "A prévia não grava alterações. Entre no ambiente conectado para concluir." };
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) return { error: "Seu perfil não permite resolver esta exceção." };
  const parsed = schema.safeParse(Object.fromEntries(["ref", "kind", "outcome", "reason", "evidence", "confirm", "mode"].map((key) => [key, field(data, key)])));
  if (!parsed.success) return { error: "Informe o motivo, a evidência e marque a confirmação." };
  const item = parsed.data;
  await requireFreshMfa(context.client, `/operador/conciliacao?tipo=${item.kind}`);
  if (item.mode === "reprocess") {
    if (item.kind === "payout_event" || !z.uuid().safeParse(item.ref).success) return failure;
    const { error } = await context.client.rpc("reprocess_reconciliation_payment", { p_id: item.ref, p_expected_outcome: item.outcome, p_reason: item.reason, p_evidence: item.evidence });
    if (error) return failure;
  } else {
    const resolution = z.enum(["external_refund", "external_credit", "external_adjustment", "verified_no_movement"]).safeParse(field(data, "resolution"));
    if (!resolution.success) return { error: "Selecione o procedimento comprovado fora do sistema." };
    const { error } = await context.client.rpc("record_external_reconciliation", {
      p_kind: item.kind, p_ref: item.ref, p_expected_outcome: item.outcome, p_resolution: resolution.data, p_reason: item.reason, p_evidence: item.evidence,
    });
    if (error) return failure;
  }
  refreshFinancialPages();
  return { success: item.mode === "external" ? "Tratamento externo registrado com evidência. Este registro não movimentou dinheiro nem deu baixa na dívida." : "Pagamento comprovado vinculado e baixado pela regra da dívida. Resultado registrado na auditoria." };
}
