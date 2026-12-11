import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { createElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadTs } from './_ts-module.mjs';

const id = '11111111-1111-4111-8111-111111111111';
const interest = '22222222-2222-4222-8222-222222222222';
const quote = {
  description: 'Produto QA', amount_cents: 125001, entry_cents: 7500, installment_count: 4, payment_frequency: 'fortnightly',
  valid_until: '2026-12-02', stage: 'open', interest_id: interest, cpf: 'CPF_QA', phone: 'TELEFONE_QA', buyer_company: { cnpj: 'CNPJ_QA' },
};
const labels = { formatCents: cents => `BRL ${cents}`, formatDay: date => date, todayInBrazil: () => '2026-11-26' };
const paymentTerms = loadTs('src/lib/billing/payment-terms.ts');
const sharing = loadTs('src/lib/store/quotation-sharing.ts', { '@/lib/billing/payment-terms': paymentTerms, '@/lib/ui/labels': labels });

test('texto de orçamento conserva condições do registro e deixa identificação e contato fora da cópia', () => {
  const { quotationShareLines, quotationShareable } = sharing;
  const message = quotationShareLines('Unidade QA', quote).join('\n');
  assert.match(message, /Unidade QA/);
  assert.match(message, /Produto QA/);
  assert.match(message, /BRL 125001/);
  assert.match(message, /BRL 7500/);
  assert.match(message, /4 parcelas.*Quinzenal/);
  assert.match(message, /2026-12-02/);
  assert.match(message, /análise de crédito/);
  assert.doesNotMatch(message, /CPF_QA|TELEFONE_QA|CNPJ_QA/);
  assert.equal(quotationShareable({ ...quote, valid_until: '2026-11-26' }, '2026-11-26'), true);
  assert.equal(quotationShareable({ ...quote, valid_until: '2026-11-25' }, '2026-11-26'), false);
  assert.equal(quotationShareable({ ...quote, stage: 'converted' }, '2026-11-26'), false);
});

test('PDF revalida unidade, validade e interesse sem enviar mensagem', async () => {
  const reads = [];
  const rpcs = [];
  let membership = null;
  let currentQuote = quote;
  let interestStatus = 'quoted';
  let blocked = false;
  let needsChoice = false;
  const client = {
    from(table) {
      const filters = {};
      const query = { select(columns) { reads.push({ table, columns, filters }); return this; }, eq(column, value) { filters[column] = value; return this; },
        async maybeSingle() { return { data: table === 'stores' ? { name: 'Unidade QA', active: true } : currentQuote, error: null }; },
      };
      return query;
    },
    async rpc(name, args) {
      rpcs.push({ name, args });
      return name === 'store_billing_block' ? { data: blocked, error: null }
        : { data: { items: [{ id: interest, stage: interestStatus }] }, error: null };
    },
  };
  const { GET } = loadTs('src/app/loja/orcamentos/[id]/pdf/route.ts', {
    zod: { z }, '@/lib/auth/access': { getAccessContext: async () => ({ membership, client, unit: { needsChoice } }) },
    '@/lib/store/permissions': { storeCan: () => true }, '@/lib/store/quotation-sharing': sharing, '@/lib/ui/labels': labels,
    '@/lib/pdf': loadTs('src/lib/pdf.ts'),
  });
  const get = (value = id) => GET(new Request(`https://example.invalid/loja/orcamentos/${value}/pdf`), { params: Promise.resolve({ id: value }) });
  assert.equal((await get()).status, 403);
  assert.deepEqual(reads, []);
  membership = { role: 'store_staff', active: true, store_id: 'unit-qa' };
  needsChoice = true;
  assert.equal((await get()).status, 403);
  assert.deepEqual(reads, []);
  needsChoice = false;
  assert.equal((await get('wrong')).status, 404);
  blocked = true;
  assert.equal((await get()).status, 403);
  blocked = false;
  assert.equal((await get()).status, 200);
  assert.deepEqual(reads.find(row => row.table === 'store_quotations').filters, { store_id: 'unit-qa', id });
  assert.match(reads.find(row => row.table === 'store_quotations').columns, /amount_cents/);
  assert.doesNotMatch(reads.find(row => row.table === 'store_quotations').columns, /cpf|phone|buyer_company|customer_id/);
  assert.deepEqual(rpcs.find(row => row.name === 'store_interests_page').args, { p_id: interest });
  const response = await get();
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('cache-control'), /no-store/);
  const pdf = Buffer.from(await response.arrayBuffer()).toString('latin1');
  assert.match(pdf, /Produto QA/);
  assert.doesNotMatch(pdf, /CPF_QA|TELEFONE_QA|CNPJ_QA/);
  interestStatus = 'cancelled';
  assert.equal((await get()).status, 404);
  currentQuote = { ...quote, interest_id: null, stage: 'closed' };
  assert.equal((await get()).status, 404);
  currentQuote = null;
  assert.equal((await get()).status, 404);
});

