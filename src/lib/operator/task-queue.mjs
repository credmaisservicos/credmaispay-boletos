const text = value => typeof value === 'string' ? value.trim() : '';

export function queueFilters(params = {}) {
  const page = /^\d+$/.test(text(params.pagina)) ? Math.min(100000, Math.max(1, Number(params.pagina))) : 1;
  return {
    page,
    status: ['open', 'overdue', 'today', 'upcoming', 'done'].includes(params.estado) ? params.estado : 'open',
    priority: ['high', 'normal', 'low'].includes(params.prioridade) ? params.prioridade : '',
    scope: ['responsible', 'created', 'participating'].includes(params.escopo) ? params.escopo : 'responsible',
    query: text(params.q).slice(0, 100),
  };
}

export function queueHref(filters, page = 1) {
  const search = new URLSearchParams({ estado: filters.status, escopo: filters.scope });
  if (filters.query) search.set('q', filters.query);
  if (filters.priority) search.set('prioridade', filters.priority);
  if (page > 1) search.set('pagina', String(page));
  return `/operador/pendencias?${search}`;
}
