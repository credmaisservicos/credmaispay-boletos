import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTs } from './_ts-module.mjs';
import { queryText } from '../src/lib/ui/search-params.mjs';
import { z } from 'zod';

test('recompra aplica os mesmos filtros de contato, pagamento e busca no CSV e na lista', () => {
  const { repurchaseFilters, repurchaseRows, repurchaseQuery } = loadTs('src/lib/store/repurchase.ts', { './list-filters': { storeQueryText: queryText } });
  const base = { phone: '11999990000', purchases: 1, total: 2, open_cents: 5000, last_sale_at: '2026-09-03' };
  const rows = [
    { ...base, customer_id: 'first', full_name: 'Pessoa José QA', paid: 2, contacted_at: '2026-09-10' },
    { ...base, customer_id: 'second', full_name: 'Pessoa Joana QA', paid: 1, contacted_at: null },
  ];
  const filters = repurchaseFilters({ q: 'jose', filtro: 'quitados', contato: 'registrado', ordem: 'nome', pagina: '9', unidade: 'other' });
  assert.deepEqual(repurchaseRows(rows, filters).map(row => row.customer_id), ['first']);
  assert.equal(repurchaseQuery(filters).toString(), 'q=jose&filtro=quitados&ordem=nome&contato=registrado');
  assert.deepEqual(repurchaseRows(rows, repurchaseFilters({ contato: 'pendente' })).map(row => row.customer_id), ['second']);
  assert.equal(repurchaseFilters({ contato: 'inventado' }).contact, '');
});

test('CSV da recompra exige autorização e auditoria e omite CPF e telefone', async () => {
  let authorized = false;
  let auditAvailable = true;
  const calls = [];
  const helper = loadTs('src/lib/store/repurchase.ts', { './list-filters': { storeQueryText: queryText } });
  const { GET } = loadTs('src/app/loja/recompra/exportar/route.ts', {
    '@/lib/auth/access': { getAccessContext: async () => ({ membership: { active: true, role: 'store_staff', store_id: 'unit' }, unit: { needsChoice: false }, client: {
      async rpc(name, args) {
        calls.push({ name, args });
        if (name === 'store_billing_block') return { data: false };
        if (name === 'record_data_export') return { data: auditAvailable };
        return { data: [{ customer_id: 'secret_id', full_name: 'Pessoa QA', phone: 'TELEFONE_QA', cpf: 'CPF_QA', paid: 2, total: 2, purchases: 1, open_cents: 0, last_sale_at: '2026-09-03T10:00:00Z', contacted_at: '2026-09-10T10:00:00Z' }] };
      },
    } }) },
    '@/lib/store/permissions': { storeCan: (_membership, capability) => capability === 'clientes_ler' || authorized },
    '@/lib/store/repurchase': helper, '@/lib/csv': loadTs('src/lib/csv.ts'),
  });
  const req = new Request('https://example.invalid/loja/recompra/exportar?contato=registrado');
  assert.equal((await GET(req)).status, 403);
  assert.equal(calls.length, 0);
  authorized = true;
  const response = await GET(req);
  assert.equal(response.status, 200);
  const csv = await response.text();
  assert.match(csv, /Pessoa QA/);
  assert.doesNotMatch(csv, /TELEFONE_QA|CPF_QA|secret_id/);
  assert.equal(calls.at(-1).name, 'record_data_export');
  assert.equal(calls.at(-1).args.p_scope, 'loja/recompra');
  assert.equal(calls.at(-1).args.p_row_count, 1);
  auditAvailable = false;
  assert.equal((await GET(req)).status, 503);
});

test('marcação exige edição de clientes, não recebe loja pelo formulário e conserva o filtro', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const calls = [];
  const { markRepurchaseContacted } = loadTs('src/app/loja/recompra/actions.ts', {
    zod: { z }, 'next/cache': { revalidatePath() {} }, 'next/navigation': { redirect(path) { throw Error(path); } },
    '@/lib/store/repurchase': loadTs('src/lib/store/repurchase.ts', { './list-filters': { storeQueryText: queryText } }),
    '@/lib/store/context': { requireStoreCan: async (capabilities) => {
      assert.deepEqual(capabilities, ['clientes_ler', 'clientes_editar']);
      return { client: { async rpc(name, args) { calls.push({ name, args }); return { data: true }; } } };
    } },
  });
  const form = new FormData();
  form.set('customer_id', id);
  form.set('contato', 'pendente');
  form.set('unidade', 'foreign-qa');
  await assert.rejects(markRepurchaseContacted(form), /recompra\?q=&filtro=&ordem=pagos&contato=pendente&salvo=contato$/);
  assert.deepEqual(calls, [{ name: 'store_mark_repurchase_contacted', args: { p_customer_id: id } }]);
  form.set('customer_id', 'invalid');
  await assert.rejects(markRepurchaseContacted(form), /erro=contato$/);
  assert.equal(calls.length, 1);
});
