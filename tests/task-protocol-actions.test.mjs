import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import * as rules from '../src/lib/operator/task-queue.mjs';
import * as documentRef from '../src/lib/security/document-ref.mjs';
const id='11111111-1111-4111-8111-111111111111';
function setup(denied=false){const calls=[];let auth=0;const module={exports:{}};
 const imports={'next/cache':{revalidatePath(){}},'next/navigation':{redirect(path){throw Error('REDIRECT '+path);}},zod:{z},'@/lib/operator/context':{async requireOperator(){auth++;if(denied)throw Error('denied');return {client:{async rpc(name,args){calls.push({name,args});return {error:null};}}};}},'@/lib/operator/task-date':{parseTaskDateTime:value=>new Date(value+':00-03:00')},'@/lib/operator/task-queue.mjs':rules,'@/lib/security/document-ref.mjs':documentRef};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/app/actions/operator-task-queue.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,Date,require:name=>imports[name]});
 const form=entries=>{const f=new FormData();for(const [k,v]of Object.entries({title:'Retornar protocolo',due_at:'2026-12-01T10:00',priority:'normal',...entries}))f.set(k,v);return f;};return {calls,form,actions:module.exports,auth:()=>auth};}
test('linked task action validates native role and sends only typed protocol to RPC',async()=>{
 const h=setup();await assert.rejects(h.actions.saveQueueTask(h.form({protocol_type:'atendimento',protocol_id:id,cpf:'forged',sale_id:id})),/REDIRECT/);
 assert.equal(h.auth(),1);assert.equal(h.calls[0].name,'operator_task_queue_save_linked');assert.equal(h.calls[0].args.p_protocol_id,id);assert.equal(h.calls[0].args.sale_id,undefined);
});
test('invalid protocol pair and denied role cannot mutate tasks',async()=>{
 for(const fields of [{protocol_type:'invalid',protocol_id:id},{protocol_type:'atendimento',protocol_id:'bad'},{protocol_type:'',protocol_id:id}]){const h=setup();await assert.rejects(h.actions.saveQueueTask(h.form(fields)),/erro=campos/);assert.equal(h.calls.length,0);}
 const h=setup(true);await assert.rejects(h.actions.saveQueueTask(h.form({protocol_type:'atendimento',protocol_id:id})),/denied/);assert.equal(h.calls.length,0);
});
