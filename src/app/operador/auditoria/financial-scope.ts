import { auditGroupTypes } from "@/lib/operator/audit-groups";
import { AUDIT_EVENT_LABELS } from "@/lib/ui/labels";

const corrections = [
  "boleto.corrected", "fee.corrected", "entry.charge_replaced",
  "installment.payment_reversed", "entry.payment_reversed", "agreement.payment_reversed",
  "fee.reopened", "installment.write_off_reversed", "field.commission_mark_reversed",
];

const SCOPES = {
  correcoes: { label: "Correções e reversões", types: corrections },
  conciliacao: { label: "Conferências e reaberturas", types: Object.keys(AUDIT_EVENT_LABELS).filter((type) => type.startsWith("reconciliation.")) },
  antecipacoes: { label: "Histórico de antecipações", types: Object.keys(AUDIT_EVENT_LABELS).filter((type) => type.startsWith("payout.") || type.startsWith("store.payout")) },
};

export const AUDIT_FINANCIAL_SCOPES = Object.entries(SCOPES).map(([key, { label }]) => ({ key, label }));
export const readAuditFinancialScope = (value: unknown) => typeof value === "string" && Object.hasOwn(SCOPES, value) ? value as keyof typeof SCOPES : null;
export const auditFinancialTypes = (focus: keyof typeof SCOPES | null) => focus ? SCOPES[focus].types : [...new Set([...auditGroupTypes("dinheiro"), ...corrections, "field.commission_marked_paid", "operator.expense_saved", "bundle.paid", "payoff.paid"])];
export const readAuditReference = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9_:-]{1,120}$/.test(value.trim()) ? value.trim() : "";
export const auditReferenceFilter = (reference: string) => `details->>ref.eq.${reference},details->>event_id.eq.${reference},details->>payout_id.eq.${reference}`;
