/** Money exceptions listed by public.operator_reconciliation (kinds defined in migration 202611040084). */
export const RECONCILIATION_KINDS = {
  unknown_charge: {
    label: "Cobrança desconhecida",
    help: "Dinheiro entrou, mas nenhuma parcela, entrada, mensalidade, recarga ou quitação usa esta cobrança. Identifique o pagador no extrato do banco.",
  },
  duplicate_payment: {
    label: "Pago em duplicidade",
    help: "O item já estava pago quando este pagamento chegou. Devolva ao cliente ou combine o crédito.",
  },
  payment_problem: {
    label: "Pagamento em revisão",
    help: "Pode ser um pagamento recebido antes do aceite do contrato, valor diferente do devido, item cancelado/fechado, estorno ou contestação. Confira o contrato e o extrato antes de baixar manualmente; o tratamento depende do evento informado pelo banco.",
  },
  payout_event: {
    label: "Confirmação de antecipação sem par",
    help: "O banco confirmou uma transferência que não está nas antecipações há mais de 1 h.",
  },
  payout_stuck: {
    label: "Antecipação parada",
    help: "Em processamento há mais de 1 h. Confira o extrato e valide a transferência ou a ausência no Asaas.",
  },
  asaas_operation_uncertain: {
    label: "Emissão sem confirmação do Asaas",
    help: "Consulte a cobrança pelo Financeiro. O vínculo requer confirmação do Asaas e a ausência requer duas consultas vazias.",
  },
} as const;

export const ASAAS_POSTED_OUTCOMES = [
  "installment_paid",
  "entry_paid",
  "fee_paid",
  "topup_paid",
  "payoff_paid",
  "agreement_installment_paid",
  "bundle_paid",
];

export type ReconciliationKind = keyof typeof RECONCILIATION_KINDS;
export const RECONCILIATION_KIND_KEYS = Object.keys(RECONCILIATION_KINDS) as ReconciliationKind[];
export const isReconciliationKind = (value: unknown): value is ReconciliationKind =>
  typeof value === "string" && Object.hasOwn(RECONCILIATION_KINDS, value);

export type ReconciliationComparison = "matched" | "pending" | "divergent";
/** Compare the provider amount with the recorded event without treating a missing read as zero. */
export function reconciliationComparison(
  providerCents: number | null | undefined,
  eventCents: number | null | undefined,
): ReconciliationComparison {
  if (providerCents == null || eventCents == null) return "pending";
  return Number(providerCents) === Number(eventCents) ? "matched" : "divergent";
}

export type ReconciliationRow = {
  kind: ReconciliationKind;
  ref: string;
  happened_at: string | null;
  charge_id: string | null;
  amount_cents: number | null;
  outcome: string | null;
  store_id: string | null;
  store_name: string | null;
};

export const isAsaasRefund = (outcome: string | null) =>
  outcome === "asaas:PAYMENT_REFUNDED" || outcome === "asaas:PAYMENT_PARTIALLY_REFUNDED";
export const isAsaasDispute = (outcome: string | null) =>
  outcome === "asaas:PAYMENT_CHARGEBACK_REQUESTED" ||
  outcome === "asaas:PAYMENT_CHARGEBACK_DISPUTE" ||
  outcome === "asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL";

const OUTCOME_LABELS: Record<string, string> = {
  unknown_charge: "Cobrança não encontrada",
  already_paid: "Item já estava pago",
  contract_consent_missing: "Pagamento recebido antes do aceite do contrato",
  installment_cancelled: "Parcela cancelada",
  amount_below_installment: "Valor abaixo da parcela",
  amount_above_entry: "Valor acima da entrada; excedente sem destinação",
  entry_not_pending: "Entrada não estava pendente",
  amount_below_entry: "Valor abaixo da entrada",
  amount_above_fee: "Valor acima da mensalidade; excedente sem destinação",
  fee_not_open: "Mensalidade não estava em aberto",
  amount_below_fee: "Valor abaixo da mensalidade",
  amount_above_topup: "Valor acima da recarga; excedente sem destinação",
  fee_settlement_while_grouped: "Pagamento individual de mensalidade incluída em Pix conjunto",
  amount_mismatch_fee_batch: "Valor diferente do Pix conjunto de mensalidades",
  fee_batch_closed: "Pix conjunto de mensalidades já encerrado",
  fee_batch_members_changed: "Mensalidades do Pix conjunto precisam de conferência",
  amount_below_topup: "Valor abaixo da recarga",
  amount_below_payoff: "Valor abaixo da quitação",
  payoff_installments_changed: "Parcelas mudaram depois do Pix da quitação",
  "asaas:PAYMENT_REFUNDED": "Asaas informou estorno",
  "asaas:PAYMENT_PARTIALLY_REFUNDED": "Asaas informou estorno parcial",
  "asaas:PAYMENT_REFUND_IN_PROGRESS": "Estorno em andamento no Asaas",
  "asaas:PAYMENT_DELETED": "Cobrança excluída no Asaas",
  "asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE": "Asaas desfez a baixa em dinheiro",
  "asaas:PAYMENT_CHARGEBACK_REQUESTED": "Contestação de pagamento no Asaas",
  "asaas:PAYMENT_CHARGEBACK_DISPUTE": "Contestação em disputa no Asaas",
  "asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL": "Disputa ganha, aguardando repasse da adquirente",
  payout_completed: "Banco confirmou a transferência",
  payout_failed: "Banco informou falha",
  asaas_creation_pending_reconciliation: "O Asaas ainda não confirmou a emissão",
};

export const outcomeLabel = (outcome: string | null) => (outcome ? (OUTCOME_LABELS[outcome] ?? outcome) : "—");
