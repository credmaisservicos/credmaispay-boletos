export type Referral = {
  id: string; status: string; code: string; created_at: string; qualified_at: string | null; rewarded_at: string | null; cancelled_at: string | null; note: string | null;
  referrer_cpf: string; referrer_name: string; referred_name: string; store_id: string; store: string; application_id: string | null; rewarded_by: string | null;
};

export type ReferralResult = { counts: Record<string, number>; total: number; rows: Referral[] };

export const REFERRAL_STATUS: Record<string, { label: string; tone: string }> = {
  pendente: { label: "Ficha enviada", tone: "status-pending" }, qualificada: { label: "Comprou: dar benefício", tone: "status-review" },
  recompensada: { label: "Benefício concedido", tone: "status-approved" }, cancelada: { label: "Cancelada", tone: "status-cancelled" },
};

export const REFERRAL_FILTERS = ["qualificada", "pendente", "recompensada", "cancelada", "todas"] as const;
export const referralFilter = (value?: string | null) => REFERRAL_FILTERS.find(item => item === value) ?? "qualificada";
