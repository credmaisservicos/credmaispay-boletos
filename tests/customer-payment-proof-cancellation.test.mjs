import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadTs } from './_ts-module.mjs';

const migration = readFileSync(new URL('../supabase/migrations/202611210225_customer_payment_proof_cancellation.sql', import.meta.url), 'utf8');
const route = readFileSync(new URL('../src/app/api/cliente/pedido/route.ts', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../src/lib/bank/payment-proof.ts', import.meta.url), 'utf8');
const asaas = readFileSync(new URL('../src/lib/bank/asaas.ts', import.meta.url), 'utf8');
const databaseTypes = readFileSync(new URL('../src/lib/supabase/database.types.ts', import.meta.url), 'utf8');
const fixture = readFileSync(new URL('../tests/db/payment-method-exclusivity.sql', import.meta.url), 'utf8');
const reconciliation = readFileSync(new URL('../supabase/migrations/202611220238_customer_payment_proof_partial_reconciliation.sql', import.meta.url), 'utf8');

test('comprovante exige reserva da venda e captura cobranças de todos os alvos pagáveis', () => {
  assert.match(migration, /'payment_proof'/);
  assert.match(migration, /proof_charge_ids jsonb/);
  assert.match(migration, /proof_authorizations jsonb/);
  for (const target of ['entry:', 'installment:', 'agreement_installment:', 'bundle:', 'payoff:']) assert.ok(migration.includes(target));
  assert.match(migration, /creating.*remote_id is null/s);
  assert.doesNotMatch(migration, /entry_status = 'pending' and s\.entry_charge_expires_at > now\(\)/);
  assert.match(migration, /payment proof reservation required/);
});

test('pedido cancela e confirma cada cobrança antes de concluir a revisão', () => {
  assert.match(route, /prepareCustomerPaymentProof/);
  assert.match(helper, /cancelOpenCharge/);
  assert.match(asaas, /return isUnpaidCancellation\(await getPayment\(config, raw\)\)/);
  assert.match(helper, /getPixAutomaticAuthorization/);
  assert.match(helper, /payment_proof_snapshot/);
  assert.match(helper, /complete_customer_payment_proof/);
  assert.match(helper, /release_sale_payment_creation/);
});

test('RPCs de cancelamento não ficam acessíveis ao cliente e aceitam retry', () => {
  assert.match(migration, /revoke all on function public\.customer_payment_proof_snapshot\(uuid\) from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.customer_payment_proof_snapshot\(uuid\) to service_role/);
  assert.match(migration, /revoke all on function public\.complete_customer_payment_proof\(uuid,\s*text,\s*jsonb,\s*jsonb\) from public, anon, authenticated/);
  assert.match(migration, /select id into v_request_id from public\.customer_requests where sale_id = v_sale\.id and cpf = v_cpf and kind = 'comprovante' and status = 'open'/);
  assert.match(migration, /if v_request_id is null then[\s\S]*?insert into public\.customer_requests/);
  assert.match(databaseTypes, /reserve_customer_payment_proof/);
  assert.match(databaseTypes, /complete_customer_payment_proof/);
});

test('charge creation is serialized with payment proof, including agreement installments', () => {
  assert.match(migration, /installment\|agreement_installment\|entry\|payoff\|bundle/);
  assert.match(migration, /c\.kind='payment_proof'/);
  assert.match(migration, /where r\.sale_id=v_sale_id and r\.kind='comprovante' and r\.status='open'/);
  assert.match(migration, /grant execute on function public\.claim_asaas_operation\(uuid,text,text,text,text,text,bigint,text,text\) to service_role/);
});

test('SQL fixture obtains a proof reservation before inserting customer requests', () => {
  assert.match(fixture, /reserve_customer_payment_proof\(current_setting\('qa\.payments\.session'\),current_setting\('qa\.payments\.sale'\)::uuid\)/);
  assert.match(fixture, /release_sale_payment_creation\(v_claim\)/);
  assert.match(fixture, /unsupported_charge/);
});

test('confirmed partial cancellations are reconciled only against this sale and the active proof claim', () => {
  assert.match(reconciliation, /reconcile_customer_payment_proof_cancellations/);
  assert.match(reconciliation, /where reservation_id = p_reservation_id and kind = 'payment_proof'/);
  assert.match(reconciliation, /coalesce\(v_claim\.proof_charge_ids, '\[\]'::jsonb\)\s*@>\s*to_jsonb\(p_charge_ids\)/);
  assert.match(reconciliation, /o\.target_reference = any\(v_targets\)/);
  assert.match(reconciliation, /grant execute on function public\.reconcile_customer_payment_proof_cancellations\(uuid,\s*text\[\],\s*uuid\[\]\) to service_role/);
  assert.match(reconciliation, /private\.customer_payment_proof_pending/);
  assert.match(reconciliation, /payment_update_pending/);
  assert.match(reconciliation, /portal_installment_pix_target_before_proof_reconciliation/);
  assert.match(reconciliation, /customer_sale_payoff_before_proof_reconciliation/);
  assert.match(reconciliation, /pay_link_agreement_pix_target_before_proof_reconciliation/);
});

test('partial cancellation SQL fixture covers local reconciliation and fail-closed portal state', () => {
  const partialFixture = readFileSync(new URL('../tests/db/customer-payment-proof-partial-cancellation.sql', import.meta.url), 'utf8');
  assert.match(partialFixture, /-- requires: payment-method-exclusivity\.sql/);
  assert.match(partialFixture, /reconcile_customer_payment_proof_cancellations/);
  assert.match(partialFixture, /payment_update_pending/);
  assert.match(partialFixture, /portal_installment_pix_target/);
});

test('customer sees actionable explanations when charges cannot be cancelled safely', () => {
  const errors = readFileSync(new URL('../src/app/cliente/(app)/atendimento/request-errors.ts', import.meta.url), 'utf8');
  assert.match(errors, /payment_busy:/);
  assert.match(errors, /unsupported_charge:/);
});

function proofFlow({ chargeIds = [], authorizations = [], cancel = async () => true, reconcileError = null, completeError = null } = {}) {
  const reservationId = '00000000-0000-4000-8000-000000000001';
  const requestId = '00000000-0000-4000-8000-000000000002';
  let authorizationStatus = 'ACTIVE';
  const calls = [];
  const admin = { rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === 'customer_payment_proof_snapshot') return { data: { charge_ids: chargeIds, authorizations }, error: null };
    if (name === 'reconcile_customer_payment_proof_cancellations') return { data: null, error: reconcileError };
    if (name === 'complete_customer_payment_proof') return { data: { request_id: requestId }, error: completeError };
    return { data: null, error: null };
  } };
  const prepare = loadTs('src/lib/bank/payment-proof.ts', {
    'server-only': {},
    '@/lib/bank/asaas-api': {
      asaasRequest: async () => { authorizationStatus = 'CANCELLED'; },
      getPixAutomaticAuthorization: async () => ({ status: authorizationStatus }),
    },
    '@/lib/bank/asaas': { cancelOpenCharge: (_config, chargeId) => cancel(chargeId), getBankConfig: () => ({ environment: 'production' }) },
    '@/lib/customer/session': { customerRpc: async () => ({ reservation_id: reservationId }) },
    '@/lib/logger': { logger: { warn() {}, error() {} } },
    '@/lib/supabase/admin': { createSupabaseAdminClient: () => admin },
  }).prepareCustomerPaymentProof;
  return { prepare: () => prepare('customer-token', '00000000-0000-4000-8000-000000000003', 'Comprovante Pix pago'), calls, requestId };
}

