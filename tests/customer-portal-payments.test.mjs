import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { loadTs } from './_ts-module.mjs';
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const token = 'a'.repeat(43);
const ID = '11111111-1111-4111-8111-111111111111';
function load(path, imports) {
  const output = ts.transpileModule(readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => imports[name] ?? ((name.startsWith('@/') || name.startsWith('./')) ? new Proxy({}, { get: () => () => null }) : require(name)) });
  return module.exports;
}
function route(result = { ok: true, pix: { copyPaste: 'TEST VALUE', expiresAt: '2027-01-01', amountCents: 10000 } }) {
  const calls = [];
  const issue = kind => async (...args) => { calls.push({ kind, args }); return result; };
  const POST = load('app/c/[token]/pix/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200, headers: init?.headers }) } },
    '@/lib/bank/installment-charge': { issuePortalInstallmentPix: issue('installment'), issuePortalAgreementPix: issue('agreement') },
    '@/lib/http/bounded-body': loadTs('src/lib/http/bounded-body.ts'),
  }).POST;
  const request = body => new Request('https://portal.example.invalid/c/fixture/pix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
  return { calls, post: async (requestLike, context) => POST(request(JSON.stringify(await requestLike.json())), context),
    postRaw: (body) => POST(request(body), { params: Promise.resolve({ token }) }) };
}
test('large Pix payload stops before bank calls', async () => {
  const h = route();
  const response = await h.postRaw(JSON.stringify({ number: 1, padding: 'x'.repeat(4200) }));
  assert.equal(response.status, 413);
  assert.equal(h.calls.length, 0);
});
test('rota /c usa apenas token e número no acordo, ignorando UUID e valor do navegador', async () => {
  const h = route();
  const response = await h.post({ json: async () => ({ number: 3, agreement: true, sale_id: ID, amount_cents: 1 }) }, { params: Promise.resolve({ token }) });
  assert.equal(response.status, 200);
  assert.equal(h.calls[0].kind, 'agreement');
  assert.deepEqual(h.calls[0].args, [token, 3]);
  assert.equal(response.headers['Cache-Control'], 'no-store');
});
test('rota /c mantém parcela comum e bloqueia token/número inválidos antes de emitir', async () => {
  const h = route();
  await h.post({ json: async () => ({ number: 2 }) }, { params: Promise.resolve({ token }) });
  assert.equal(h.calls[0].kind, 'installment');
  for (const [link, number] of [['bad', 2], [token, 0], [token, 361], [token, 1.5]]) {
    assert.equal((await h.post({ json: async () => ({ number, agreement: true }) }, { params: Promise.resolve({ token: link }) })).status, 400);
  }
  assert.equal(h.calls.length, 1);
});
test('rota /c preserva respostas de dívida inexistente, boleto existente e provedor indisponível', async () => {
  for (const [reason, expected] of [['not_found', 404], ['has_boleto', 409], ['not_configured', 503], ['failed', 503]]) {
    const h = route({ ok: false, reason });
    const response = await h.post({ json: async () => ({ number: 1, agreement: true }) }, { params: Promise.resolve({ token }) });
    assert.equal(response.status, expected);
    assert.equal(response.body.error, reason);
  }
});
test('acordo do portal consulta resolver por token antes de tocar cliente privilegiado e reutiliza Pix existente', async () => {
  const calls = [];
  let target = null;
  let privileged = 0;
  const existing = { copyPaste: 'TEST EXISTING', expiresAt: '2027-01-01', amountCents: 12345 };
  const helper = load('lib/bank/installment-charge.ts', {
    'server-only': {},
    '@/lib/customer/session': { customerRpc: async (name, args) => { calls.push({ name, args }); return target; } },
    '@/lib/supabase/admin': { createSupabaseAdminClient: () => { privileged++; return { rpc: async (name, args) => { calls.push({ name, args }); return { data: existing, error: null }; } }; } },
    '@/lib/bank/asaas': { getBankConfig: () => { throw new Error('reutilização não precisa emitir'); }, createPixCharge: () => { throw new Error('não emitir'); } },
    '@/lib/logger': { logger: { warn() {}, error() {} } },
  });
  assert.equal((await helper.issuePortalAgreementPix(token, 1)).reason, 'not_found');
  assert.equal(privileged, 0);
  target = [{ agreement_installment_id: ID, amount_cents: 12345, protocol: 'QA', payer_name: 'Cliente', payer_cpf: '00000000000', payer_email: null, charge_id: null }];
  assert.equal((await helper.issuePortalAgreementPix(token, 1)).pix, existing);
  assert.equal(calls[0].name, 'portal_agreement_pix_target');
  assert.deepEqual({ ...calls[0].args }, { p_token: token, p_number: 1 });
  assert.equal(calls.at(-1).name, 'complete_installment_pix');
  assert.deepEqual({ ...calls.at(-1).args }, { p_kind: 'agreement_installment', p_id: ID });
});
test('store_pix entry is not a customer balance item', () => {
  const { openItems } = load('lib/customer/session.ts', { 'server-only': {}, react: { cache: fn => fn } });
  const purchase = { sale_id: ID, status: 'active', created_at: '2026-11-10T12:00:00Z', entry_cents: 5000, entry_status: 'pending', entry_charge_method: 'store_pix', entry_pix: 'STORE PIX', installments: [] };
  assert.deepEqual(openItems({ today: '2026-11-10', purchases: [purchase] }), []);
});
test('entry is payable in the customer app only after contract acceptance', () => {
  const { openItems } = load('lib/customer/session.ts', { 'server-only': {}, react: { cache: fn => fn } });
  for (const [method, pix] of [['customer_pix', 'CUSTOMER PIX'], ['card', 'https://asaas.example/pay']]) {
    const base = { sale_id: ID, status: 'active', created_at: '2026-11-10T12:00:00Z', entry_cents: 5000, entry_status: 'pending', entry_charge_method: method, entry_pix: pix, installments: [] };
    assert.deepEqual(openItems({ today: '2026-11-10', purchases: [{ ...base, contract: { status: 'pending' } }] }), []);
    const [entry] = openItems({ today: '2026-11-10', purchases: [{ ...base, contract: { status: 'accepted' } }] });
    assert.equal(entry.label, 'Entrada');
    assert.equal(entry.pix, pix);
  }
});
test('sale completion waits for consent and both customer payment targets redact pending-contract entry codes', () => {
  const migration = readFileSync(new URL('../supabase/migrations/202611220240_entry_contract_consent.sql', import.meta.url), 'utf8');
  const applications = readSource(new URL('../src/app/actions/applications.ts', import.meta.url));
  const completion = applications.match(/export async function completeSale[\s\S]*?(?=export async function retryNotification)/)?.[0];
  assert.ok(completion);
  assert.doesNotMatch(completion, /issueEntryCharge/);
  assert.doesNotMatch(completion, /sendWelcome|sendSaleLinks|create_portal_link/);
  assert.match(migration, /reserve_entry_payment[\s\S]*?sale_contracts c[\s\S]*?status='accepted'/);
  assert.match(migration, /customer_overview_before_entry_contract_consent/);
  assert.match(migration, /portal_view_before_entry_contract_consent/);
  assert.match(migration, /jsonb_set\([^\n]*'\{entry_pix\}'/);
  const portal = readSource(new URL('../src/app/c/[token]/page.tsx', import.meta.url));
  assert.match(portal, /contractAllowsPayments = data\.contract_payment_allowed === true/);
  assert.match(portal, /!canPay/);
  assert.match(portal, /Aceite o contrato acima para liberar o pagamento da entrada/);
});
test('customer RPC payloads hide the store-owned entry charge', () => {
  const migration = readFileSync(new URL('../supabase/migrations/202611160200_customer_entry_method.sql', import.meta.url), 'utf8');
  assert.equal((migration.match(/'entry_pix', case when/g) ?? []).length, 2);
  assert.equal((migration.match(/coalesce\((?:s|v_sale)\.entry_charge_method, 'customer_pix'\) in \('customer_pix', 'card'\)/g) ?? []).length, 3);
});
const noComponent = () => null;
const paymentReceipt = {
  item_id: ID, kind: 'parcela', number: 1, is_entry: false, paid_amount_cents: 12345, paid_at: '2026-11-26T13:45:00Z',
};
const receiptLookup = (...receipts) => ({ status: 'ok', data: { status: 'ok', receipts } });
const receiptLabels = { formatCents: cents => `BRL ${cents}`, formatDateTime: date => date };

async function payPage(data, receiptResult, link = token) {
  const calls = [];
  const { default: PayLinkPage } = load('app/pagar/[token]/page.tsx', {
    'next/image': { default: noComponent },
    'next/server': { connection: async () => {} },
    '@/components/ui': { ErrorNote: ({ children }) => React.createElement('p', null, children) },
    '@/lib/bank/asaas': { getBankConfig: () => null },
    '@/lib/customer/payment-link-receipts': loadTs('src/lib/customer/payment-link-receipts.ts'),
    '@/lib/ui/labels': receiptLabels,
    '@/lib/supabase/public-rpc-view': { readPublicRpc: async (name, args) => {
      calls.push({ name, args });
      return name === 'pay_link_view' ? { status: 'ok', data } : receiptResult;
    } },
  });
  return { html: renderToStaticMarkup(await PayLinkPage({ params: Promise.resolve({ token: link }) })), calls };
}

test('link de pagamento permite baixar o recibo confirmado e aponta a via completa para o app', async () => {
  const base = { store_name: 'Loja QA', protocol: 'QA', installments: [], agreement_installments: [], open_cents: 0, payment_paused: false };
  const paid = await payPage(base, receiptLookup(paymentReceipt));
  assert.match(paid.html, /Recibos de pagamentos confirmados/);
  assert.ok(paid.html.includes(`/pagar/${token}/recibo?item=${ID}&amp;tipo=parcela`));
  assert.match(paid.html, /href="\/cliente\/documentos"/);
  assert.doesNotMatch((await payPage(base, receiptLookup())).html, /Baixar recibo/);
  assert.match((await payPage(base, { status: 'unavailable' })).html, /Não foi possível consultar os recibos/);
  assert.match((await payPage(null, { status: 'ok', data: { status: 'expired' } })).html, /Link de pagamento expirado/);
  assert.equal((await payPage(null, receiptLookup(paymentReceipt), 'short')).calls.length, 0);
});

test('via pública gera PDF mínimo para o item exato e diferencia expiração e falha de leitura', async () => {
  const calls = [];
  let result = receiptLookup({ ...paymentReceipt, cpf: 'CPF_FIXTURE', customer_name: 'NOME_FIXTURE', bank: 'BANCO_FIXTURE' });
  const { GET } = loadTs('src/app/pagar/[token]/recibo/route.ts', {
    zod: require('zod'),
    '@/lib/customer/payment-link-receipts': loadTs('src/lib/customer/payment-link-receipts.ts'),
    '@/lib/pdf': loadTs('src/lib/pdf.ts'),
    '@/lib/ui/labels': receiptLabels,
    '@/lib/supabase/public-rpc-view': { readPublicRpc: async (name, args) => { calls.push({ name, args }); return result; } },
  });
  const get = (item = ID, kind = 'parcela', link = token) => GET(new Request(`https://portal.example.invalid/pagar/${link}/recibo?item=${item}&tipo=${kind}`), { params: Promise.resolve({ token: link }) });
  const response = await get();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const pdf = Buffer.from(await response.arrayBuffer()).toString('latin1');
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /Parcela 1/);
  assert.match(pdf, /BRL 12345/);
  assert.doesNotMatch(pdf, /CPF_FIXTURE|NOME_FIXTURE|BANCO_FIXTURE/);
  assert.deepEqual(calls[0], { name: 'pay_link_receipts', args: { p_token: token, p_item_id: ID, p_kind: 'parcela' } });
  assert.equal((await get('invalid-uuid')).status, 404);
  assert.equal((await get(ID, 'entrada')).status, 404);
  assert.equal((await get(ID, 'parcela', 'short')).status, 404);
  assert.equal(calls.length, 1);
  result = receiptLookup({ ...paymentReceipt, item_id: '12345678-1234-4123-8123-123456789999' });
  assert.equal((await get()).status, 404);
  result = receiptLookup();
  assert.equal((await get()).status, 404);
  result = { status: 'ok', data: { status: 'expired' } };
  assert.equal((await get()).status, 410);
  result = { status: 'unavailable' };
  assert.equal((await get()).status, 503);
});

