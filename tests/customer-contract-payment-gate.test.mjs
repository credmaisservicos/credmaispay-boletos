import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const ID = '11111111-1111-4111-8111-111111111111';
function load(path, imports) {
  const output = ts.transpileModule(readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8'), { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => imports[name] ?? ((name.startsWith('@/') || name.startsWith('./')) ? new Proxy({}, { get: () => () => null }) : require(name)) });
  return module.exports;
}

test('pagamentos de parcelas e acordo só aparecem no app após o contrato ser aceito', () => {
  const { customerPaymentsAllowed, openItems, purchaseOutstandingCents } = load('lib/customer/session.ts', { 'server-only': {}, react: { cache: fn => fn } });
  const purchase = {
    sale_id: ID, status: 'active', created_at: '2026-11-10T12:00:00Z', installment_count: 1,
    entry_cents: 5000, entry_status: 'pending', entry_charge_method: 'customer_pix', entry_pix: 'ENTRY PIX',
    installments: [{ number: 1, due_on: '2026-12-01', amount_cents: 10000, status: 'issued', boleto_url: 'https://example.test/boleto' }],
    agreement: { status: 'active', total_cents: 10000, installments: [{ number: 1, is_entry: false, due_on: '2026-12-02', amount_cents: 10000, status: 'open' }] },
  };
  assert.deepEqual(openItems({ today: '2026-11-10', purchases: [{ ...purchase, contract: { status: 'pending' } }] }), []);
  const items = openItems({ today: '2026-11-10', purchases: [{ ...purchase, contract: { status: 'accepted' } }] });
  assert.deepEqual(Array.from(items, item => item.label).sort(), ['Acordo 1', 'Entrada', 'Parcela 1/1']);
  assert.deepEqual(openItems({ today: '2026-11-10', purchases: [{ ...purchase, contract: null }] }), []);
  assert.deepEqual(Array.from(openItems({ today: '2026-11-10', purchases: [{ ...purchase, contract: null, contract_payment_allowed: true }] }), item => item.label).sort(), ['Acordo 1', 'Entrada', 'Parcela 1/1']);
  const blocked = { ...purchase, contract: { status: 'pending' } };
  assert.equal(customerPaymentsAllowed(blocked), false);
  assert.equal(purchaseOutstandingCents(blocked), 25000, 'withholding payment controls must not erase the real balance');
  assert.equal(purchaseOutstandingCents({ ...blocked, status: 'cancelled' }), 0);
});

test('página da compra não solicita nem oferece quitação, acordo ou Pix em lote antes do aceite', () => {
  const page = readSource(new URL('../src/app/cliente/(app)/compras/[saleId]/page.tsx', import.meta.url));
  assert.match(page, /token && purchase\.status === "active" && contractAllowsPayments \? loadSalePayoff/);
  assert.match(page, /contractAllowsPayments && <AgreementOffers/);
  assert.match(page, /contractAllowsPayments && token && overdue\.length >= 2/);
  assert.match(page, /purchaseOutstandingCents\(purchase\)/);
  assert.match(page, /openCents > 0 \? agreementCurrent \? "Acordo em andamento" : "Compra em andamento" : "Compra quitada"/);
  assert.match(page, /!contractAllowsPayments && openCents > 0/);
});

test('lista de pagamentos aponta compras com saldo cujo contrato ainda bloqueia o pagamento', () => {
  const page = readSource(new URL('../src/app/cliente/(app)/pagamentos/page.tsx', import.meta.url));
  assert.match(page, /purchaseOutstandingCents\(purchase\) > 0/);
  assert.match(page, /Compras aguardando contrato/);
  assert.match(page, /#contrato/);
});

test('portal bloqueia Pix, boleto e linha digitável até o aceite confirmado', () => {
  const page = readSource(new URL('../src/app/c/[token]/page.tsx', import.meta.url));
  assert.match(page, /const contractAllowsPayments = data\.contract_payment_allowed === true/);
  assert.match(page, /const pix = Boolean\(getBankConfig\(\)\) && canPay/);
  assert.match(page, /payable && canPay && !paymentsPaused/);
  assert.match(page, /!canPay && data\.sale_status === "active"[\s\S]*Aceite o contrato/);
});

test('migrations guardam chamadas de pagamento, reservas e dados de cobrança antes do aceite', () => {
  const migration = readFileSync(new URL('../supabase/migrations/202611220243_installment_contract_consent_payments.sql', import.meta.url), 'utf8');
  const fixture = readFileSync(new URL('./db/customer-portal-payments.sql', import.meta.url), 'utf8');
  for (const name of ['customer_installment_pix_target', 'portal_installment_pix_target', 'customer_agreement_pix_target', 'portal_agreement_pix_target', 'customer_sale_payoff', 'customer_installment_bundle']) {
    assert.match(migration, new RegExp(`rename to ${name}_before_contract_consent;`), name);
  }
  assert.match(migration, /guard_customer_payment_creation_contract/);
  assert.match(migration, /created_at<timestamptz '2026-11-01 00:00:00\+00'/);
  assert.match(migration, /before insert or update of sale_id, kind on public\.sale_payment_creations/);
  assert.match(migration, /guard_active_sale_pix_automatic_authorization[\s\S]*sale_contract_payment_allowed/);
  assert.match(migration, /guard_sale_contract_asaas_operation/);
  assert.match(migration, /jsonb_agg\(value - 'boleto_url' - 'digitable_line'/);
  assert.match(migration, /private\.payment_link_sale/);
  assert.equal((migration.match(/s\.entry_charge_expires_at>now\(\)/g) ?? []).length, 3, 'legacy entry credentials require a known future expiry');
  assert.match(fixture, /created_at\)\s*values\([\s\S]*?timestamptz '2026-10-31 23:59:59\.999999\+00'/);
  assert.match(fixture, /created_at=timestamptz '2026-11-01 00:00:00\+00'/);
  assert.match(fixture, /pre-cutoff sale without a contract lost its existing payment path/);
  assert.match(fixture, /legacy entry charge without a validity period was reused/);
  assert.match(fixture, /legacy installment reservation was blocked without a contract/);
});
