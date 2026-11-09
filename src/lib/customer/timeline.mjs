export const CUSTOMER_TIMELINE_KINDS = {
  interesse: 'Interesses de compra',
  atendimento: 'Atendimentos',
  renegociacao: 'Renegociações',
  pos_venda: 'Pós-venda',
};

export function customerTimelineKind(value) {
  return typeof value === 'string' && Object.hasOwn(CUSTOMER_TIMELINE_KINDS, value) ? value : '';
}

export function customerTimelineHref(item) {
  if (item.kind === 'interesse') return '/cliente/oportunidades';
  if (item.kind === 'atendimento' || item.kind === 'renegociacao') return '/cliente/atendimento';
  if (item.kind === 'pos_venda') {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(item.source_id)
      ? `/cliente/pos-venda?evento=${item.source_id}#caso-${item.source_id}` : '/cliente/pos-venda';
  }
  return null;
}