test('PDF completo continua sujeito à sessão nativa do cliente', async () => {
  const { GET } = loadTs('src/app/api/cliente/documento/route.ts', {
    '@/lib/customer/session': { customerToken: async () => null, loadCustomerOverview: async () => null },
    '@/lib/pdf': { textPdf: () => { throw new Error('sem sessão'); } },
  });
  assert.equal((await GET(new Request(`https://portal.example.invalid/api/cliente/documento?tipo=recibo&compra=${ID}&parcela=1&token=${token}`))).status, 401);
});

test('PayCard esconde Pix por flag do banco mesmo sem URL e conserva boleto disponível', () => {
  const { PayCard } = load('app/cliente/(app)/pay-card.tsx', {
    '@/lib/bank/asaas': { getBankConfig: () => ({}) },
    './installment-pix': { InstallmentPix: () => React.createElement('button', null, 'PIX ACTION') },
    './format': { money: n => String(n), dayLong: day => day },
    './barcode': { barcodeFromLine: () => null, BoletoBarcode: noComponent },
  });
  const props = { title: 'Parcela 1', due_on: '2026-12-01', amount_cents: 10000, state: 'open', pixFor: { saleId: ID, number: 1 } };
  assert.match(renderToStaticMarkup(PayCard(props)), /PIX ACTION/);
  assert.doesNotMatch(renderToStaticMarkup(PayCard({ ...props, has_boleto_charge: true })), /PIX ACTION/);
  assert.match(renderToStaticMarkup(PayCard({ ...props, has_boleto_charge: true, boleto_url: 'https://example.test/boleto' })), /Abrir boleto/);
});
test('mapeamento do app mantém a flag independente da URL e da linha do boleto', () => {
  const { openItems } = load('lib/customer/session.ts', { 'server-only': {}, react: { cache: fn => fn } });
  const overview = { today: '2026-11-10', purchases: [{ sale_id: ID, status: 'active', contract_payment_allowed: true, entry_cents: 0, installment_count: 1, installments: [{ number: 1, due_on: '2026-12-01', amount_cents: 10000, status: 'issued', has_boleto_charge: true, boleto_url: null, digitable_line: null }] }] };
  const [item] = openItems(overview);
  assert.equal(item.has_boleto_charge, true);
  assert.equal(item.boleto_url, null);
  assert.equal(item.digitable_line, null);
});
test('portais mantêm dados e autorização existentes ao acrescentar flag de boleto', () => {
  const migration = readFileSync(new URL('../supabase/migrations/202611100146_customer_portal_payments.sql', import.meta.url), 'utf8');
  const extract = (source, name) => source.replace(/\r\n/g, '\n').match(new RegExp(`create or replace function public\\.${name}\\(p_token text\\)[\\s\\S]*?\\$\\$;`, 'i'))?.[0];
  for (const [name, baseline] of [['customer_overview', '202611050104_customer_overview_payload.sql'], ['portal_view', '202611040087_customer_wave.sql']]) {
    const before = extract(readFileSync(new URL(`../supabase/migrations/${baseline}`, import.meta.url), 'utf8'), name);
    const after = extract(migration, name);
    assert.ok(after);
    assert.equal(after.replace(/^\s*'has_boleto_charge', \(i\.provider_charge_id is not null and i\.pix_copy_paste is null\),\r?\n/gm, ''), before);
  }
  assert.match(migration, /create function public\.portal_agreement_pix_target\(p_token text, p_number integer\)/);
  assert.match(migration, /revoke all on function public\.portal_agreement_pix_target\(text, integer\) from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.portal_agreement_pix_target\(text, integer\) to anon, authenticated/);
});

