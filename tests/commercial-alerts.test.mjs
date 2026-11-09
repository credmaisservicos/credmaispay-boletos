import test from 'node:test';
import assert from 'node:assert/strict';
test('field filters reject malformed input and preserve database pagination links', async () => {
 const { fieldFilters, fieldHref } = await import('../src/lib/commercial-alerts.mjs');
 const filters = fieldFilters({pagina:'9',q:' cliente ',etapa:'interested',responsavel:'bad',retorno:'today',ate:'2026-02-30'});
 assert.deepEqual(filters,{page:9,q:'cliente',stage:'interested',owner:'',notice:'today',until:'',focus:'',historyPage:1});
 assert.equal(fieldHref('/rua/agenda', filters,10), '/rua/agenda?q=cliente&etapa=interested&retorno=today&pagina=10');
 assert.equal(fieldFilters({pagina:['2'],etapa:'sql',retorno:'other'}).page,1);
});
test('focused history URL keeps the list filters and validates UUIDs', async () => {
 const { fieldFilters, fieldHref } = await import('../src/lib/commercial-alerts.mjs');
 const id='11111111-1111-4111-8111-111111111111';
 const f=fieldFilters({foco:id,historico:'3',q:'A&B',responsavel:id});
 assert.equal(f.focus,id); assert.equal(f.historyPage,3);
 const url=new URL(fieldHref('/rua/oportunidades',f,2),'https://example.invalid');
 assert.equal(url.searchParams.get('foco'),id);assert.equal(url.searchParams.get('historico'),'3');assert.equal(url.searchParams.get('q'),'A&B');
});
