import assert from 'node:assert/strict';
import test from 'node:test';
import { commercialRange, commercialHref, conversionPercent,commercialDate,commercialUuid,commercialSearch,commercialHiddenParams,commercialParams,commercialFocusHref,commercialPeriod } from '../src/lib/commercial-reporting.ts';
test('pages retain filters independently and use inclusive database ranges beyond 200',()=>{
 assert.deepEqual(commercialRange('11'),{page:11,from:200,to:219});
 assert.deepEqual(commercialRange('-1'),{page:1,from:0,to:19});
 const url=new URL(commercialHref('/loja/orcamentos',{q:'a & b',pagina:'3',leads_pagina:'7'},'pagina',12),'https://local');
 assert.equal(url.searchParams.get('leads_pagina'),'7');assert.equal(url.searchParams.get('q'),'a & b');assert.equal(url.searchParams.get('pagina'),'12');
});
test('cohort conversion has a coherent denominator and no invented zero percentage',()=>{
 assert.equal(conversionPercent(0,0),null);assert.equal(conversionPercent(1,4),25);assert.equal(conversionPercent(4,4),100);
});

test('commercial period provides a São Paulo month default and preserves validated filters',()=>{
 const period=commercialPeriod({de:'2026-11-02',ate:'2026-11-30',loja:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',vendedor:'not-an-id'});
 assert.deepEqual(period,{from:'2026-11-02',until:'2026-11-30',store:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',seller:null});
 const defaults=commercialPeriod({});
 assert.match(defaults.from,/^\d{4}-\d{2}-01$/);
 assert.match(defaults.until,/^\d{4}-\d{2}-\d{2}$/);
});

test('date and identity filters reject malformed values and search cannot become a wildcard',()=>{assert.equal(commercialDate('2026-02-30'),null);assert.equal(commercialDate('2028-02-29'),'2028-02-29');assert.equal(commercialDate('0000-01-01'),null);assert.equal(commercialUuid('not-an-id'),null);assert.equal(commercialUuid('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');assert.equal(commercialSearch(' _50% '),'50');});

test('filter submission does not duplicate owned selects or carry flash notices',()=>{const data=new FormData();for(const [key,value]of commercialHiddenParams({categoria:'old',responsavel:'old',salvo:'yes',erro:'bad',o_pagina:'4',editar:'focus'},['categoria','responsavel']))data.append(key,value);data.append('categoria','new');data.append('responsavel','new-owner');assert.deepEqual(data.getAll('categoria'),['new']);assert.deepEqual(data.getAll('responsavel'),['new-owner']);assert.equal(data.has('salvo'),false);assert.equal(data.has('erro'),false);assert.equal(data.get('o_pagina'),'4');assert.equal(data.get('editar'),'focus');});

test('repeated query parameters cannot crash searches or leak array values into links/forms',()=>{assert.equal(commercialSearch(['a','b']),'');assert.equal(commercialDate(['2026-01-01']),null);assert.equal(commercialUuid(['aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa']),null);assert.deepEqual(commercialParams({busca:['a','b'],pagina:'2',editar:{id:'x'}}),{pagina:'2'});assert.deepEqual(commercialHiddenParams({busca:['a','b'],pagina:'2'},[]),[['pagina','2']]);assert.equal(new URL(commercialHref('/x',{busca:['a','b']},'pagina',2),'https://local').searchParams.has('busca'),false);});

test('opening an old selected record keeps independent filters and clears stale focus',()=>{const url=new URL(commercialFocusHref('/loja/orcamentos',{editar:'old',interesse:'old-lead',o_pagina:'11',i_filtro:'closed',salvo:'1'},'editar','selected'),'https://local');assert.equal(url.searchParams.get('o_pagina'),'11');assert.equal(url.searchParams.get('i_filtro'),'closed');assert.equal(url.searchParams.get('editar'),'selected');assert.equal(url.searchParams.has('interesse'),false);assert.equal(url.searchParams.has('salvo'),false);});
