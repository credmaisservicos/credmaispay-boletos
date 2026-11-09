import assert from 'node:assert/strict';
import test from 'node:test';
import { customerTimelineHref, customerTimelineKind } from '../src/lib/customer/timeline.mjs';

test('timeline only accepts its public filter kinds', () => {
  for (const kind of ['', 'interesse', 'atendimento', 'renegociacao', 'pos_venda']) assert.equal(customerTimelineKind(kind), kind);
  for (const kind of [undefined, ['interesse'], 'audit', 'toString']) assert.equal(customerTimelineKind(kind), '');
});

test('timeline uses native destinations without claiming unsupported item focus', () => {
  const id = 'b163218a-312d-433e-a336-992b3cf376b1';
  assert.equal(customerTimelineHref({ kind: 'pos_venda', source_id: id }), `/cliente/pos-venda?evento=${id}#caso-${id}`);
  assert.equal(customerTimelineHref({ kind: 'renegociacao', source_id: id }), '/cliente/atendimento');
  assert.equal(customerTimelineHref({ kind: 'atendimento', source_id: id }), '/cliente/atendimento');
  assert.equal(customerTimelineHref({ kind: 'interesse', source_id: id }), '/cliente/oportunidades');
  assert.equal(customerTimelineHref({ kind: 'pos_venda', source_id: 'https://evil.invalid' }), '/cliente/pos-venda');
  assert.equal(customerTimelineHref({ kind: 'unknown', source_id: id }), null);
});
