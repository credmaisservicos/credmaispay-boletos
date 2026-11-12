import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as items from '../src/lib/bureau/items.ts';

const require = createRequire(import.meta.url);
const STORE = '11111111-1111-4111-8111-111111111111';
const FOREIGN = '22222222-2222-4222-8222-222222222222';
const CUSTOMER = '33333333-3333-4333-8333-333333333333';
const base = { id: 'consultation', document: '19100000146', document_type: 'cpf', items: ['cpf_receita'], status: 'concluido', charged_cents: 1000, refunded_cents: 200, created_at: '2026-11-10' };
function harness(customers = [], error = null) {
  const calls = [];
  const builder = {
    select(columns) { calls.push(['select', columns]); return this; },
    eq(column, value) { calls.push(['eq', column, value]); return this; },
    in(column, values) { calls.push(['in', column, [...values]]); return Promise.resolve({ data: customers, error }); },
  };
  const imports = {
    'next/link': { default: ({ children, ...props }) => React.createElement('a', props, children) },
    '@/components/bureau/poller': { BureauPoller: () => null },
    '@/components/store/store-status': { StoreBureauStatus: ({ status }) => React.createElement('span', { className: 'status-pill store-status' }, items.BUREAU_STATUS[status]?.[0] ?? status) },
    '@/lib/bureau/items': items,
    '@/lib/ui/labels': { formatCents: cents => `BRL ${cents}`, formatDateTime: value => value },
    '@/lib/preview/client': { isPreviewMode: async () => false },
    '@/lib/store/context': { requireStore: async () => ({ storeId: STORE, client: { from(table) { calls.push(['from', table]); return builder; } } }) },
  };
  const output = ts.transpileModule(readFileSync(new URL('../src/components/bureau/history.tsx', import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => imports[name] ?? require(name) });
  return { calls, render: async rows => renderToStaticMarkup(await module.exports.BureauHistory({ rows })) };
}
test('histórico associa CPF exato da loja em uma consulta em lote e mantém máscara e ações', async () => {
  const h = harness([{ id: CUSTOMER, cpf: base.document, store_id: STORE }]);
  const html = await h.render([base, { ...base, id: 'second' }]);
  assert.match(html, new RegExp(`href="/loja/clientes/${CUSTOMER}"`));
  assert.equal((html.match(/Abrir cliente/g) ?? []).length, 2);
  assert.match(html, /href="\/loja\/consultas\/consultation"/);
  assert.match(html, /\*\*\*0146/);
  assert.doesNotMatch(html, /19100000146/);
  assert.match(html, /Custo líquido/);
  assert.match(html, /BRL 800/);
  assert.deepEqual(h.calls.filter(call => call[0] === 'from'), [['from', 'customers']]);
  assert.deepEqual(h.calls.find(call => call[0] === 'eq'), ['eq', 'store_id', STORE]);
  assert.deepEqual(h.calls.find(call => call[0] === 'in'), ['in', 'cpf', [base.document]]);
});
test('documento sem vínculo, de outra loja ou CPF diferente não ganha atalho', async () => {
  for (const customers of [[], [{ id: CUSTOMER, cpf: base.document, store_id: FOREIGN }], [{ id: CUSTOMER, cpf: '19100000147', store_id: STORE }]]) {
    const h = harness(customers);
    const html = await h.render([base]);
    assert.doesNotMatch(html, /Abrir cliente/);
    assert.match(html, /Abrir consulta/);
  }
});
test('CNPJ e CPF malformado não entram na busca ou ganham vínculo', async () => {
  const h = harness([{ id: CUSTOMER, cpf: base.document, store_id: STORE }]);
  const html = await h.render([{ ...base, document_type: 'cnpj' }, { ...base, id: 'company', document: '12345678000199', document_type: 'cnpj' }, { ...base, id: 'bad', document: '191.000.001-46' }]);
  assert.doesNotMatch(html, /Abrir cliente/);
  assert.equal(h.calls.length, 0);
});
test('linha CNPJ não herda vínculo quando o mesmo documento aparece também como CPF', async () => {
  const h = harness([{ id: CUSTOMER, cpf: base.document, store_id: STORE }]);
  const html = await h.render([base, { ...base, id: 'company', document_type: 'cnpj' }]);
  assert.equal((html.match(/Abrir cliente/g) ?? []).length, 1);
  assert.equal((html.match(/Abrir consulta/g) ?? []).length, 2);
});
test('erro de enriquecimento mantém histórico sem inventar associação', async () => {
  const h = harness([{ id: CUSTOMER, cpf: base.document, store_id: STORE }], { code: 'failed' });
  const html = await h.render([base]);
  assert.doesNotMatch(html, /Abrir cliente/);
  assert.match(html, /Abrir consulta/);
});
