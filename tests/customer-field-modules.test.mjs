import test from 'node:test';
import assert from 'node:assert/strict';
const modulePath = '../src/lib/customer-field-modules.mjs';
test('renegotiation preserves every cent and respects monthly capacity', async () => {
  const { renegotiationPlan } = await import(modulePath);
  assert.deepEqual(renegotiationPlan(10001, 1000, 3, 0), { total_cents: 10001, entry_cents: 1000, installments: [3001,3000,3000] });
  assert.deepEqual(renegotiationPlan(10001, 0, 0, 3000).installments, [2501,2500,2500,2500]);
});
test('rejects debt, entry and term outside allowed bounds', async () => {
  const { renegotiationPlan } = await import(modulePath);
  for (const args of [[0,0,1,0],[100,101,1,0],[100,-1,1,0],[100,0,49,0],[100,0,3,30],[100,0,0,1],[100.1,0,1,0]]) assert.equal(renegotiationPlan(...args), null);
});
test('monthly period rejects impossible months and values', async () => {
  const { validMonth, boundedInteger } = await import(modulePath);
  assert.equal(validMonth('2026-11'), true);
  for (const value of ['2026-13','2026-00','26-11','2026-11-01']) assert.equal(validMonth(value), false);
  assert.equal(boundedInteger('12',0,100),12);
  assert.equal(boundedInteger('1.5',0,100),null);
  assert.equal(boundedInteger('-1',0,100),null);
});
