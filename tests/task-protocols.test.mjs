import test from 'node:test';
import assert from 'node:assert/strict';
import { queueFilters,queueHref,queueProtocol,taskProtocolHref } from '../src/lib/operator/task-queue.mjs';
const id='11111111-1111-4111-8111-111111111111';
test('protocol links and filters use exact IDs and allowlisted types',()=>{
 assert.deepEqual(queueProtocol({protocolo_tipo:'atendimento',protocolo:id}),{type:'atendimento',id});
 assert.deepEqual(queueProtocol({protocolo_tipo:'outro',protocolo:id}),{type:'',id:''});
 assert.deepEqual(queueProtocol({protocolo_tipo:'atendimento',protocolo:[id]}),{type:'',id:''});
 assert.equal(taskProtocolHref({customer_request_id:id}),`/operador/atendimentos?filtro=todos&pedido=${id}#pedido-${id}`);
 assert.equal(taskProtocolHref({aftersale_event_id:id}),`/operador/pos-venda?estado=all&evento=${id}#caso-${id}`);
 assert.equal(taskProtocolHref({customer_request_id:'https://evil.invalid'}),null);
});
test('pagination retains protocol context without using a title search',()=>{
 const f=queueFilters({protocolo_tipo:'pos-venda',protocolo:id,escopo:'participating'});
 const url=new URL(queueHref(f,3),'https://example.invalid');
 assert.equal(url.searchParams.get('protocolo'),id);assert.equal(url.searchParams.get('protocolo_tipo'),'pos-venda');assert.equal(url.searchParams.get('pagina'),'3');assert.equal(url.searchParams.has('q'),false);
});