test('proof opens only after every old charge and Pix authorization is confirmed cancelled', async () => {
  const auth = { id: '00000000-0000-4000-8000-000000000004', remote_id: 'aut_123', environment: 'production' };
  const flow = proofFlow({ chargeIds: ['asaas:production:pay_abc'], authorizations: [auth] });
  assert.equal(await flow.prepare(), flow.requestId);
  assert.ok(flow.calls.some(([name]) => name === 'complete_customer_payment_proof'));
  assert.ok(flow.calls.some(([name]) => name === 'release_sale_payment_creation') === false);
});

test('an unpaid state that cannot be cancelled keeps the request closed and releases its claim', async () => {
  const flow = proofFlow({ chargeIds: ['asaas:production:pay_abc'], cancel: async () => false });
  assert.equal(await flow.prepare(), 'payment_busy');
  assert.ok(flow.calls.every(([name]) => name !== 'complete_customer_payment_proof'));
  assert.ok(flow.calls.some(([name]) => name === 'release_sale_payment_creation'));
});

test('partial provider cancellation reconciles confirmed cancellations before releasing the claim', async () => {
  const cancelled = 'asaas:production:pay_cancelled';
  const stillOpen = 'asaas:production:pay_still_open';
  const flow = proofFlow({ chargeIds: [cancelled, stillOpen], cancel: async chargeId => chargeId === cancelled });
  assert.equal(await flow.prepare(), 'payment_busy');
  const reconciliation = flow.calls.find(([name]) => name === 'reconcile_customer_payment_proof_cancellations');
  assert.deepEqual(reconciliation?.[1], {
    p_reservation_id: '00000000-0000-4000-8000-000000000001',
    p_charge_ids: [cancelled],
    p_authorization_ids: [],
  });
  assert.ok(flow.calls.every(([name]) => name !== 'complete_customer_payment_proof'));
  assert.equal(flow.calls.at(-1)[0], 'release_sale_payment_creation');
});

