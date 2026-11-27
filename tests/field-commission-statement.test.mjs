import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { loadTs } from './_ts-module.mjs';
import { fieldGoalMonth } from '../src/lib/field-goal-results.mjs';
import { validMonth } from '../src/lib/customer-field-modules.mjs';

const agent = '22222222-2222-4222-8222-222222222222';

test('informe PDF reúne totais do mês, respeita a sessão e conserva a natureza da baixa interna', async () => {
  const calls = [];
  let role = 'operator';
  let reply = { data: null, error: { code: '42501' } };
  const { GET } = loadTs('src/app/rua/comissoes/informe/route.ts', {
    'zod': { z },
    '@/lib/auth/access': { getAccessContext: async () => ({ membership: { active: true, role }, client: { rpc: async (name, args) => { calls.push({ name, args }); return reply; } } }) },
    '@/lib/customer-field-modules.mjs': { validMonth },
    '@/lib/field-goal-results.mjs': { fieldGoalMonth },
    '@/lib/pdf': loadTs('src/lib/pdf.ts'),
    '@/lib/ui/labels': { formatCents: cents => `BRL ${cents}` },
  });
  const get = (query) => GET(new Request(`https://example.invalid/rua/comissoes/informe?${query}`));
  assert.equal((await get(`mes=2026-09&pessoa=${agent}`)).status, 403);
  assert.equal(calls.length, 0);
  role = 'field_agent';
  assert.equal((await get('mes=2026-13')).status, 400);
  assert.equal((await get('mes=2026-09&pessoa=invalida')).status, 400);
  assert.equal(calls.length, 0);
  assert.equal((await get(`mes=2026-09&pessoa=${agent}`)).status, 403);
  reply = { data: { count: 63, paid_cents: 7000, pending_cents: 5000, cancelled_cents: 1000, recovered_cents: 2000, agents: [{ id: agent, name: 'Vendedor QA' }] }, error: null };
  const res = await get(`mes=2026-09&pessoa=${agent}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('cache-control'), /no-store/);
  assert.match(res.headers.get('content-disposition'), /informe-comissoes-2026-09\.pdf/);
  assert.deepEqual(calls.at(-1), { name: 'field_commission_statement', args: { p_month: '2026-09-01', p_page: 1, p_status: '', p_agent: agent } });
  const contents = Buffer.from(await res.arrayBuffer()).toString('latin1');
  assert.match(contents, /^%PDF-1\.4/);
  assert.match(contents, /09\/2026/);
  assert.match(contents, /Vendedor QA/);
  assert.match(contents, /63/);
  assert.match(contents, /Registrado como pago: BRL 7000/);
  assert.match(contents, /baixa interna/);
});