test('lista oferece cópia e PDF só para orçamento que pode ser compartilhado', async () => {
  const nothing = () => null;
  const quotes = [
    { ...quote, id, cancelled_interest: false },
    { ...quote, id: interest, cancelled_interest: true, description: 'Interesse cancelado QA' },
    { ...quote, id: 'expired', valid_until: '2026-11-25', description: 'Expirado QA' },
  ];
  const query = { select() { return this; }, eq() { return this; }, is() { return this; }, ilike() { return this; }, order() { return this; }, async limit() { return { data: [] }; } };
  const { default: Page } = loadTs('src/app/loja/orcamentos/page.tsx', {
    'react/jsx-runtime': jsxRuntime, 'next/link': { default: 'a' }, 'lucide-react': { Plus: nothing },
    '@/components/chronicle/page-header': loadTs('src/components/chronicle/page-header.tsx', { 'react/jsx-runtime': jsxRuntime }),
    '@/components/action-menu': { ActionMenu: ({ children }) => createElement('dialog', null, children) },
    '@/components/module-export-link': { ModuleExportLink: nothing }, '@/components/commercial-reporting-filters': { CommercialPagination: nothing }, './quotation-filters': { QuotationFilters: nothing },
    '@/components/commercial-alerts': { StoreCommercialAlerts: nothing },
    '@/components/store/store-toast': { StoreToast: nothing }, '@/components/store/store-crumb': { StoreCrumb: nothing },
    '@/components/ui': { ErrorNote: nothing }, '@/components/pending-submit': { PendingSubmit: nothing }, '@/components/store-draft-forms': { StoreQuotationForm: nothing },
    '@/components/copy-button': { CopyButton: ({ label, value }) => createElement('button', { 'data-copy': value }, label) },
    '@/app/actions/store-modules': { convertStoreQuotation: nothing, closeStoreQuotation: nothing },
    '@/lib/store/permissions': { storeCan: () => true }, '@/lib/store/quotation-sharing': sharing,
    '@/lib/store-modules': loadTs('src/lib/store-modules.ts'), '@/lib/commercial-reporting': loadTs('src/lib/commercial-reporting.ts'), '@/lib/ui/labels': labels,
    '@/lib/store/context': { requireStoreCan: async () => ({ storeId: 'unit-qa', storeName: 'Unidade QA', user: { id }, membership: {}, client: {
      from: () => query, rpc: async (name) => ({ data: name === 'my_max_installments' ? 12 : { total: name === 'store_quotations_page' ? quotes.length : 0, items: name === 'store_quotations_page' ? quotes : [] } }),
    } }) },
  });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  assert.equal((html.match(/Copiar texto para WhatsApp/g) ?? []).length, 1);
  assert.equal((html.match(/Baixar orçamento em PDF/g) ?? []).length, 1);
  assert.match(html, new RegExp(`/loja/orcamentos/${id}/pdf\\?unidade=unit-qa`));
  assert.match(html, /data-copy="Orçamento · Unidade QA/);
  assert.doesNotMatch(html, /CPF_QA|TELEFONE_QA|CNPJ_QA/);
});
