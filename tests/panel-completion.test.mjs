import test from 'node:test';
import assert from 'node:assert/strict';
import { previousFieldMonth, monthlyChange, compareFieldResults } from '../src/lib/panel-completion.mjs';

test('comparação respeita janeiro e não divide por zero', () => {
  assert.equal(previousFieldMonth('2026-01'), '2025-12');
  assert.deepEqual(monthlyChange(5, 0), { difference: 5, percent: null });
  assert.deepEqual(monthlyChange(0, 5), { difference: -5, percent: -100 });
  assert.deepEqual(monthlyChange(15, 10), { difference: 5, percent: 50 });
});
test('união por identidade preserva vendedor do mês anterior e ausência explícita', () => {
  const rows = compareFieldResults([{seller_id:'a',name:'Atual',sales:3}], [{seller_id:'b',name:'Anterior',sales:2}]);
  assert.equal(rows.length,2);
  assert.equal(rows.find(x=>x.seller_id==='a').previous,null);
  assert.equal(rows.find(x=>x.seller_id==='b').current,null);
});
