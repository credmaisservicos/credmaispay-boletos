import test from 'node:test';
import assert from 'node:assert/strict';

test('decision input requires a human outcome, public reason, UUID and exact server snapshot', async () => {
  const { decisionInput } = await import('../src/lib/case-followup.mjs');
  const valid = { id: '12345678-1234-4234-8234-123456789012', outcome: 'proceed', reason: 'Conferido pelo financeiro', public_message: 'Proposta conferida. Aguarde formalização.', expected_total: '10001' };
  assert.deepEqual(decisionInput(valid), { ...valid, expected_total: 10001 });
  for (const changes of [{ id: '../other' }, { outcome: 'automatic' }, { reason: ' ' }, { public_message: '' }, { expected_total: '1.5' }, { expected_total: '-1' }, { expected_total: '9007199254740992' }]) assert.equal(decisionInput({ ...valid, ...changes }), null);
});

test('aftersales followup keeps notes private and publishes only an explicit optional message', async () => {
  const { followupInput } = await import('../src/lib/case-followup.mjs');
  const valid = { id: '12345678-1234-4234-8234-123456789012', request_key: '12345678-1234-4234-8234-123456789013', status: 'in_review', notes: 'Nota interna da conferência' };
  assert.deepEqual(followupInput(valid), { ...valid, public_message: null });
  assert.equal(followupInput({ ...valid, status: 'refund_paid' }), null);
  assert.equal(followupInput({ ...valid, notes: '' }), null);
  assert.equal(followupInput({ ...valid, public_message: 'a'.repeat(501) }), null);
});

test('focused old case remains available outside the first page without duplicating the list', async () => {
  const { caseFocusedItems } = await import('../src/lib/case-followup.mjs');
  const first = [{ id: 'first' }], old = { id: 'old-205' };
  assert.deepEqual(caseFocusedItems(first, old), [old, ...first]);
  assert.deepEqual(caseFocusedItems(first, first[0]), first);
  assert.deepEqual(caseFocusedItems(first, null), first);
});
