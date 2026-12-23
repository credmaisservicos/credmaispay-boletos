import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {jsx,jsxs} from 'react/jsx-runtime';
import {z} from 'zod';
import {caseFocusedItems} from '../src/lib/case-followup.mjs';
test('focused old request joins the visible page without exceeding history RPC batch limit',async()=>{
 const selected={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',cpf:'00000000191',kind:'duvida',customer_name:'QA',status:'closed',created_at:'2026-01-01T12:00:00Z'};
 const rows=Array.from({length:50},(_,i)=>({...selected,id:`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`}));const batches=[];
 const client={from(table){const chain={select(){return chain;},eq(){return chain;},in(){return chain;},lt(){return chain;},gte(){return chain;},order(){return chain;},limit:async()=>({data:[],error:null}),maybeSingle:async()=>({data:table==='customer_requests'?selected:null,error:null})};return chain;},async rpc(name,args){if(name==='operator_customer_request_inbox'){assert.equal(args.p_request_id,selected.id);return {data:{items:rows,count:1000,selected,contacts:[]},error:null};}if(name==='customer_request_history_pages'){assert.ok(args.p_request_ids.length<=50,'history RPC cap exceeded');batches.push(args);return {data:{},error:null};}throw Error(name);}};
 const imports={
  'react/jsx-runtime':{jsx,jsxs},'next/link':{default:()=>null},'@/lib/operator/context':{requireOperator:async()=>({client,membership:{operator_role:"analyst"}})}, zod:{z},
  '@/lib/operator/permissions':{operatorCan:(role,permission)=>role==='analyst'&&permission==='credit'},
  '@/lib/case-followup.mjs':{caseFocusedItems},'@/lib/ui/search-params.mjs':{queryText:v=>typeof v==='string'?v:''},'@/lib/security/document-ref.mjs':{searchTerm:p=>({term:typeof p.q==='string'?p.q:'',ref:''}),cpfHref:()=>'/operador/cpf/r/x'},
  '@/lib/queries/batch':{selectByIds:async()=>({data:[]})},'@/lib/ui/labels':{formatCpf:v=>v,formatDateTime:v=>v,waitLabel:v=>v},
  '@/lib/queries/operator-stores':{loadOperatorStoreOptions:async()=>({data:[],error:null})},
  '@/components/list-pagination':{positivePage:v=>Number(v)||1,ListPagination:()=>null},
 };
 const module={exports:{}};const fallback=new Proxy({},{get:()=>()=>null});
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/app/operador/atendimentos/requests-view.tsx',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{module,exports:module.exports,URLSearchParams,require:name=>imports[name]??fallback});
 await module.exports.loadRequestsView({searchParams:Promise.resolve({pedido:selected.id,eventos:'2'})});
 assert.equal(batches.flatMap(b=>b.p_request_ids).length,51);assert.ok(batches.some(b=>b.p_request_ids.includes(selected.id)&&b.p_focus===selected.id&&b.p_page===2));
});