test('customer portal hides every payment method while a payment proof is under review', () => {
  const page = readSource(new URL('../src/app/c/[token]/page.tsx', import.meta.url));
  assert.match(page, /payment_review_pending/);
  assert.match(page, /payment_update_pending/);
  assert.match(page, /Comprovante em ver/);
  assert.match(page, /paymentUpdatePending/);
  assert.match(page, /entryPending && !paymentsPaused/);
  assert.equal((page.match(/!paymentsPaused && pix && !item\.has_boleto_charge/g) ?? []).length, 1);
  assert.equal((page.match(/!paymentsPaused && pix && !boleto && !item\.digitable_line/g) ?? []).length, 1);
  assert.equal((page.match(/paymentsPaused \? <p className="status-explainer !m-0">/g) ?? []).length, 2);
});

test('database gate redacts portal charges and serializes proof review with payment creation', () => {
  const migration = readFileSync(new URL('../supabase/migrations/202611210221_customer_payment_proof_gate.sql', import.meta.url), 'utf8');
  assert.match(migration, /'payment_review_pending', v_pending/);
  assert.match(migration, /jsonb_set\(v_result, '\{entry_pix\}', 'null'/);
  assert.match(migration, /jsonb_agg\(value - 'boleto_url' - 'digitable_line'/);
  assert.match(migration, /payment_creation_proof_guard/);
  assert.match(migration, /guard_new_customer_charge_during_proof/);
  assert.match(migration, /new\.kind <> 'manual_writeoff'/);
});

test('customer account overview redacts payment methods during a retained cancellation claim', () => {
  const migration = readFileSync(new URL('../supabase/migrations/202611220238_customer_payment_proof_partial_reconciliation.sql', import.meta.url), 'utf8');
  const page = readSource(new URL('../src/app/cliente/(app)/pay-card.tsx', import.meta.url));
  const session = readSource(new URL('../src/lib/customer/session.ts', import.meta.url));
  assert.match(migration, /customer_overview_before_payment_proof_reconciliation/);
  assert.match(migration, /payment_update_pending/);
  assert.match(migration, /entry_pix/);
  assert.match(migration, /boleto_url/);
  assert.match(page, /paymentUpdatePending/);
  assert.match(page, /const paymentsPaused = Boolean\(proofPending \|\| paymentUpdatePending\)/);
  assert.match(session, /paymentUpdatePendingSales/);
});

test('the customer overview corrects the legacy default purchase label and preserves product names', async () => {
  const data = { purchases: [
    { sale_id: 'first', product: 'Compra no credi\u00e1rio' },
    { sale_id: 'second', product: 'Armário clássico' },
  ] };
  const { loadCustomerOverviewResult } = loadTs('src/lib/customer/session.ts', {
    react: { cache: fn => fn },
    'next/headers': { cookies: async () => new Map([['__Host-cmp_cliente', { value: token }]]) },
    '@/lib/supabase/env': {
      getPublicSupabaseConfig: () => ({ url: 'https://database.example.invalid', publishableKey: 'qa' }),
      serverFetch: async () => Response.json(data),
    },
  });

  assert.deepEqual((await loadCustomerOverviewResult()).purchases, [
    { sale_id: 'first', product: 'Compra no crediário' },
    { sale_id: 'second', product: 'Armário clássico' },
  ]);
});
