export function validModuleDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function validateInterestContact(name: string, phone: string, consent: boolean) {
  return consent && name.trim().length >= 2 && name.trim().length <= 180 && /^\d{10,11}$/.test(phone);
}

export function validateStoreTerms(value: { amountCents: number; entryCents: number; count: number; frequency: string; validUntil?: string; nextContact?: string; today: string }) {
  if (!Number.isSafeInteger(value.amountCents) || value.amountCents < 1 || value.amountCents > 99999999999
    || !Number.isSafeInteger(value.entryCents) || value.entryCents < 0 || value.entryCents >= value.amountCents
    || !Number.isSafeInteger(value.count) || value.count < 1 || value.count > 48 || !['monthly', 'weekly', 'fortnightly'].includes(value.frequency)) return 'terms';
  if ((value.validUntil !== undefined && (!validModuleDate(value.validUntil) || value.validUntil < value.today))
    || (value.nextContact && (!validModuleDate(value.nextContact) || value.nextContact < value.today))) return 'date';
  return null;
}

export const AFTERSALE_KINDS: Record<string, string> = {
  sent_to_lab: 'Enviado ao laboratório', ready_for_pickup: 'Pronto para retirada', picked_up: 'Retirado pelo cliente',
  delivery_scheduled: 'Entrega agendada', delivered: 'Entregue', exchange_requested: 'Troca solicitada',
  return_requested: 'Devolução solicitada', in_review: 'Em análise', resolved: 'Resolvida',
};

export const AFTERSALE_DEADLINES: Record<string, string> = {
  late: 'Prazo vencido', today: 'Prazo para hoje', upcoming: 'Prazo futuro', none: 'Sem prazo informado',
};

export function aftersaleFilters(params: Record<string, unknown>) {
  const stage = typeof params.pv_etapa === 'string' ? params.pv_etapa : '';
  const deadline = typeof params.pv_prazo === 'string' ? params.pv_prazo : '';
  return {
    aftersale: stage === 'no_event' || Object.hasOwn(AFTERSALE_KINDS, stage) ? stage : '',
    deadline: Object.hasOwn(AFTERSALE_DEADLINES, deadline) ? deadline : '',
  };
}

export function nextOpticalStage(latest?: string) {
  if (!latest) return 'sent_to_lab';
  if (latest === 'sent_to_lab') return 'ready_for_pickup';
  if (latest === 'ready_for_pickup') return 'picked_up';
  return null;
}

export const QUOTATION_STAGES: Record<string, string> = { open: 'Em conversa', sent: 'Orçamento enviado', closed: 'Encerrado', converted: 'Proposta iniciada' };
export const INTEREST_STAGES: Record<string, string> = { saved: 'Aguardando a loja', contacted: 'Loja em contato', quoted: 'Orçamento em preparação', closed: 'Encerrado', cancelled: 'Cancelado por você' };

export type StoreQuotation = { id: string; customer_id: string; description: string; amount_cents: number; entry_cents: number; installment_count: number; payment_frequency: string; valid_until: string; next_contact_on: string | null; stage: string; application_id: string | null; interest_id: string | null };
export type StoreInterest = { id: string; store_id: string; store_name: string; customer_id?: string | null; customer_name?: string; description: string; amount_cents: number; entry_cents: number; installment_count: number; payment_frequency: string; stage: string; created_at: string };
