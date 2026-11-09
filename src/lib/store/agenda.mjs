export const AGENDA_KINDS = {
  quotation_contact: 'Retorno de orçamento', quotation_expiry: 'Validade de orçamento',
  interest: 'Interesse aguardando contato', aftersale: 'Pós-venda',
};
export const AGENDA_PERIODS = {
  open: 'Todos em aberto', overdue: 'Atrasados', today: 'Hoje', upcoming: 'Próximos', undated: 'Sem data',
};

/** @param {Record<string, string | string[] | undefined>} params */
export function agendaFilters(params) {
  const page = typeof params.pagina === 'string' ? Number(params.pagina) : 1;
  return {
    page: Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1000000) : 1,
    query: typeof params.busca === 'string' ? params.busca.trim().slice(0, 80) : '',
    kind: typeof params.tipo === 'string' && Object.hasOwn(AGENDA_KINDS, params.tipo) ? params.tipo : '',
    period: typeof params.periodo === 'string' && Object.hasOwn(AGENDA_PERIODS, params.periodo) ? params.periodo : 'open',
  };
}

/** @param {{query:string,kind:string,period:string}} filters @param {number} page */
export function agendaHref(filters, page, exporting = false) {
  const params = new URLSearchParams(exporting ? { modulo: 'agenda' } : {});
  if (filters.query) params.set('busca', filters.query);
  if (filters.kind) params.set('tipo', filters.kind);
  params.set('periodo', filters.period);
  if (!exporting) params.set('pagina', String(page));
  return `${exporting ? '/loja/exportar-modulos' : '/loja/agenda'}?${params}`;
}

/** @param {{kind:string,source_id:string,sale_id?:string|null,customer_id?:string|null}} item */
export function agendaSourceHref(item) {
  const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
  if (!uuid.test(item.source_id)) return null;
  if (item.kind === 'quotation_contact' || item.kind === 'quotation_expiry') return `/loja/orcamentos?editar=${item.source_id}#formulario`;
  if (item.kind === 'interest') return item.customer_id && uuid.test(item.customer_id) ? `/loja/orcamentos?interesse=${item.source_id}#formulario` : '/loja/clientes/novo';
  if (item.kind === 'aftersale' && item.sale_id && uuid.test(item.sale_id)) return `/loja/pos-venda?venda=${item.sale_id}#registrar`;
  return null;
}

/** @param {string|null} date @param {string} today */
export function agendaPeriodLabel(date, today) {
  return !date ? 'Sem data' : date < today ? 'Atrasado' : date === today ? 'Hoje' : 'Próximo';
}
