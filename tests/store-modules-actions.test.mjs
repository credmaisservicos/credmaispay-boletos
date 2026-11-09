import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import test from 'node:test';
import ts from 'typescript';
import * as rules from '../src/lib/store-modules.ts';
import { parseMoneyCents } from '../src/lib/ui/money.ts';

const require = createRequire(import.meta.url);
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
function harness({ token = 'native-cookie-token', result = ID, denied = false, error = null } = {}) {
  const calls = [], auth = [], customer = [], invalidated = [];
  const rpc = async (name, args) => { calls.push({ name, args }); return { data: result, error }; };
  const imports = {
    'next/cache': { revalidatePath(path) { invalidated.push(path); } },
    'next/navigation': { redirect(path) { throw new Error(`REDIRECT ${path}`); } },
    '@/lib/store/context': { async requireStoreCan(capability) { auth.push(capability); if (denied) throw new Error('access denied'); return { client: { rpc } }; } },
    '@/lib/customer/session': { async customerToken() { return token; }, async requireCustomerOverview() { customer.push('native-session'); return { cpf: 'never-send-browser-identity' }; }, async customerRpc(name, args) { calls.push({ name, args }); return result; } },
    '@/lib/store-modules': rules,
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
  assert.deepEqual(h.auth, ['vender']);
  assert.equal(h.calls[0].name, 'store_convert_quotation');
  assert.equal(h.calls[0].args.p_id, ID);
  const denied = harness({ denied: true });
  await assert.rejects(denied.actions.convertStoreQuotation(form({ id: ID })), /access denied/);
  assert.equal(denied.calls.length, 0);
});
test('aftersales rejects financial operations and invalid scheduling before mutation', async () => {
  for (const event of [{ kind: 'refund' }, { kind: 'delivery_scheduled' }, { kind: 'delivered', scheduled_on: '2026-02-30' }]) {
    const h = harness();
    await assert.rejects(h.actions.addStoreAftersale(form({ sale_id: ID, request_key: OTHER, notes: 'Atendimento do cliente', ...event })), /erro=invalid/);
    assert.deepEqual(h.auth, ['vender']);
    assert.equal(h.calls.length, 0);
  }
});
