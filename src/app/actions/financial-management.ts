"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { operatorCan } from "@/lib/operator/permissions";
import { isPreviewMode } from "@/lib/preview/client";
import { parseMoneyCents } from "@/lib/ui/money";

export type FinancialState = { error?: string; success?: string };
const field = (data: FormData, key: string) => { const value = data.get(key); return typeof value === "string" ? value.trim() : ""; };
const uuid = z.uuid();
const reasonSchema = z.string().min(3).max(300);

async function run(data: FormData, permission: "finance" | "admin", rpc: string, args: Record<string, unknown>, valid = true, confirmOn?: string): Promise<FinancialState> {
  if (await isPreviewMode()) return { error: "A prévia não grava alterações. Entre no ambiente conectado para concluir." };
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, permission)) return { error: "Seu perfil não permite esta alteração." };
  if (!valid || !reasonSchema.safeParse(field(data, "reason")).success || field(data, "confirm") !== "yes") return { error: "Confira os dados, informe o motivo e marque a confirmação." };
  if (confirmOn) await requireFreshMfa(context.client, confirmOn);
  const { error } = await context.client.rpc(rpc, { ...args, p_reason: field(data, "reason") });
  if (error) return { error: error.message.includes("bank payment evidence") ? "Há Pix emitido ou evidência de pagamento bancário para esta parcela. Confira a liquidação com o financeiro: esta correção local não pode reabrir uma dívida possivelmente paga."
    : error.message.includes("receipt delivery") ? "O aviso de pagamento está sendo enviado ou tem resultado desconhecido. Confira o envio com o responsável antes de corrigir a baixa."
      : error.message.includes("bank charge") ? "Existe cobrança emitida. Confirme o cancelamento/substituição com o banco antes de corrigir a fatura; a cobrança existente continua válida."
    : error.message.includes("payout already sent") ? "O repasse já foi enviado ou tentado no banco. Confira a movimentação com o financeiro."
      : error.message.includes("only a manual") ? "Somente uma marcação manual comprovada pode ser estornada. Pagamentos bancários ou de origem desconhecida exigem conciliação."
        : error.message.includes("unknown delivery") ? "O resultado do envio é desconhecido. Confira no provedor antes de qualquer nova tentativa."
          : "A alteração não foi salva. O registro pode ter mudado ou estar em situação incompatível. Atualize a página e confira os dados." };
  for (const path of ["/operador/cobrancas", "/operador/cobrancas/lembretes", "/operador/cobranca-hoje", "/operador/vencidas", "/operador/mensalidades", "/operador/conciliacao", "/operador/repasses", "/operador/rua", "/loja/mensalidade", "/rua"]) revalidatePath(path);
  revalidatePath("/operador/solicitacoes/[id]", "page");
  revalidatePath("/loja/solicitacoes/[id]", "page");
  revalidatePath("/crediario/carnes/[id]", "page");
  return { success: "Alteração salva e registrada no histórico." };
}

export async function correctBoleto(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const kind = z.enum(["installment", "agreement", "fee"]).safeParse(field(data, "kind"));
  const url = z.url().max(2048).refine((value) => /^https:\/\/[^\s]+$/.test(value)).safeParse(field(data, "boleto_url"));
  return run(data, "finance", "correct_open_boleto", { p_kind: field(data, "kind"), p_id: field(data, "id"), p_boleto_url: field(data, "boleto_url"), p_digitable_line: field(data, "digitable_line") || null,
    p_previous_url: field(data, "previous_url"), p_previous_line: field(data, "previous_line") || null }, kind.success && uuid.safeParse(field(data, "id")).success && url.success && field(data, "digitable_line").length <= 120);
}

export async function reverseAgreementPayment(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const version = Number(field(data, "payment_version"));
  return run(data, "finance", "reverse_manual_agreement_payment", { p_id: field(data, "id"), p_paid_at: field(data, "paid_at"), p_version: version }, uuid.safeParse(field(data, "id")).success && z.iso.datetime({ offset: true }).safeParse(field(data, "paid_at")).success && Number.isSafeInteger(version) && version > 0);
}

export async function changeCollectionPromise(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const mode = field(data, "mode");
  return run(data, "finance", "change_collection_promise", { p_id: field(data, "id"), p_reopen: mode === "reopen", p_due_on: field(data, "due_on"), p_previous_due_on: field(data, "previous_due_on"), p_previous_status: field(data, "previous_status") }, uuid.safeParse(field(data, "id")).success && ["edit", "reopen"].includes(mode) && z.iso.date().safeParse(field(data, "due_on")).success && z.iso.date().safeParse(field(data, "previous_due_on")).success && ["open", "kept", "cancelled"].includes(field(data, "previous_status")));
}

export async function manageScheduledNotification(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const mode = field(data, "mode");
  return run(data, "finance", "manage_scheduled_notification", { p_id: field(data, "id"), p_cancel: mode === "cancel", p_scheduled_on: mode === "cancel" ? null : field(data, "scheduled_on"), p_previous_on: field(data, "previous_on") }, uuid.safeParse(field(data, "id")).success && ["cancel", "reschedule"].includes(mode) && z.iso.date().safeParse(field(data, "previous_on")).success && (mode === "cancel" || z.iso.date().safeParse(field(data, "scheduled_on")).success));
}

export async function reopenReconciliation(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  return run(data, "finance", "reopen_reconciliation_review", { p_id: field(data, "id") }, uuid.safeParse(field(data, "id")).success, "/operador/conciliacao?historico=1");
}

export async function correctOpenFee(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const amount = parseMoneyCents(field(data, "amount"));
  const previous = Number(field(data, "previous_amount"));
  return run(data, "finance", "correct_open_store_fee", { p_id: field(data, "id"), p_amount_cents: amount, p_due_on: field(data, "due_on"), p_previous_amount: previous, p_previous_due_on: field(data, "previous_due_on") }, uuid.safeParse(field(data, "id")).success && Number.isSafeInteger(amount) && amount > 0 && amount <= 99999999999 && Number.isSafeInteger(previous) && previous > 0 && z.iso.date().safeParse(field(data, "due_on")).success && z.iso.date().safeParse(field(data, "previous_due_on")).success);
}

export async function reverseCommissionMark(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  return run(data, "finance", "reverse_manual_commission_mark", { p_id: field(data, "id"), p_paid_at: field(data, "paid_at") }, uuid.safeParse(field(data, "id")).success && z.iso.datetime({ offset: true }).safeParse(field(data, "paid_at")).success);
}

export async function reassignFieldSeller(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  return run(data, "admin", "reassign_field_seller", { p_id: field(data, "id"), p_coordinator_id: field(data, "coordinator_id"), p_previous_coordinator: field(data, "previous_coordinator") }, ["id", "coordinator_id", "previous_coordinator"].every((key) => uuid.safeParse(field(data, key)).success));
}
