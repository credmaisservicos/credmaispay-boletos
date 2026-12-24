import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as commercial from '../src/lib/commercial-reporting.ts';
import { fieldFilters } from '../src/lib/commercial-alerts.mjs';
import { agendaFilters } from '../src/lib/store/agenda.mjs';
import * as storeModules from '../src/lib/store-modules.ts';
import { readSource } from "./_source.mjs";

function load(file, imports = {}) {
  const module = { exports: {} };
  const source = readFileSync(new URL(file, import.meta.url), "utf8"); // raw: compiled
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText,
    { module, exports: module.exports, URL, URLSearchParams, Response, Request, BigInt, require: name => {
      if (name in imports) return imports[name];
      throw Error(`Unexpected dependency ${name}`);
    } });
  return module.exports;
}
function rules() { return load('../src/lib/module-exports.ts', {
  '@/lib/commercial-reporting': commercial,
  '@/lib/commercial-alerts.mjs': { fieldFilters },
  '@/lib/store/agenda.mjs': { agendaFilters },
  '@/lib/store-modules': storeModules,
  '@/lib/ui/labels': { todayInBrazil: () => '2026-11-09' },
}); }

test('export filter contract preserves both quote lists and excludes focused records/pagination', () => {
  const r = rules();
  const filters = r.moduleExportFilters('loja', 'orcamentos', { o_q:'  Notebook%_  ',o_filtro:'sent',o_de:'2026-10-01',i_q:'other',editar:'foreign',o_pagina:'9' });
  assert.equal(filters.query, 'Notebook'); assert.equal(filters.stage, 'sent'); assert.equal(filters.from, '2026-10-01');
  assert.equal(filters.until, null); assert.equal(filters.editar, undefined);
  const url = new URL(r.moduleExportHref('loja','interesses',{i_q:'A&B',i_filtro:'saved',o_q:'foreign',interesse:'foreign',i_pagina:'8'}),'https://example.invalid');
  assert.equal(url.searchParams.get('i_q'),'A&B'); assert.equal(url.searchParams.has('o_q'),false); assert.equal(url.searchParams.has('i_pagina'),false);
});
test('export cents are exact and never coerce invalid or unsafe money to zero', () => {
  const r=rules();
  assert.equal(r.exportCents('9007199254740993'),'90071992547409,93');
  assert.equal(r.exportCents('-1'),'-0,01');assert.equal(r.exportCents(0),'0,00');
  assert.throws(()=>r.exportCents(Number.MAX_SAFE_INTEGER+1));assert.throws(()=>r.exportCents('unavailable'));
});
test('CSV column whitelist never exports internal surplus fields', () => {
  const r=rules();
  const out=r.moduleExportTable('loja','interesses',[{id:'id',contact_name:'Ana',contact_phone:'11999999999',description:'TV',amount_cents:10000,entry_cents:0,stage:'saved',notes:'PRIVATE_SECRET',cpf:'PRIVATE_CPF'}]);
  assert.ok(out.header.length>3);assert.equal(out.rows.length,1);assert.equal(out.rows.flat().includes('PRIVATE_SECRET'),false);assert.equal(out.rows.flat().includes('PRIVATE_CPF'),false);
});
test('withdrawn contact consent never appears in an interest CSV',()=>{
  const out=rules().moduleExportTable('loja','interesses',[{id:'id',contact_name:'WITHDRAWN_NAME',contact_phone:'11999999999',contact_shared_at:null,amount_cents:10000,entry_cents:0}]);
  assert.equal(out.rows.flat().includes('WITHDRAWN_NAME'),false);assert.equal(out.rows.flat().includes('11999999999'),false);
});
test('store funnel preserves a requested store so the database can reject a foreign ID',()=>{
  const id='11111111-1111-4111-8111-111111111111';
  assert.equal(rules().moduleExportFilters('loja','funil',{loja:id}).store,id);
});
test('pós-venda mantém situação operacional e prazo na lista, retorno e CSV', () => {
  const r = rules();
  const values = { filtro: 'active', pv_etapa: 'sent_to_lab', pv_prazo: 'late', venda: 'focused', h_pagina: '2' };
  assert.deepEqual({ ...r.moduleExportFilters('loja', 'pos-venda', values) }, { query: '', stage: 'active', from: null, until: null, aftersale: 'sent_to_lab', deadline: 'late' });
  const href = new URL(r.moduleExportHref('loja', 'pos-venda', values), 'https://example.invalid');
  assert.deepEqual(Object.fromEntries(href.searchParams), { modulo: 'pos-venda', filtro: 'active', pv_etapa: 'sent_to_lab', pv_prazo: 'late' });
  const focus = new URL(commercial.commercialFocusHref('/loja/pos-venda', values, 'venda', 'new'), 'https://example.invalid');
  assert.equal(focus.searchParams.get('pv_prazo'), 'late');
  assert.equal(focus.searchParams.get('pv_etapa'), 'sent_to_lab');
  assert.equal(focus.searchParams.has('h_pagina'), false);
  const invalid = r.moduleExportFilters('loja', 'pos-venda', { pv_etapa: 'constructor', pv_prazo: 'invalid' });
  assert.equal(invalid.aftersale, '');
  assert.equal(invalid.deadline, '');
});
test('CSV quoting protects formula-like content after whitespace and keeps accents', () => {
  const {csvResponse}=load('../src/lib/csv.ts',{'server-only':{}});
  return csvResponse('test.csv',['Descrição'],[['  =HYPERLINK("x")'],['Café; pão']]).text().then(body=>{
    assert.ok(body.includes("'  =HYPERLINK"));assert.ok(body.includes('"Café; pão"'));assert.ok(body.includes('""x""'));
  });
});

