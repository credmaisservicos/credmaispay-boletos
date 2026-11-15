const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function decisionInput(value) {
  const reason = typeof value.reason === 'string' ? value.reason.trim() : '';
  const public_message = typeof value.public_message === 'string' ? value.public_message.trim() : '';
  const total = Number(value.expected_total);
  if (!uuid(value.id) || !['proceed','revise','declined'].includes(value.outcome) || reason.length < 3 || reason.length > 1000 || public_message.length < 3 || public_message.length > 500 || !/^\d+$/.test(String(value.expected_total)) || !Number.isSafeInteger(total) || total < 0) return null;
  return { id: value.id, outcome: value.outcome, reason, public_message, expected_total: total };
}
export function followupInput(value) {
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  const message = typeof value.public_message === 'string' ? value.public_message.trim() : '';
  if (!uuid(value.id) || !uuid(value.request_key) || !['in_review','resolved'].includes(value.status) || notes.length < 3 || notes.length > 1000 || message.length > 500) return null;
  return { id: value.id, request_key: value.request_key, status: value.status, notes, public_message: message || null };
}
export const CASE_DECISIONS = { proceed: 'Prosseguir para formalização', revise: 'Revisar proposta', declined: 'Proposta não aceita' };
export const CASE_STATUSES = { sent_to_lab: 'Enviado ao laboratório', ready_for_pickup: 'Pronto para retirada', picked_up: 'Retirado pelo cliente', delivery_scheduled: 'Entrega agendada', delivered: 'Entregue', exchange_requested: 'Troca solicitada', return_requested: 'Devolução solicitada', in_review: 'Em acompanhamento', resolved: 'Acompanhamento concluído' };
// The selected record has already passed the same server authorization as the list.
export function caseFocusedItems(items, selected) {
  return selected && !items.some(item => item.id === selected.id) ? [selected, ...items] : items;
}
