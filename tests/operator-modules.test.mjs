import assert from 'node:assert/strict';
import { existsSync } from "node:fs";
import test from 'node:test';
import ts from 'typescript';
import { readSource } from "./_source.mjs";
const path = new URL('../src/lib/operator-modules.ts', import.meta.url);
function load() {
  assert.ok(existsSync(path), 'operator module validation exists');
  const js = ts.transpileModule(readSource(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} }; new Function('module', 'exports', js)(module, module.exports); return module.exports;
}
test('monthly bounds reject impossible months and preserve leap days', () => {
  const { operatorMonthRange } = load();
  assert.deepEqual(operatorMonthRange('2024-02'), { from: '2024-02-01', to: '2024-02-29' });
  assert.deepEqual(operatorMonthRange('2026-12'), { from: '2026-12-01', to: '2026-12-31' });
  for (const month of ['2026-00', '2026-13', '0000-01', '2026-1', 'invalid']) assert.equal(operatorMonthRange(month), null);
});
test('costs subtract paid expenses and provider fees once, ignoring forecasts and cancelled expenses', () => {
  const { operatorCostTotals } = load();
  assert.deepEqual(operatorCostTotals(10001, 91, [{ amount_cents: 100, status: 'paid' }, { amount_cents: 1, status: 'planned' }, { amount_cents: 1000, status: 'cancelled' }]), { paid: 100, planned: 1, fees: 91, result: 9810 });
  assert.throws(() => operatorCostTotals(0, 1.5, []));
  assert.throws(() => operatorCostTotals(Number.MAX_SAFE_INTEGER, 0, [{ amount_cents: Number.MAX_SAFE_INTEGER, status: 'paid' }, { amount_cents: 1, status: 'paid' }]));
});
test('commercial returns reject impossible dates rather than normalizing them', () => {
  const { operatorValidDate } = load();
  assert.equal(operatorValidDate('2026-02-29'), false);
  assert.equal(operatorValidDate('2024-02-29'), true);
  assert.equal(operatorValidDate('2026-11-09'), true);
});
test('prospect board moves one stage at a time and stops at the ends', () => {
  const { prospectStep } = load();
  assert.equal(prospectStep('new', 1), 'contacted');
  assert.equal(prospectStep('negotiating', 1), 'forwarded');
  assert.equal(prospectStep('forwarded', 1), null);
  assert.equal(prospectStep('new', -1), null);
  assert.equal(prospectStep('contacted', -1), 'new');
  assert.equal(prospectStep('closed', 1), null);
});
test('prospect return is postponed only by the allowed days from a valid date', () => {
  const { prospectSnoozeDate } = load();
  assert.equal(prospectSnoozeDate('2026-11-12', 3), '2026-11-15');
  assert.equal(prospectSnoozeDate('2026-12-30', 3), '2027-01-02');
  assert.equal(prospectSnoozeDate('2026-11-12', 2), null);
  assert.equal(prospectSnoozeDate('2026-02-30', 1), null);
});