for(const [area,role,operator_role,staff_profile,module] of [
  ['operador','operator','analyst',null,'custos'],['operador','operator','finance',null,'prospeccao'],
  ['loja','store_staff',null,'caixa','orcamentos'],['rua','store_admin',null,null,'metas'],
]) test(`export denies ${area}/${module} before data access for ${operator_role??staff_profile??role}`,async()=>{
  let calls=0;const r=rules();
  const {handleModuleExport}=load('../src/lib/module-export-handler.ts',{
    '@/lib/auth/access':{getAccessContext:async()=>({user:{id:'own'},membership:{active:true,role,operator_role,staff_profile,store_id:'store'},client:{rpc:async()=>{calls++;return {data:{rows:[],count:0},error:null};}}})},
    '@/lib/operator/permissions':{operatorCan:(role,p)=>role==='admin'||(p==='finance'&&role==='finance')},
    '@/lib/store/permissions':{storeCan:m=>m.staff_profile!=='caixa'},
    '@/lib/module-exports':r,'@/lib/csv':load('../src/lib/csv.ts',{'server-only':{}}),
  });
  const result=await handleModuleExport(area,new Request(`https://example.invalid/${area}/exportar-modulos?modulo=${module}`));
  assert.equal(result.status,403);assert.equal(calls,0);
});

function financeExport(result) {
  const calls=[],r=rules();
  const {handleModuleExport}=load('../src/lib/module-export-handler.ts',{
    '@/lib/auth/access':{getAccessContext:async()=>({user:{id:'own'},membership:{active:true,role:'operator',operator_role:'finance'},client:{rpc:async(name,args)=>{calls.push({name,args});return name==='record_data_export'?{data:true,error:null}:result;}}})},
    '@/lib/operator/permissions':{operatorCan:(role,p)=>role==='finance'&&p==='finance'},
    '@/lib/store/permissions':{storeCan:()=>false},'@/lib/module-exports':r,'@/lib/csv':load('../src/lib/csv.ts',{'server-only':{}}),
  });
  return {calls,run:()=>handleModuleExport('operador',new Request('https://example.invalid/operador/exportar-modulos?modulo=custos&mes=2099-11&filtro=planned&pagina=9'))};
}
test('authorized CSV uses native client filters and refuses incomplete results',async()=>{
  const h=financeExport({data:{rows:[{id:'1',description:'Café; pão',amount_cents:'101',status:'planned'}],count:1},error:null});
  const response=await h.run();assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(h.calls[0].name,'module_export');assert.equal(h.calls[0].args.p_filters.month,'2099-11-01');assert.equal(h.calls[0].args.p_filters.stage,'planned');assert.equal(h.calls[0].args.p_filters.pagina,undefined);
  assert.equal(h.calls[1].name,'record_data_export');assert.equal(h.calls[1].args.p_row_count,1);
  assert.ok((await response.text()).includes('1,01'));
  assert.equal((await financeExport({data:{rows:[],count:1},error:null}).run()).status,500);
});
test('oversized exports have a clear error and never produce a partial CSV',async()=>{
  const response=await financeExport({data:null,error:{code:'54000'}}).run();
  assert.equal(response.status,413);assert.equal(response.headers.get('content-disposition'),null);assert.ok((await response.text()).includes('nenhum arquivo parcial'));
});