test('a confirmed Pix Automatic cancellation is included when another provider charge remains open', async () => {
  const auth = { id: '00000000-0000-4000-8000-000000000005', remote_id: 'aut_123', environment: 'production' };
  const flow = proofFlow({
    chargeIds: ['asaas:production:pay_still_open'],
    authorizations: [auth],
    cancel: async () => false,
  });
  assert.equal(await flow.prepare(), 'payment_busy');
  const reconciliation = flow.calls.find(([name]) => name === 'reconcile_customer_payment_proof_cancellations');
  assert.deepEqual(reconciliation?.[1], {
    p_reservation_id: '00000000-0000-4000-8000-000000000001',
    p_charge_ids: [],
    p_authorization_ids: [auth.id],
  });
});

test('failed cancellation reconciliation retains the reservation to prevent new payment charges', async () => {
  const cancelled = 'asaas:production:pay_cancelled';
  const stillOpen = 'asaas:production:pay_still_open';
  const flow = proofFlow({ chargeIds: [cancelled, stillOpen], cancel: async chargeId => chargeId === cancelled, reconcileError: { code: '08006' } });
  assert.equal(await flow.prepare(), 'payment_busy');
  assert.ok(flow.calls.some(([name]) => name === 'reconcile_customer_payment_proof_cancellations'));
  assert.ok(flow.calls.every(([name]) => name !== 'release_sale_payment_creation'));
});

test('an uncertain provider cancellation retains the reservation even before local reconciliation', async () => {
  const flow = proofFlow({ chargeIds: ['asaas:production:pay_unknown'], cancel: async () => { throw new Error('provider timeout'); } });
  assert.equal(await flow.prepare(), 'payment_busy');
  assert.ok(flow.calls.every(([name]) => name !== 'complete_customer_payment_proof'));
  assert.ok(flow.calls.every(([name]) => name !== 'release_sale_payment_creation'));
});

test('a failed database completion retains confirmed external cancellations behind the claim', async () => {
  const flow = proofFlow({ chargeIds: ['asaas:production:pay_cancelled'], completeError: { code: '08006' } });
  assert.equal(await flow.prepare(), 'payment_busy');
  assert.ok(flow.calls.some(([name]) => name === 'complete_customer_payment_proof'));
  assert.deepEqual(flow.calls.find(([name]) => name === 'reconcile_customer_payment_proof_cancellations')?.[1], {
    p_reservation_id: '00000000-0000-4000-8000-000000000001',
    p_charge_ids: ['asaas:production:pay_cancelled'],
    p_authorization_ids: [],
  });
  assert.ok(flow.calls.every(([name]) => name !== 'release_sale_payment_creation'));
});

test('a failed completion reconciliation keeps the claim even when the proof request could not be saved', async () => {
  const flow = proofFlow({ chargeIds: ['asaas:production:pay_cancelled'], completeError: { code: '08006' }, reconcileError: { code: '08006' } });
  assert.equal(await flow.prepare(), 'payment_busy');
  assert.ok(flow.calls.some(([name]) => name === 'reconcile_customer_payment_proof_cancellations'));
  assert.ok(flow.calls.every(([name]) => name !== 'release_sale_payment_creation'));
});

test('a charge from a different Asaas environment is never cancelled with the active account', async () => {
  const flow = proofFlow({ chargeIds: ['asaas:sandbox:pay_abc'] });
  assert.equal(await flow.prepare(), 'payment_busy');
  assert.ok(flow.calls.every(([name]) => name !== 'complete_customer_payment_proof'));
  assert.ok(flow.calls.some(([name]) => name === 'release_sale_payment_creation'));
});
