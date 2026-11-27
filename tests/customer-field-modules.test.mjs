import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { z } from 'zod';
import { loadTs } from './_ts-module.mjs';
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

const saleId = '01234567-1234-4123-8123-123456789012';
const money = loadTs('src/lib/ui/money.ts');
const link = ({ children, ...props }) => createElement('a', props, children);
const nothing = () => null;
const formatCents = (cents) => `BRL ${cents}`;

test('renegociação mostra o total e a distribuição que o banco retornou antes do envio', async () => {
  const fieldModules = await import(modulePath);
  const calls = [];
  const { default: Page } = loadTs('src/app/cliente/(app)/negociar/page.tsx', {
    'react/jsx-runtime': jsxRuntime,
    'next/link': { default: link },
    '@/lib/customer/session': {
      requireCustomerOverview: async () => ({ purchases: [{ sale_id: saleId, status: 'active', product: 'Compra QA', store: 'Loja QA' }] }),
      customerToken: async () => 'session-fixture',
      purchaseOutstandingCents: () => 10001,
      customerRpc: async (name, args) => {
        calls.push({ name, args });
        return { total_cents: 10001, entry_cents: 1000, installments: [3501, 3500, 2000], as_of: '2026-11-26' };
      },
    },
    '@/lib/ui/labels': { formatCents },
    '@/lib/ui/money': money,
    '@/lib/customer-field-modules.mjs': fieldModules,
    '@/app/actions/customer-field-modules': { sendRenegotiation: nothing },
    '@/components/pending-submit': { PendingSubmit: nothing },
    '../back-to-account': { BackToAccount: nothing },
    '../navigation.mjs': { paymentListHref: () => '/cliente/pagamentos' },
  });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({ entrada: '10,00', parcelas: '0', capacidade: '40,00' }) }));
  assert.match(html, /Custo total da proposta/);
  assert.match(html, /BRL 10001/);
  assert.match(html, /Parcela 1<\/span><strong[^>]*>BRL 3501/);
  assert.match(html, /Parcela 3<\/span><strong[^>]*>BRL 2000/);
  assert.match(html, /name="total" value="10001"/);
  assert.match(html, /name="count" value="3"/);
  assert.deepEqual(calls, [{ name: 'customer_renegotiation', args: { p_token: 'session-fixture', p_sale_id: saleId, p_entry: 1000, p_count: 0, p_capacity: 4000, p_submit: false } }]);
});

test('envio da renegociação exige sessão e revalida no banco o total apresentado', async () => {
  const calls = [];
  let session = null;
  const { sendRenegotiation } = loadTs('src/app/actions/customer-field-modules.ts', {
    'next/navigation': { redirect(path) { throw new Error(path); } },
    'next/cache': { revalidatePath: nothing },
    '@/lib/customer/session': {
      customerToken: async () => session,
      customerRpc: async (name, args) => { calls.push({ name, args }); return { error: 'changed' }; },
    },
    '@/lib/ui/money': money,
    '@/lib/customer-field-modules.mjs': await import(modulePath),
    zod: { z },
  });
  const form = new FormData();
  for (const [name, value] of Object.entries({ sale_id: saleId, entry: '10.00', count: '3', total: '10001', confirm: 'yes' })) form.set(name, value);
  await assert.rejects(sendRenegotiation(form), { message: '/cliente' });
  assert.equal(calls.length, 0);
  session = 'session-fixture';
  await assert.rejects(sendRenegotiation(form), { message: '/cliente/negociar?erro=changed' });
  assert.deepEqual(calls, [{ name: 'customer_renegotiation', args: { p_token: session, p_sale_id: saleId, p_entry: 1000, p_count: 3, p_capacity: 0, p_submit: true, p_expected_total: 10001 } }]);
});

test('Mais agrupa rotas para clientes, oculta grupos no cadastro e exige sessão', async () => {
  let overview = { name: 'Pessoa QA', cpf: '12300000000' };
  let referral = null;
  const { default: Page } = loadTs('src/app/cliente/(app)/mais/page.tsx', {
    'react/jsx-runtime': jsxRuntime,
    react: { Suspense: ({ children }) => children },
    'next/link': { default: link },
    'next/headers': { cookies: async () => new Map() },
    'lucide-react': new Proxy({}, { get: () => nothing }),
    '@/lib/customer/session': {
      requireCustomerOverview: async () => { if (!overview) throw new Error('sessão obrigatória'); return overview; },
      customerToken: async () => 'session-fixture',
      customerRpc: async () => referral,
    },
    '@/lib/ui/masks': { maskCpf: () => '***.***.***-00' },
    '@/components/theme-toggle': { ThemeToggle: nothing },
    '../font-size': { FontSize: nothing },
    '../notice-indicator': { NoticeIndicator: nothing },
    '../../install-app': { InstallApp: nothing },
  });
  const props = { searchParams: Promise.resolve({}) };
  const html = renderToStaticMarkup(await Page(props));
  assert.match(html, /Minha conta.*\/cliente\/documentos.*Ajuda.*\/cliente\/atendimento.*Ofertas e indicações.*\/cliente\/lojas/);
  assert.doesNotMatch(html, /12300000000|\/cliente\/indique/);
  referral = 'Benefício QA';
  assert.match(renderToStaticMarkup(await Page(props)), /Ofertas e indicações.*\/cliente\/indique.*Benefício QA/);
  overview = { ...overview, registration: { store: 'Loja QA' } };
  const registerHtml = renderToStaticMarkup(await Page(props));
  assert.match(registerHtml, /Cadastro na Loja QA/);
  assert.doesNotMatch(registerHtml, /Minha conta|Ofertas e indicações|\/cliente\/documentos/);
  overview = null;
  await assert.rejects(Page(props), /sessão obrigatória/);
});
