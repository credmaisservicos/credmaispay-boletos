const text = value => typeof value === 'string' ? value.trim() : '';
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export function queueProtocol(params = {}) {
  return ['atendimento','pos-venda'].includes(params.protocolo_tipo) && uuid(params.protocolo) ? {type:params.protocolo_tipo,id:params.protocolo} : {type:'',id:''};
}
export function taskProtocolHref(task) {
  if(uuid(task.customer_request_id))return `/operador/atendimentos?filtro=todos&pedido=${task.customer_request_id}#pedido-${task.customer_request_id}`;
  if(uuid(task.aftersale_event_id))return `/operador/pos-venda?filtro=all&evento=${task.aftersale_event_id}#caso-${task.aftersale_event_id}`;
  return null;
}

export function queueFilters(params = {}) {
  const page = /^\d+$/.test(text(params.pagina)) ? Math.min(100000, Math.max(1, Number(params.pagina))) : 1;
  const protocol = queueProtocol(params);
  return {
    page,
    status: ['open', 'overdue', 'today', 'upcoming', 'done'].includes(params.filtro) ? params.filtro : 'open',
    priority: ['high', 'normal', 'low'].includes(params.prioridade) ? params.prioridade : '',
    scope: ['responsible', 'created', 'participating'].includes(params.escopo) ? params.escopo : 'responsible',
    query: text(params.q).slice(0, 100),
    ...(protocol.id ? {protocolType:protocol.type,protocolId:protocol.id} : {}),
  };
}

/** `filters.ref`: sealed CPF/CNPJ search, already opened by the server (document-ref.mjs); it replaces `q`. */
export function queueHref(filters, page = 1) {
  const search = new URLSearchParams({ filtro: filters.status, escopo: filters.scope });
  if (filters.ref) search.set('ref', filters.ref); else if (filters.query) search.set('q', filters.query);
  if (filters.priority) search.set('prioridade', filters.priority);
  if (filters.protocolId) { search.set('protocolo_tipo',filters.protocolType); search.set('protocolo',filters.protocolId); }
  if (page > 1) search.set('pagina', String(page));
  return `/operador/pendencias?${search}`;
}
