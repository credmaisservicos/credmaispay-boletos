/** @param {Record<string, unknown>} params */
export function fieldFilters(params = {}) {
 const text = (key) => typeof params[key] === 'string' ? params[key].trim() : '';
 const page = (value) => /^\d{1,6}$/.test(value) ? Math.max(1, Number(value)) : 1;
 const uuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : '';
 const until = text('ate');
 return { page:page(text('pagina')), q:text('q').slice(0,120), stage:['new','contacted','interested','closed','lost'].includes(text('etapa'))?text('etapa'):'', owner:uuid(text('responsavel')), notice:['overdue','today','uncontacted'].includes(text('retorno'))?text('retorno'):'', until:/^\d{4}-\d{2}-\d{2}$/.test(until)&&!Number.isNaN(Date.parse(until))&&new Date(until).toISOString().slice(0,10)===until?until:'', focus:uuid(text('foco')), historyPage:page(text('historico')) };
}
/** @param {string} path @param {ReturnType<typeof fieldFilters>} filters @param {number} page */
export function fieldHref(path, filters, page = filters.page) {
 const query = new URLSearchParams();
 for (const [key,value] of Object.entries({q:filters.q,etapa:filters.stage,responsavel:filters.owner,retorno:filters.notice,ate:filters.until,foco:filters.focus})) if(value) query.set(key,value);
 if(page>1) query.set('pagina',String(page));
 if(filters.focus&&filters.historyPage>1) query.set('historico',String(filters.historyPage));
 return `${path}${query.size?`?${query}`:''}`;
}
