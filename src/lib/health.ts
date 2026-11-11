import "server-only";

/** Queues that need a person. `alert` items trigger the operator e-mail; the others are informative. */
export const HEALTH_CHECKS: Record<string, { label: string; action: string; href: string; alert: boolean }> = {
  payouts_failed: { label: "Antecipações com falha", action: "Revisar e reenviar", href: "/operador/repasses?filtro=falhas", alert: true },
  payouts_stuck: { label: "Antecipações em processamento há mais de 1 h", action: "Conferir no extrato do banco", href: "/operador/repasses?filtro=processando", alert: true },
  advances_waiting: { label: "Antecipações esperando aprovação há mais de 20 h", action: "Aprovar em Antecipações", href: "/operador/repasses", alert: true },
  payout_events_unmatched: { label: "Confirmações do banco sem antecipação correspondente", action: "Conferir na conciliação", href: "/operador/conciliacao?tipo=payout_event", alert: true },
  payments_unknown_charge: { label: "Pagamentos de cobrança desconhecida", action: "Identificar o pagador na conciliação", href: "/operador/conciliacao?tipo=unknown_charge", alert: true },
  payments_duplicate: { label: "Pagamentos em duplicidade", action: "Devolver ou creditar o cliente", href: "/operador/conciliacao?tipo=duplicate_payment", alert: true },
  notifications_failed: { label: "Lembretes com falha", action: "Reagendar", href: "/operador/cobrancas/lembretes?filtro=falhas", alert: false },
  notifications_stuck: { label: "Lembretes enviando há mais de 1 h", action: "Conferir canal de envio", href: "/operador/cobrancas/lembretes?filtro=enviando", alert: true },
  payments_review: { label: "Pagamentos em revisão (7 dias)", action: "Conferir na conciliação", href: "/operador/conciliacao", alert: true },
  stores_blocked: { label: "Lojas bloqueadas por setup", action: "Acompanhar mensalidades", href: "/operador/mensalidades", alert: false },
};

/** Expected cadence of each background job. A heartbeat older than this is a problem. */
export const HEARTBEAT_LIMITS: Record<string, { label: string; maxAgeMinutes: number; optional?: boolean }> = {
  notificacoes: { label: "Cron de lembretes e mensalidades", maxAgeMinutes: 10 },
  repasses: { label: "Envio das antecipações", maxAgeMinutes: 10, optional: true },
  backup: { label: "Backup diário do banco", maxAgeMinutes: 26 * 60 },
  saude: { label: "Verificação de saúde", maxAgeMinutes: 30 },
  retencao: { label: "Retenção de arquivos aprovada", maxAgeMinutes: 30 },
  analise_ia: { label: "Parecer da IA nas fichas", maxAgeMinutes: 10, optional: true },
  bureau: { label: "Consultas de crédito (bureau)", maxAgeMinutes: 10, optional: true },
  boletos: { label: "Boletos do carnê", maxAgeMinutes: 10, optional: true },
  pix_automatico: { label: "Débitos do Pix Automático", maxAgeMinutes: 70, optional: true },
};

/** Jobs that only run with the Asaas integration on; without it their heartbeat is not expected. */
export const BANK_JOBS = new Set(["repasses", "boletos", "pix_automatico"]);

export type Heartbeat = { job: string; last_run_at: string; last_ok_at: string | null; last_error: string | null; details: Record<string, unknown> };

/** Problems with the background jobs: never ran, failing, or late. Optional jobs only count once they ran. */
export function heartbeatProblems(heartbeats: Heartbeat[], now = Date.now()) {
  const byJob = new Map(heartbeats.map((item) => [item.job, item]));
  return Object.entries(HEARTBEAT_LIMITS).flatMap(([job, limit]) => {
    const beat = byJob.get(job);
    if (!beat) return limit.optional ? [] : [{ job, label: limit.label, problem: "nunca executou" }];
    if (beat.last_error) return [{ job, label: limit.label, problem: `falhou: ${beat.last_error}` }];
    const okAt = beat.last_ok_at ? new Date(beat.last_ok_at).getTime() : 0;
    if (now - okAt > limit.maxAgeMinutes * 60_000) return [{ job, label: limit.label, problem: "atrasado" }];
    return [];
  });
}
