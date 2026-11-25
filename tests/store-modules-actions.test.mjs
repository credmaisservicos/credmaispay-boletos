import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import * as rules from '../src/lib/store-modules.ts';
import { parseMoneyCents } from '../src/lib/ui/money.ts';
import * as commercial from '../src/lib/commercial-reporting.ts';

const require = createRequire(import.meta.url);
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const stateModule = { exports: {} };
new Function('require','module','exports',ts.transpileModule(readFileSync(new URL('../src/lib/store/form-state.ts', import.meta.url),'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText)(() => commercial,stateModule,stateModule.exports);
function harness({ token = 'native-cookie-token', result = ID, denied = false, error = null, network = false } = {}) {
  const calls = [], auth = [], customer = [], invalidated = [];
  const rpc = async (name, args) => { calls.push({ name, args }); if (network) throw Error('offline'); return { data: result, error }; };
  const imports = {
    'next/cache': { revalidatePath(path) { invalidated.push(path); } },
    'next/navigation': { redirect(path) { throw new Error(`REDIRECT ${path}`); } },
    '@/lib/store/context': { async requireStoreCan(capability) { auth.push(capability); if (denied) throw new Error('access denied'); return { client: { rpc } }; } },
    '@/lib/customer/session': { async customerToken() { return token; }, async requireCustomerOverview() { customer.push('native-session'); return { cpf: 'never-send-browser-identity' }; }, async customerRpc(name, args) { calls.push({ name, args }); return result; } },
    '@/lib/store-modules': rules,
    '@/lib/store/form-state': stateModule.exports,
    '@/lib/ui/money': { parseMoneyCents }, '@/lib/ui/labels': { todayInBrazil: () => '2026-11-09' },
  };
  const source = readFileSync(new URL('../src/app/actions/store-modules.ts', import.meta.url), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => imports[name] ?? require(name) });
  return { actions: module.exports, calls, auth, customer, invalidated };
}
const form = entries => { const data = new FormData(); for (const [key, value] of Object.entries(entries)) data.set(key, String(value)); return data; };
const desired = { store_id: ID, request_key: OTHER, description: 'Próxima compra', amount: '1.234,56', entry: '234,56', count: 6, frequency: 'monthly', contact_name: 'Ana Cliente', contact_phone: '(11) 99999-0000', contact_consent: 'yes' };

test('customer interest identity comes from the native token and uses integer cents', async () => {
  const h = harness();
  await assert.rejects(h.actions.saveCustomerInterest(form({ ...desired, customer_id: OTHER, cpf: 'forged' })), /REDIRECT \/cliente\/oportunidades\?salvo=1/);
  assert.equal(h.customer.length, 1);
  assert.equal(h.calls.length, 1);
  const { name, args } = h.calls[0];
  assert.equal(name, 'customer_save_interest');
  assert.equal(args.p_token, 'native-cookie-token');
  assert.equal(args.p_amount_cents, 123456);
  assert.equal(args.p_entry_cents, 23456);
  assert.equal(args.p_contact_phone, '11999990000');
  assert.equal(args.p_contact_consent, true);
  assert.equal(Object.hasOwn(args, 'p_customer_id'), false);
  assert.equal(Object.hasOwn(args, 'p_cpf'), false);
});
test('missing consent or session never reaches interest mutation', async () => {
  const missingConsent = harness();
  await assert.rejects(missingConsent.actions.saveCustomerInterest(form({ ...desired, contact_consent: '' })), /erro=invalid/);
  assert.equal(missingConsent.calls.length, 0);
  const missingSession = harness({ token: null });
  await assert.rejects(missingSession.actions.saveCustomerInterest(form(desired)), /REDIRECT \/cliente$/);
  assert.equal(missingSession.calls.length, 0);
});
test('interest service failure is a visible error and never a saved intention', async () => {
  const h = harness({ result: null });
  await assert.rejects(h.actions.saveCustomerInterest(form(desired)), /erro=save/);
  assert.equal(h.invalidated.length, 0);
});
test('quote conversion rechecks selling capability and opens the native server draft', async () => {
  const h = harness();
  await assert.rejects(h.actions.convertStoreQuotation(form({ id: ID })), new RegExp(`retomar=${ID}`));
  assert.deepEqual(h.auth, ['agenda_editar']);
  assert.equal(h.calls[0].name, 'store_convert_quotation');
  assert.equal(h.calls[0].args.p_id, ID);
  const denied = harness({ denied: true });
  await assert.rejects(denied.actions.convertStoreQuotation(form({ id: ID })), /access denied/);
  assert.equal(denied.calls.length, 0);
});
test('aftersales rejects financial operations and invalid scheduling before mutation', async () => {
  for (const event of [{ kind: 'refund' }, { kind: 'delivery_scheduled' }, { kind: 'delivered', scheduled_on: '2026-02-30' }]) {
    const h = harness();
    const state = await h.actions.addStoreAftersale({}, form({ sale_id: ID, request_key: OTHER, notes: 'Atendimento do cliente', ...event }));
    assert.ok(state.message);
    assert.equal(state.values.notes, 'Atendimento do cliente');
    assert.deepEqual(h.auth, ['pos_venda_editar']);
    assert.equal(h.calls.length, 0);
  }
});

test('quotation validation and database errors preserve submitted fields without invalidation', async () => {
  const fields = { ...desired, customer_id: ID, valid_until: '2026-11-20', next_contact_on: '2026-11-12', stage: 'open', return_query: 'o_q=Maria&o_pagina=3' };
  const invalid = harness();
  const state = await invalid.actions.saveStoreQuotation({}, form({ ...fields, amount: '0' }));
  assert.ok(state.message); assert.equal(state.values.description, fields.description); assert.equal(state.values.amount, '0');
  assert.equal(invalid.calls.length, 0);
  const failed = harness({ error: { code: '42501' } });
  const result = await failed.actions.saveStoreQuotation({}, form(fields));
  assert.ok(result.message); assert.equal(result.values.customer_id, ID); assert.equal(result.values.next_contact_on, '2026-11-12');
  assert.equal(failed.invalidated.length, 0);
});

test('aftersale denied role never mutates, errors preserve sale and success keeps safe filters', async () => {
  const fields = { sale_id: ID, request_key: OTHER, kind: 'delivered', notes: 'Atendimento concluído', return_query: 'q=Maria&pagina=3&h_q=entrega&store_id=forged&redirect=https://evil.test' };
  const denied = harness({ denied: true });
  await assert.rejects(denied.actions.addStoreAftersale({}, form(fields)), /access denied/); assert.equal(denied.calls.length, 0);
  const failed = harness({ error: { code: '42501' } });
  const result = await failed.actions.addStoreAftersale({}, form(fields));
  assert.equal(result.values.sale_id, ID); assert.equal(result.values.notes, fields.notes); assert.ok(result.message);
  const success = harness();
  await assert.rejects(success.actions.addStoreAftersale({}, form(fields)), error => {
    const target = new URL(error.message.replace('REDIRECT ', ''), 'https://example.test');
    assert.equal(target.searchParams.get('venda'), ID); assert.equal(target.searchParams.get('q'), 'Maria'); assert.equal(target.searchParams.get('pagina'), '3');
    assert.equal(target.searchParams.has('store_id'), false); assert.equal(target.searchParams.has('redirect'), false); return true;
  });
});

test('network failures preserve quote and aftersale values without successful invalidation', async () => {
  const h = harness({ network: true });
  const quote = await h.actions.saveStoreQuotation({}, form({ ...desired, customer_id: ID, valid_until: '2026-11-20', stage: 'open' }));
  assert.equal(quote.values.amount, '1.234,56'); assert.ok(quote.message.includes('conexão'));
  const event = await h.actions.addStoreAftersale({}, form({ sale_id: ID, request_key: OTHER, kind: 'delivered', notes: 'Produto entregue' }));
  assert.equal(event.values.notes, 'Produto entregue'); assert.ok(event.message.includes('conexão')); assert.equal(h.invalidated.length, 0);
});
