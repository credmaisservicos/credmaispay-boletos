import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {z} from 'zod';
import * as agenda from '../src/lib/store/agenda.mjs';
import * as timeline from '../src/lib/customer/timeline.mjs';

function harness({denied=false,token='native',error=null}={}) {
  const calls=[],module={exports:{}};
  const imports={
    'next/cache':{revalidatePath(){}},'next/navigation':{redirect(path){throw Error('REDIRECT '+path);}},zod:{z},
    '@/lib/store/context':{async requireStoreCan(capability){assert.equal(capability,'agenda_editar');if(denied)throw Error('denied');return {client:{async rpc(name,args){calls.push({name,args});return {error};}}};}},
    '@/lib/customer/session':{async customerToken(){return token;},async customerRpc(name,args){calls.push({name,args});return 'ok';}},
    '@/lib/store/agenda.mjs':agenda,'@/lib/customer/timeline.mjs':timeline,
    '@/lib/store-modules':{validModuleDate:value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value).toISOString().slice(0,10)===value},
    '@/lib/ui/labels':{todayInBrazil:()=> '2026-11-09'},
  };
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/app/actions/panel-completion.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,URLSearchParams,Date,require:name=>imports[name]});
  const form=fields=>{const f=new FormData();for(const [k,v]of Object.entries(fields))f.set(k,v);return f;};
  return {calls,actions:module.exports,form};
}
const id='11111111-1111-4111-8111-111111111111';
const contact={kind:'quotation_contact',id,request_key:id,version:'a'.repeat(32),result:'Contato realizado',next_on:'2026-11-12'};
test('agenda action validates role, date and source before RPC',async()=>{
  for(const fields of [{...contact,next_on:'2026-11-01'},{...contact,id:'bad'},{...contact,version:''},{...contact,kind:'financial'}]){
    const h=harness();await assert.rejects(h.actions.saveAgendaContact(h.form(fields)),/erro=campos/);assert.equal(h.calls.length,0);
  }
  const denied=harness({denied:true});await assert.rejects(denied.actions.saveAgendaContact(denied.form(contact)),/denied/);assert.equal(denied.calls.length,0);
});
test('agenda action preserves safe filters and version conflicts without trusting actor or store',async()=>{
  const h=harness({error:{code:'40001'}});await assert.rejects(h.actions.saveAgendaContact(h.form({...contact,store_id:id,actor_id:id,q:'Cliente',pagina:'2'})),/pagina=2&erro=versao/);
  assert.equal(h.calls[0].name,'store_agenda_contact');assert.equal(h.calls[0].args.actor_id,undefined);assert.equal(h.calls[0].args.store_id,undefined);
});
test('timeline action uses native token and allowlisted destination',async()=>{
  const h=harness();await assert.rejects(h.actions.readTimelineEvent(h.form({event_key:'interest:'+id,event_at:'2026-11-09T10:00:00Z',operation:'read',tipo:'interesse',novidades:'1',return_to:'https://invalid.example/'})),/REDIRECT \/cliente\/historico/);
  assert.equal(h.calls[0].args.p_token,'native');assert.equal(h.calls[0].args.p_read,true);
  const denied=harness({token:null});await assert.rejects(denied.actions.readTimelineEvent(denied.form({})),/REDIRECT \/cliente$/);assert.equal(denied.calls.length,0);
});
