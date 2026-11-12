import test from 'node:test';
import assert from 'node:assert/strict';
import { queueFilters, queueHref } from '../src/lib/operator/task-queue.mjs';

test('queue filters normalize untrusted URL values and cap page and search', () => {
  assert.deepEqual(queueFilters({ pagina: ['2'], filtro: {}, prioridade: 'urgent', escopo: 'other', q: ['secret'] }),
    { page: 1, status: 'open', priority: '', scope: 'responsible', query: '' });
  assert.deepEqual(queueFilters({ pagina: '999999999999', filtro: 'today', prioridade: 'high', escopo: 'created', q: ' x '.repeat(100) }),
    { page: 100000, status: 'today', priority: 'high', scope: 'created', query: ' x '.repeat(100).trim().slice(0, 100) });
});

test('queue pagination preserves only allowed filters and safely encodes search', () => {
  const filters = queueFilters({ filtro: 'done', prioridade: 'low', q: 'A&B #1', salvo: '1' });
  const url = new URL(queueHref(filters, 3), 'https://example.invalid');
  assert.equal(url.pathname, '/operador/pendencias');
  assert.equal(url.searchParams.get('q'), 'A&B #1');
  assert.equal(url.searchParams.get('pagina'), '3');
  assert.equal(url.searchParams.get('filtro'), 'done');
  assert.equal(url.searchParams.has('salvo'), false);
  // A sealed CPF/CNPJ search travels as ref, never as q.
  const sealed = new URL(queueHref({ ...filters, query: '52998224725', ref: 'sealed-token' }), 'https://example.invalid');
  assert.equal(sealed.searchParams.get('ref'), 'sealed-token');
  assert.equal(sealed.searchParams.has('q'), false);
});
