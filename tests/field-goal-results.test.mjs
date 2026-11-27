import test from 'node:test';
import assert from 'node:assert/strict';
import { goalProgress, fieldGoalMonth } from '../src/lib/field-goal-results.mjs';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadTs } from './_ts-module.mjs';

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

test('metas mostram realizado em reais e distinguem teto zero de uma carteira sem base', async () => {
  const nothing = () => null;
  const seller = { seller_id: 'seller-qa', name: 'Vendedor QA', actual_visits: 0, visits: 0, actual_opportunities: 0, opportunities: 0, actual_conversions: 0, conversions: 0, overdue: 0, proposals: 2, sales: 2, sales_cents: 20000, sales_target_cents: 30000, max_delinquency_bps: 0 };
  let item = { ...seller, due_installments: 2, overdue_installments: 1, delinquency_bps: 5000 };
  const { default: Page } = loadTs('src/app/rua/metas/page.tsx', {
    'react/jsx-runtime': jsxRuntime, 'next/link': { default: 'a' },
    '@/components/modal-action': { ModalAction: nothing },
    '@/components/field-month-comparison': { FieldMonthComparison: nothing },
    '@/lib/field-goal-results-data': { loadFieldGoalResults: async () => ({ month: '2026-06', previousMonth: '2026-05', previousResults: null, results: { me: { id: 'seller-qa', kind: 'seller' }, members: [], items: [item] } }) },
    '@/lib/field-goal-results.mjs': { goalProgress },
    '@/lib/ui/labels': { formatCents: cents => `BRL ${cents}` },
    '../field-forms': { FieldGoalForm: nothing },
    '../oportunidades/customer-field-modules-ui': { FieldModuleFeedback: nothing },
    '../field-nav': { FieldEarningsNav: nothing },
  });
  const render = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  const html = await render();
  assert.match(html, /BRL 20000 \/ BRL 30000/);
  assert.match(html, /Faltam BRL 10000/);
  assert.match(html, /1 de 2 parcelas vencidas seguem em aberto/);
  assert.match(html, /Teto de 0% · Acima da meta/);
  assert.doesNotMatch(html, /Definir metas/);
  item = { ...seller, due_installments: 0, overdue_installments: 0, delinquency_bps: null };
  const withoutBasis = await render();
  assert.match(withoutBasis, /Sem base/);
  assert.doesNotMatch(withoutBasis, /Acima da meta|Dentro da meta/);
});
