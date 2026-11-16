import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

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
  return { calls, post: load('app/c/[token]/pix/route.ts', {
    'next/server': { NextResponse: { json: (body, init) => ({ body, status: init?.status ?? 200, headers: init?.headers }) } },
    '@/lib/bank/installment-charge': { issuePortalInstallmentPix: issue('installment'), issuePortalAgreementPix: issue('agreement') },
  }).POST };
}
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
test('customer_pix and card entries remain customer-payable', () => {
  const { openItems } = load('lib/customer/session.ts', { 'server-only': {}, react: { cache: fn => fn } });
  for (const [method, pix] of [['customer_pix', 'CUSTOMER PIX'], ['card', 'https://asaas.example/pay']]) {
    const [entry] = openItems({ today: '2026-11-10', purchases: [{ sale_id: ID, status: 'active', created_at: '2026-11-10T12:00:00Z', entry_cents: 5000, entry_status: 'pending', entry_charge_method: method, entry_pix: pix, installments: [] }] });
    assert.equal(entry.label, 'Entrada');
    assert.equal(entry.pix, pix);
  }
});
test('customer RPC payloads hide the store-owned entry charge', () => {
  const migration = readFileSync(new URL('../supabase/migrations/202611160200_customer_entry_method.sql', import.meta.url), 'utf8');
  assert.equal((migration.match(/'entry_pix', case when/g) ?? []).length, 2);
  assert.equal((migration.match(/coalesce\((?:s|v_sale)\.entry_charge_method, 'customer_pix'\) in \('customer_pix', 'card'\)/g) ?? []).length, 3);
});
const noComponent = () => null;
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
  const overview = { today: '2026-11-10', purchases: [{ sale_id: ID, status: 'active', entry_cents: 0, installment_count: 1, installments: [{ number: 1, due_on: '2026-12-01', amount_cents: 10000, status: 'issued', has_boleto_charge: true, boleto_url: null, digitable_line: null }] }] };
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
