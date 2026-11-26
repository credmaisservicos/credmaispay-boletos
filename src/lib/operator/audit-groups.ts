import { AUDIT_EVENT_LABELS } from "@/lib/ui/labels";

/** Quick filters of the audit trail: event-type prefixes (or exact types) shown together. */
const GROUPS = {
  dinheiro: { label: "Dinheiro", prefixes: ["payment.", "payout.", "installment.", "entry.", "fee.", "agreement.", "reconciliation.", "store.payout", "finance.dual_approval_"] },
  credito: { label: "Crédito", prefixes: ["application.", "credit_limit.", "restriction.", "preapproval.", "cpf.", "document.flagged"] },
  acesso: { label: "Acesso e dados", prefixes: ["document.accessed", "sessions.", "user.", "operator.", "lgpd.", "portal."] },
} as const;

export type AuditGroup = keyof typeof GROUPS;
export const AUDIT_GROUPS = Object.entries(GROUPS).map(([key, value]) => ({ key: key as AuditGroup, label: value.label }));
export const isAuditGroup = (value: unknown): value is AuditGroup => typeof value === "string" && value in GROUPS;

/** Known event types of a group (used with `.in("event_type", …)`). */
export const auditGroupTypes = (group: AuditGroup) => Object.keys(AUDIT_EVENT_LABELS).filter((type) => GROUPS[group].prefixes.some((prefix) => type.startsWith(prefix)));
