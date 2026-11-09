import test from 'node:test';
import assert from 'node:assert/strict';
import { goalProgress, fieldGoalMonth } from '../src/lib/field-goal-results.mjs';

test('meta zero não divide por zero nem oculta realizado', () => {
  assert.deepEqual(goalProgress(3, 0), { percent: null, remaining: 0, excess: 3 });
});
test('meta ultrapassada preserva percentual e excedente', () => {
  assert.deepEqual(goalProgress(5, 2), { percent: 250, remaining: 0, excess: 3 });
  assert.deepEqual(goalProgress(1, 4), { percent: 25, remaining: 3, excess: 0 });
});
test('mês padrão usa Brasília e intervalo permitido pelo banco', () => {
  assert.equal(fieldGoalMonth(undefined, new Date('2026-07-01T02:59:59Z')), '2026-06');
  assert.equal(fieldGoalMonth('2019-01', new Date('2026-07-01T03:00:00Z')), '2026-07');
  assert.equal(fieldGoalMonth('2026-02', new Date('2026-07-01T03:00:00Z')), '2026-02');
});
