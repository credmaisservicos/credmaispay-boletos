import test from 'node:test';
import assert from 'node:assert/strict';
import { agendaFilters, agendaHref, agendaSourceHref, agendaPeriodLabel } from '../src/lib/store/agenda.mjs';

test('agenda normalizes filters and preserves them in pagination/export', () => {
  const filters = agendaFilters({ pagina: '9', busca: '  cadeira  ', tipo: 'interest', periodo: 'undated' });
  assert.deepEqual(filters, { page: 9, query: 'cadeira', kind: 'interest', period: 'undated' });
  assert.equal(agendaHref(filters, 10), '/loja/agenda?busca=cadeira&tipo=interest&periodo=undated&pagina=10');
  assert.equal(agendaHref(filters, 1, true), '/loja/exportar-modulos?modulo=agenda&busca=cadeira&tipo=interest&periodo=undated');
  assert.deepEqual(agendaFilters({ pagina: '-1', tipo: 'constructor', periodo: ['today'], busca: ['secret'] }), { page: 1, query: '', kind: '', period: 'open' });
});

test('agenda native links require an allowed source and valid UUID', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  assert.equal(agendaSourceHref({ kind: 'quotation_contact', source_id: id }), `/loja/orcamentos?editar=${id}#formulario`);
  assert.equal(agendaSourceHref({ kind: 'interest', source_id: id, customer_id: id }), `/loja/orcamentos?interesse=${id}#formulario`);
  assert.equal(agendaSourceHref({ kind: 'interest', source_id: id, customer_id: null }), '/loja/clientes/novo');
  assert.equal(agendaSourceHref({ kind: 'aftersale', source_id: id, sale_id: id }), `/loja/pos-venda?venda=${id}#registrar`);
  assert.equal(agendaSourceHref({ kind: 'javascript:alert(1)', source_id: id }), null);
  assert.equal(agendaSourceHref({ kind: 'interest', source_id: '../../admin' }), null);
  assert.equal(agendaSourceHref({ kind: 'aftersale', source_id: id, sale_id: '?x=1' }), null);
});

test('agenda dates remain plain Brasilia calendar dates, including no date', () => {
  assert.equal(agendaPeriodLabel(null, '2026-11-09'), 'Sem data');
  assert.equal(agendaPeriodLabel('2026-11-08', '2026-11-09'), 'Atrasado');
  assert.equal(agendaPeriodLabel('2026-11-09', '2026-11-09'), 'Hoje');
  assert.equal(agendaPeriodLabel('2026-11-10', '2026-11-09'), 'Próximo');
});
