import { storeCan } from "@/lib/store/permissions";

export const STORE_NOTICE_PREFERENCES = [
  { kind: "credit_approved", label: "Solicitação aprovada", channels: ["push"] },
  { kind: "credit_rejected", label: "Solicitação recusada", channels: ["push"] },
  { kind: "credit_needs_information", label: "Solicitação com pendência", channels: ["push"] },
  { kind: "payout_completed", label: "Antecipação enviada", channels: ["push"] },
  { kind: "setup_block_warning", label: "Lembrete de bloqueio por adesão em atraso", channels: ["push", "email"] },
  { kind: "monthly_summary", label: "Resumo mensal", channels: ["email"] },
] as const;

type Notice = (typeof STORE_NOTICE_PREFERENCES)[number];
export type StorePushNoticeKind = Extract<Notice, { channels: readonly ["push", ...string[]] }>["kind"];
export const STORE_NOTICE_CHANNEL_LABELS = { email: "E-mail", push: "Push" } as const;
type Channel = keyof typeof STORE_NOTICE_CHANNEL_LABELS;

export function storeNoticePreferences(membership: Parameters<typeof storeCan>[0]) {
  return STORE_NOTICE_PREFERENCES.filter(({ kind }) => {
    if (kind === "setup_block_warning" || kind === "monthly_summary") return membership.role === "store_admin";
    return storeCan(membership, kind === "payout_completed" ? "repasses_ler" : "propostas_ler");
  });
}

export function storeNoticeChannel(value: unknown): Channel | null {
  return value === "push" || value === "email" ? value : null;
}
