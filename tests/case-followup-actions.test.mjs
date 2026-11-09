import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as rules from '../src/lib/case-followup.mjs';

const ID = '11111111-1111-4111-8111-111111111111';
const KEY = '22222222-2222-4222-8222-222222222222';
function harness({ denied = false, result = 'ok', error = null } = {}) {
  const calls = [], permissions = [], invalidations = [];
  const context = { client: { async rpc(name, args) { calls.push({ name, args }); return { data: result, error }; } } };
  const imports = {
    'next/navigation': { redirect(path) { throw new Error(`REDIRECT ${path}`); } },
    'next/cache': { revalidatePath(path) { invalidations.push(path); } },
    '@/lib/case-followup.mjs': rules,
    '@/lib/operator/context': {
      async requireOperatorPermission(permission) { permissions.push(permission); if (denied) throw new Error('access denied'); return context; },
      async requireOperator() { permissions.push('operator'); if (denied) throw new Error('access denied'); return context; },
    },
  };
  const source = readFileSync(new URL('../src/app/actions/case-followup.ts', import.meta.url), 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: name => { if (!(name in imports)) throw new Error(`Unexpected dependency ${name}`); return imports[name]; } });
  return { actions: module.exports, calls, permissions, invalidations };
}
const form = entries => { const data = new FormData(); for (const [key, value] of Object.entries(entries)) data.set(key, value); return data; };
const decision = { id: ID, outcome: 'proceed', reason: 'Motivo privado', public_message: 'Mensagem escolhida para o cliente', expected_total: '10001' };

test('decision action rechecks financial permission before any mutation', async () => {
  const h = harness({ denied: true });
  await assert.rejects(h.actions.decideCase(form(decision)), /access denied/);
  assert.deepEqual(h.permissions, ['finance']);
  assert.equal(h.calls.length, 0);
});
test('decision sends exact cents and separates internal reason from the public message', async () => {
  const h = harness();
  await assert.rejects(h.actions.decideCase(form(decision)), /salvo=1/);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].name, 'case_followup_decide');
  assert.equal(h.calls[0].args.p_reason, decision.reason);
  assert.equal(h.calls[0].args.p_public_message, decision.public_message);
  assert.equal(h.calls[0].args.p_expected_total, 10001);
});
test('invalid public text never reaches a decision mutation; stale server result is not success', async () => {
  const invalid = harness();
  await assert.rejects(invalid.actions.decideCase(form({ ...decision, public_message: '' })), /erro=1/);
  assert.equal(invalid.calls.length, 0);
  const stale = harness({ result: 'changed' });
  await assert.rejects(stale.actions.decideCase(form(decision)), /erro=changed/);
  assert.equal(stale.invalidations.length, 0);
});
test('operator followup uses only operational RPC and retains optional public message as null', async () => {
  const h = harness();
  await assert.rejects(h.actions.recordCaseFollowup(form({ id: ID, request_key: KEY, status: 'resolved', notes: 'Conferência interna', pagina: '11' })), /pagina=11/);
  assert.deepEqual(h.permissions, ['operator']);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].name, 'case_followup_record');
  assert.equal(h.calls[0].args.p_public_message, null);
});
test('invalid financial status and unauthenticated followups cannot mutate', async () => {
  const invalid = harness();
  await assert.rejects(invalid.actions.recordCaseFollowup(form({ id: ID, request_key: KEY, status: 'refunded', notes: 'invalid financial operation' })), /erro=invalid/);
  assert.equal(invalid.calls.length, 0);
  const denied = harness({ denied: true });
  await assert.rejects(denied.actions.recordCaseFollowup(form({ id: ID, request_key: KEY, status: 'resolved', notes: 'ignored' })), /access denied/);
  assert.equal(denied.calls.length, 0);
});
