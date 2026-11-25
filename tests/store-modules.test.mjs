import assert from 'node:assert/strict';
import test from 'node:test';
import { validateStoreTerms, validModuleDate, validateInterestContact, AFTERSALE_KINDS, nextOpticalStage } from '../src/lib/store-modules.ts';

const terms = { amountCents: 100001, entryCents: 1, count: 12, frequency: 'monthly', validUntil: '2026-11-30', nextContact: '', today: '2026-11-09' };
test('quotation accepts integer cents and valid current terms', () => {
  assert.equal(validateStoreTerms(terms), null);
  assert.equal(validateStoreTerms({ ...terms, entryCents: 100001 }), 'terms');
  for (const amountCents of [-1, 0, 1.5, Number.NaN, 100000000000]) assert.equal(validateStoreTerms({ ...terms, amountCents }), 'terms');
});
test('quotation rejects expired dates, malformed dates, excessive installments and frequencies', () => {
  assert.equal(validModuleDate('2026-02-30'), false);
  assert.equal(validModuleDate('2028-02-29'), true);
  for (const validUntil of ['2026-11-08', 'no', '2026-02-30']) assert.equal(validateStoreTerms({ ...terms, validUntil }), 'date');
  for (const count of [0, 49, 1.5]) assert.equal(validateStoreTerms({ ...terms, count }), 'terms');
  assert.equal(validateStoreTerms({ ...terms, frequency: 'daily' }), 'terms');
  assert.equal(validateStoreTerms({ ...terms, nextContact: '2026-11-08' }), 'date');
});
test('aftersales events are operational states only', () => {
  assert.deepEqual(Object.keys(AFTERSALE_KINDS), ['sent_to_lab', 'ready_for_pickup', 'picked_up', 'delivery_scheduled', 'delivered', 'exchange_requested', 'return_requested', 'in_review', 'resolved']);
});
test('an existing common event cannot reopen the optical lab workflow', () => {
  assert.equal(nextOpticalStage(undefined), 'sent_to_lab');
  assert.equal(nextOpticalStage('sent_to_lab'), 'ready_for_pickup');
  assert.equal(nextOpticalStage('ready_for_pickup'), 'picked_up');
  for (const latest of ['picked_up', 'delivered', 'resolved', 'exchange_requested']) {
    assert.equal(nextOpticalStage(latest), null);
  }
});
test('customer contact is shared only with explicit consent and valid minimal contact', () => {
  assert.equal(validateInterestContact('Ana', '11999990000', true), true);
  assert.equal(validateInterestContact('Ana', '11999990000', false), false);
  assert.equal(validateInterestContact('A', '11999990000', true), false);
  assert.equal(validateInterestContact('Ana', '+5511999990000', true), false);
  assert.equal(validateInterestContact('Ana', '', true), false);
});
